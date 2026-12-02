// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Read-only catalog of downloaded PBR recipes. No import/copy or thumbnail generation at startup.
import {readdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readBounded} from '../io/project-files.mjs';
import {contentHash,validHash,metadataText,encodeMaterial,decodeMaterialImage,MAX_MATERIAL_BYTES,MAX_IMAGE_BYTES} from '../materials/schema.mjs';
import {decodeSmart} from '../materials/smart-catalog.mjs';
import {inspectImage} from './image-header.mjs';
import {HDR_MIME} from '../render/rgbe.mjs';
import {materialThumbnail,imageThumbnail,presetThumbnail,hdrJob} from './image-codec.mjs';
export const packDir=fileURLToPath(new URL('../../assets/starter/real-materials/',import.meta.url));
const toolsDir=fileURLToPath(new URL('../../assets/starter/tools/',import.meta.url));
const channels={baseColor:'Base Color',roughness:'Roughness',normal:'Normal GL',metallic:'Metallic',height:'Height',ao:'AO',opacity:'Opacity',emissive:'Emissive'};
const types={material:['.patmat','application/vnd.gudex.patmat+json'],'smart-material':['.patsmart','application/vnd.gudex.patsmart+json'],brush:['.patbrush','application/vnd.gudex.patbrush+json'],mask:['.patmask','application/vnd.gudex.patmask+json'],alpha:['.png','image/png'],environment:['.hdr',HDR_MIME]};
const derived=(id,kind)=>contentHash(Buffer.from('patina-mounted-v1:'+id+':'+kind));
const safeId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const origin=id=>({author:'ambientCG',license:'CC0-1.0',source:'https://ambientcg.com/a/'+id});
const readJSON=async(file,limit)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(file,limit)));
const recipeInfo=(v,hash,id)=>({id,name:v.name,category:v.category,channels:Object.entries(v.material.channels).filter(([,m])=>m.kind==='texture').map(([k])=>k),sha256:hash,source:v.provenance.source});
function entry(id,type,name,category,tags,provenance,sourceName,format,size=0){return {id,type,name,category,tags,provenance,sourceName,format,size,dimensions:null,mode:'library',favorite:false,builtIn:true,mounted:true};}
export function createMountedPack({dir=packDir,utilityDir=toolsDir,preview={materialThumbnail,imageThumbnail,presetThumbnail,hdrJob}}={}){
 let loading;const thumbs=new Map(),inflight=new Map();let running=0;const jobs=[];
 function pump(){while(running<2&&jobs.length){const job=jobs.shift();running++;Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{running--;pump();});}}
 function limited(work){return new Promise((resolve,reject)=>{if(jobs.length>=128){reject(Error('ASSET_PREVIEW_QUEUE_FULL'));return;}jobs.push({work,resolve,reject});pump();});}
 async function load(){const records=new Map();let files=[];try{files=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&/^[A-Za-z0-9_-]{1,100}\.patsmart$/.test(f.name)).map(f=>f.name).sort().slice(0,500);}catch(e){if(e.code!=='ENOENT')throw e;}
 let report=[];try{const v=await readJSON(join(dir,'catalog-report.json'),2*1024*1024);if(Array.isArray(v.materials))report=v.materials.slice(0,500);}catch{/* Recover index from recipe files when report is missing. */}
 const known=new Map(report.filter(r=>safeId(r?.id)&&validHash(r.sha256)&&metadataText(r.name,120)&&r.name&&metadataText(r.category,60)&&r.source===origin(r.id).source&&Array.isArray(r.channels)&&r.channels.length<=8&&r.channels.every(c=>Object.hasOwn(channels,c))).map(r=>[r.id,r]));
 for(const file of files){const aid=file.slice(0,-9),path=join(dir,file);try{const st=await lstat(path);if(!st.isFile()||st.size>MAX_MATERIAL_BYTES)continue;let r=known.get(aid);if(!r){const bytes=await readBounded(path,MAX_MATERIAL_BYTES),v=decodeSmart(bytes);if(v.version!==2||v.provenance.source!==origin(aid).source)continue;r=recipeInfo(v,contentHash(bytes),aid);}
 const base={path,hash:r.sha256,aid},tags=['ambientCG','PBR','1K',r.category.slice(0,40)].filter((x,i,a)=>x&&a.indexOf(x)===i);
 for(const type of ['material','smart-material']){const [ext,mime]=types[type],id=type==='smart-material'?r.sha256:derived(r.sha256,type);records.set(id,{...base,type,entry:entry(id,type,r.name,r.category,tags,origin(aid),aid+ext,mime,st.size)});}
 // Old reports list constant channels too; only publish guaranteed downloaded maps.
 for(const channel of new Set(r.channels.filter(c=>['baseColor','roughness','normal'].includes(c)))){const id=derived(r.sha256,channel);records.set(id,{...base,type:'texture',channel,entry:entry(id,'texture',(r.name+' · '+channels[channel]).slice(0,120),r.category,['ambientCG','PBR',channels[channel]],origin(aid),aid+'-'+channel+'.jpg','image/jpeg')});}
 }catch(e){console.warn('Patina: skipped PBR recipe',file,e.message);}}
 // Small bundled tools (not procedural substitutes for PBR surface materials).
 try{const manifest=await readJSON(join(utilityDir,'catalog.json'),128*1024);if(Array.isArray(manifest))for(const r of manifest.slice(0,100)){if(!safeId(r?.key)||!['brush','mask','alpha','environment'].includes(r.type)||!metadataText(r.name,120)||!r.name||!metadataText(r.category,60)||!validHash(r.sha256))continue;const [ext,mime]=types[r.type],path=join(utilityDir,r.key+ext);try{const st=await lstat(path);if(!st.isFile()||st.size>MAX_MATERIAL_BYTES)continue;records.set(r.sha256,{path,hash:r.sha256,type:r.type,utility:true,entry:entry(r.sha256,r.type,r.name,r.category,['Starter'],{author:'Gudex Patina',license:'Original Patina starter tools',source:'Bundled brush, mask and studio utilities'},r.key+ext,mime,st.size)});}catch{/* Missing optional resource. */}}}catch(e){if(e.code!=='ENOENT')console.warn('Patina: utility catalog:',e.message);}
 return records;}
 const index=()=>loading??=load().catch(e=>{loading=undefined;throw e;});
 async function resolveRecord(r){const bytes=await readBounded(r.path,MAX_MATERIAL_BYTES);if(contentHash(bytes)!==r.hash)throw Error('ASSET_CHANGED');if(r.utility)return {entry:{...r.entry},bytes};const v=decodeSmart(bytes);if(v.version!==2||v.provenance.source!==origin(r.aid).source||v.provenance.license!=='CC0-1.0'||v.provenance.author!=='ambientCG')throw Error('INVALID_SMART_MATERIAL');
 if(r.type==='smart-material')return {entry:{...r.entry},bytes};if(r.type==='material'){const data=encodeMaterial(v.material);return {entry:{...r.entry,size:data.length},bytes:data};}
 const map=v.material.channels[r.channel];if(map?.kind!=='texture')throw Error('ASSET_MISSING');const image=v.material.images[map.image],data=decodeMaterialImage(image),header=inspectImage(data);if(header.mime!==image.mime)throw Error('ASSET_DECODE_FAILED');return {entry:{...r.entry,format:image.mime,size:data.length,dimensions:[header.width,header.height],sourceName:r.entry.sourceName.replace(/\.jpg$/,image.mime==='image/png'?'.png':'.jpg')},bytes:data};}
 return {async entries(){return [...(await index()).values()].map(r=>({...r.entry}));},async has(id){return (await index()).has(id);},async refresh(){loading=undefined;return (await index()).size;},async resolve(id){const r=(await index()).get(id);if(!r)throw Error('ASSET_NOT_FOUND');return resolveRecord(r);},async thumbnail(id){const r=(await index()).get(id);if(!r)throw Error('ASSET_NOT_FOUND');const key=r.utility||r.type==='texture'?id:r.hash+':sphere';if(thumbs.has(key))return thumbs.get(key);if(inflight.has(key))return inflight.get(key);const promise=limited(async()=>{let {bytes}=await resolveRecord(r),result;if(r.type==='smart-material')bytes=encodeMaterial(decodeSmart(bytes).material);if(['material','smart-material'].includes(r.type))result=await preview.materialThumbnail(bytes);else if(r.type==='environment')result=await preview.hdrJob(bytes);else if(['brush','mask'].includes(r.type))result=await preview.presetThumbnail(bytes,r.type);else result=await preview.imageThumbnail(bytes);const png=Buffer.from(result.thumbnail);if(thumbs.size>=256)thumbs.delete(thumbs.keys().next().value);thumbs.set(key,png);return png;}).finally(()=>inflight.delete(key));inflight.set(key,promise);return promise;}};
}
