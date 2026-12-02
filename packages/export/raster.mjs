// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {SpatialTiles} from '../paint-engine/tiles.mjs';
import {compositeCPU,atlasWidth} from '../paint-engine/compositor.mjs';
import {layerChannels,hasSpatialStrokes} from '../document/layers.mjs';
import {PAINT_TILE} from '../paint-engine/brush.mjs';
import {linearToSrgb} from '../render/math.mjs';
import {rasterBakeSurface} from '../baking/surface.mjs';
import {padBakeMaps} from '../baking/padding.mjs';
import {decodeBakedMap} from '../baking/document-maps.mjs';
const pause=()=>new Promise(r=>setImmediate(r));
const check=signal=>{if(signal?.aborted)throw Error('EXPORT_CANCELLED');};
const display=Uint8Array.from({length:256},(_,v)=>Math.round(linearToSrgb(v/255)*255));
export function createRaster(doc){
 const stacks=doc.layerStacks??doc.textureSets.map(()=>[]),res=doc.metadata.resolution,atlas=compositeCPU(stacks);let currentSlot=-1,tiles=null;
 function set(slot){if(currentSlot!==slot){currentSlot=slot;tiles=hasSpatialStrokes(stacks[slot])?new SpatialTiles([stacks[slot]],res):null;}}
 async function channel(slot,c,signal){set(slot);const constant=atlas.slice((slot*atlasWidth+c)*4,(slot*atlasWidth+c)*4+3);if(!tiles)return {constant};
 const components=[0,3,6].includes(c)?3:1,data=new Uint8Array(res*res*components),size=PAINT_TILE,columns=res/size;
 for(let key=0;key<columns**2;key++){check(signal);const tile=tiles.composite(0,key,c),x=key%columns*size,y=Math.floor(key/columns)*size;for(let j=0;j<size*size;j++){const p=((y+Math.floor(j/size))*res+x+j%size)*components;for(let k=0;k<components;k++)data[p+k]=tile[3]?tile[j*4+k]:constant[k];}if(key%4===0)await pause();}return {data,components};}
 async function image(file,plan,signal){check(signal);const n=file.dimension;
 if(file.kind==='baked'){const src=await decodeBakedMap(doc.bakedMaps,file.slot,file.map);const sourceNormal=doc.bakedMaps.settings?.advanced?.normalConvention??doc.bakedMaps.settings?.normalConvention??doc.metadata.normalConvention;const flip=file.map==='tangentNormal'&&sourceNormal!==plan.normal;const pixels=new Uint8Array(src.length);for(let y=0;y<n;y++){const row=src.subarray((n-y-1)*n*4,(n-y)*n*4);pixels.set(row,y*n*4);}if(flip)for(let i=1;i<pixels.length;i+=4)pixels[i]=255-pixels[i];return {pixels,components:4};}
 const specs=file.components.map(s=>{if(s==='0'||s==='1')return {constant:s==='1'?255:0};const invert=s.startsWith('!'),[name,component]=s.replace(/^!/,'').split('.');return {c:layerChannels.indexOf(name),k:'rgb'.indexOf(component),invert};});const maps=new Map();for(const s of specs)if(s.c!==undefined&&!maps.has(s.c))maps.set(s.c,await channel(file.slot,s.c,signal));
 const components=specs.length,rgba=new Uint8Array(n*n*4);const normalFlip=doc.metadata.normalConvention!==plan.normal;
 for(let y=0;y<n;y++){if(y%32===0){check(signal);await pause();}const sy=Math.min(res-1,Math.floor((y+.5)*res/n));for(let x=0;x<n;x++){const sx=Math.min(res-1,Math.floor((x+.5)*res/n)),i=(sy*res+sx)*3,j=(y*n+x)*4;for(let k=0;k<components;k++){const s=specs[k];let v=s.constant;if(s.c!==undefined){const map=maps.get(s.c);v=map.data?map.data[i/3*map.components+(map.components===1?0:s.k)]:map.constant[s.k];if(s.invert||s.c===3&&s.k===1&&normalFlip)v=255-v;if(s.c===0||s.c===6)v=display[v];}rgba[j+k]=v;}if(components<4)rgba[j+3]=255;}}
 if(plan.padding){const surface=rasterBakeSurface(doc.mesh,file.slot,n,{signal});await padBakeMaps({output:rgba},surface.triangleIds,n,plan.padding,{signal});}
 const pixels=new Uint8Array(n*n*components);for(let y=0;y<n;y++){if(y%64===0){check(signal);await pause();}for(let x=0;x<n;x++){const a=((n-1-y)*n+x)*4,b=(y*n+x)*components;for(let k=0;k<components;k++)pixels[b+k]=rgba[a+k];}}return {pixels,components};}
 return {image};
}
