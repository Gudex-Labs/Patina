// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {assertNormalConventionChange} from './document.mjs';
import {bitmapBytes} from '../materials/bitmap-codec.mjs';
import {packMaskBitmap} from '../materials/tile-encode.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {validateMesh} from '../mesh/geometry.mjs';
import {MAX_STROKE_RUNS,paintPixelBudget} from '../paint-engine/brush.mjs';
import {hasSpatialStrokes} from './layers.mjs';
import {inspectImage} from '../asset-library/image-header.mjs';
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const key=(mesh,i)=>JSON.stringify(mesh.udimTiles?[mesh.udimTiles[i].material,mesh.udimTiles[i].tile]:[mesh.slots[i],null]);
const unique=(m)=>{const map=new Map();m.slots.forEach((_,i)=>{const k=key(m,i);if(map.has(k))throw Error('REMAP_AMBIGUOUS');map.set(k,i);});return map;};
function uvFor(mesh,slot){const uv=[];mesh.triangleSlots.forEach((s,i)=>{if(s===slot)uv.push(...mesh.uvs.slice(i*6,i*6+6));});return uv;}
function walk(list,fn){for(const l of list){fn(l);walk(l.children,fn);}}
export function remapDocument(doc,mesh){
 validateMesh(mesh);if(!doc.mesh)throw Error('NO_MESH');
 const old=unique(doc.mesh),next=unique(mesh),stacks=doc.layerStacks??doc.textureSets.map(()=>[]);
 for(const [k,i] of old)if(!next.has(k)&&stacks[i].length)throw Error('REMAP_MISSING_SET');
 const out=structuredClone(doc);out.mesh=structuredClone(mesh);out.version=Math.max(9,doc.version);delete out.bakedMaps;
 out.textureSets=mesh.slots.map((name,slot)=>({name,slot,id:doc.textureSets[old.get(key(mesh,slot))]?.id??randomUUID()}));
 out.layerStacks=mesh.slots.map((_,slot)=>{const i=old.get(key(mesh,slot));if(i===undefined)return [];const stack=structuredClone(stacks[i]);if(hasSpatialStrokes(stack)&&!same(uvFor(doc.mesh,i),uvFor(mesh,slot)))throw Error('REMAP_UV_CHANGED');return stack;});
 return out;
}
export async function replaceDocument(doc,mesh,prepare){
 const out=remapDocument(doc,mesh);
 for(let slot=0;slot<out.layerStacks.length;slot++){
  const jobs=[];walk(out.layerStacks[slot],layer=>{for(const [channel,fill] of Object.entries(layer.fillMaps??{}))if(fill.map.projection==='triplanar')jobs.push({layer,channel,fill});});
  for(const {layer,channel,fill} of jobs)layer.fillMaps[channel]=await prepare(mesh,slot,out.metadata.resolution,channel,fill.map,fill.image,out.metadata.normalConvention);
 }
 return out;
}
export function resampleBytes(src,from,to,channels){
 if(src.length!==from*from*channels)throw Error('INVALID_RASTER');
 const dst=Buffer.alloc(to*to*channels);
 for(let y=0;y<to;y++)for(let x=0;x<to;x++){
  const ox=Math.min(from-1,Math.floor((x+.5)*from/to)),oy=Math.min(from-1,Math.floor((y+.5)*from/to));
  const a=(oy*from+ox)*channels,b=(y*to+x)*channels;for(let c=0;c<channels;c++)dst[b+c]=src[a+c];
 }
 return dst;
}
export function resampleStroke(stroke,from,to){
 const coverage=Buffer.alloc(from*from),sample=stroke.samples?Buffer.alloc(from*from*3):null,packed=stroke.samples?Buffer.from(stroke.samples,'base64'):null;let offset=0;
 for(let j=0;j<stroke.runs.length;j+=3){const [start,count,a]=stroke.runs.slice(j,j+3);coverage.fill(a,start,start+count);if(sample){packed.copy(sample,start*3,offset,offset+count*3);offset+=count*3;}}
 const dst=resampleBytes(coverage,from,to,1),rgb=sample?resampleBytes(sample,from,to,3):null,runs=[],colors=[];
 for(let p=0;p<dst.length;){if(!dst[p]){p++;continue;}const start=p,a=dst[p++];while(p<dst.length&&dst[p]===a)p++;runs.push(start,p-start,a);if(runs.length>MAX_STROKE_RUNS*3)throw Error('BRUSH_LIMIT');if(rgb)colors.push(rgb.subarray(start*3,p*3));}
 if(!runs.length)return null;return {...stroke,runs,...(rgb?{samples:Buffer.concat(colors).toString('base64')}:{})};
}
export async function resizeDocument(doc,input,prepare,regenerate=null){
 const out=structuredClone(doc),from=doc.metadata.resolution,to=input.resolution;
 assertNormalConventionChange(doc,input.normalConvention);
 if(from===to)throw Error('INVALID_METADATA');
 if(!doc.mesh||!doc.layerStacks?.some(hasSpatialStrokes))return {...out,metadata:input};
 if(![256,512,1024,2048,4096].includes(to)||input.normalConvention!==doc.metadata.normalConvention)throw Error('BRUSH_RESOLUTION');
 const spatial=doc.layerStacks.filter(hasSpatialStrokes).length;if(spatial*to*to>paintPixelBudget(to))throw Error('BRUSH_RESOLUTION');
 let strokeCount=0;for(const stack of out.layerStacks)walk(stack,l=>{strokeCount+=(l.strokes?.length??0)+(l.mask?.strokes.length??0);});if(strokeCount*(from*from+to*to)>128*1024*1024)throw Error('RESIZE_BUDGET');
 out.metadata=input;out.version=Math.max(to>1024?10:9,doc.version);
 for(let slot=0;slot<out.layerStacks.length;slot++){
  const jobs=[],generators=[];walk(out.layerStacks[slot],l=>{if(l.strokes)l.strokes=l.strokes.map(s=>resampleStroke(s,from,to)).filter(Boolean);if(l.mask){l.mask.strokes=l.mask.strokes.map(s=>resampleStroke(s,from,to)).filter(Boolean);if(l.mask.generator&&regenerate)generators.push(l);else if(l.mask.bitmap)l.mask.bitmap=packMaskBitmap(resampleBytes(bitmapBytes(l.mask.bitmap),from,to,1),to);}for(const [channel,fill] of Object.entries(l.fillMaps??{}))jobs.push({l,channel,fill});});
  for(const {l,channel,fill} of jobs)l.fillMaps[channel]=await prepare(doc.mesh,slot,to,channel,fill.map,fill.image,input.normalConvention);
  for(const l of generators)l.mask=await regenerate(out,slot,l.mask.generator,l.mask);
 }
 return out;
}
export function repairEmbeddedImage(doc,hash,image){
 const bytes=Buffer.from(image.data,'base64');if(createHash('sha256').update(bytes).digest('hex')!==hash||inspectImage(bytes).mime!==image.mime)throw Error('INVALID_MATERIAL');
 const out=structuredClone(doc);let repaired=0;
 for(const stack of out.layerStacks??[])walk(stack,l=>{for(const fill of Object.values(l.fillMaps??{}))if(fill.map.image===hash){fill.image=structuredClone(image);repaired++;}});
 if(!repaired)throw Error('RESOURCE_NOT_FOUND');return out;
}
