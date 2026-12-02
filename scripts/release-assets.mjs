// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readdir,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readBounded} from '../packages/io/project-files.mjs';
import {contentHash,decodeMaterialImage,encodeMaterial,MAX_MATERIAL_BYTES} from '../packages/materials/schema.mjs';
import {decodeSmart} from '../packages/materials/smart-catalog.mjs';
import {inspectImage} from '../packages/asset-library/image-header.mjs';
import {createMountedPack,packDir} from '../packages/asset-library/mounted-pack.mjs';
import {materialThumbnail} from '../packages/asset-library/image-codec.mjs';
const core=['baseColor','roughness','normal'];
const defaultUtilityDir=fileURLToPath(new URL('../assets/starter/tools/',import.meta.url));
const utilityTypes=['brush','mask','alpha','environment'];
const assetId=/^[A-Za-z0-9_-]{1,100}$/;
export async function auditReleaseAssets({dir=packDir,utilityDir=defaultUtilityDir,minimum=100,decode=true,progress=()=>{},preview=materialThumbnail}={}){
 const report={ok:false,minimum,recipes:0,valid:0,fullyDecoded:0,categories:Object.create(null),maps:0,utilities:{},errors:[]};
 const fail=(id,error)=>report.errors.push({id,error:String(error?.message??error).slice(0,200)});
 let files=[],rows=[];
 try{const st=await lstat(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error('UNSAFE_PACK_DIRECTORY');files=(await readdir(dir,{withFileTypes:true})).filter(x=>x.name.endsWith('.patsmart')).sort((a,b)=>a.name.localeCompare(b.name));if(files.length>500)throw Error('PACK_COUNT_LIMIT');}catch(e){fail('real-materials',e);return report;}
 report.recipes=files.length;
 try{const bytes=await readBounded(join(dir,'catalog-report.json'),2*1024*1024);const index=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(index.license!=='CC0-1.0'||!Array.isArray(index.materials)||index.materials.length>500)throw Error('INVALID_CATALOG');rows=index.materials;}catch(e){fail('catalog-report.json',e);}
 const index=new Map();for(const row of rows){if(typeof row?.id!=='string'||!assetId.test(row.id)||index.has(row.id)){fail('catalog-report.json','INVALID_OR_DUPLICATE_ID');continue;}index.set(row.id,row);}
 for(const entry of files){const id=entry.name.slice(0,-9);try{
  if(!entry.isFile()||!assetId.test(id))throw Error('UNSAFE_RECIPE');
  const bytes=await readBounded(join(dir,entry.name),MAX_MATERIAL_BYTES);const v=decodeSmart(bytes),row=index.get(id);index.delete(id);
  if(v.version!==2||v.provenance.author!=='ambientCG'||v.provenance.license!=='CC0-1.0'||v.provenance.source!=='https://ambientcg.com/a/'+id)throw Error('INVALID_PROVENANCE');
  if(!row||row.sha256!==contentHash(bytes)||row.name!==v.name||row.category!==v.category||row.source!==v.provenance.source||!Array.isArray(row.channels)||core.some(c=>!row.channels.includes(c)))throw Error('CATALOG_RECIPE_MISMATCH');
  for(const image of Object.values(v.material.images)){const header=inspectImage(decodeMaterialImage(image));if(header.mime!==image.mime)throw Error('IMAGE_MIME_MISMATCH');}
  if(core.some(c=>v.material.channels[c]?.kind!=='texture'))throw Error('MISSING_PBR_MAP');
  if(decode){const result=await preview(encodeMaterial(v.material),{size:32});if(inspectImage(result.thumbnail).mime!=='image/png')throw Error('INVALID_PREVIEW');report.fullyDecoded++;}
  report.valid++;report.maps+=Object.values(v.material.channels).filter(m=>m.kind==='texture').length;report.categories[v.category]=(report.categories[v.category]??0)+1;
 }catch(e){fail(id,e);}progress(report.valid,report.recipes,id);}
 for(const id of index.keys())fail(id,'RECIPE_MISSING');
 if(report.valid<minimum)fail('real-materials',`NEED_${minimum}_VALID_MATERIALS`);
 try{const pack=createMountedPack({dir,utilityDir});const entries=await pack.entries();const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(join(utilityDir,'catalog.json'),128*1024)));if(!Array.isArray(manifest)||manifest.length!==14)throw Error('UTILITY_MANIFEST_INCOMPLETE');const ids=new Set(entries.filter(e=>utilityTypes.includes(e.type)).map(e=>e.id));const expected=new Set();for(const item of manifest){if(!utilityTypes.includes(item?.type)||typeof item.sha256!=='string'||expected.has(item.sha256))throw Error('UTILITY_MANIFEST_INVALID');expected.add(item.sha256);if(!ids.has(item.sha256))fail(item.key,'UTILITY_MISSING');}for(const type of utilityTypes){const list=entries.filter(e=>e.type===type);report.utilities[type]=list.length;if(!list.length)fail(type,'UTILITY_CATEGORY_EMPTY');for(const item of list)try{await pack.resolve(item.id);if(decode){const png=await pack.thumbnail(item.id);if(inspectImage(png).mime!=='image/png')throw Error('INVALID_PREVIEW');}}catch(e){fail(item.name,e);}}}catch(e){fail('utilities',e);}
 report.ok=report.errors.length===0&&decode&&report.fullyDecoded===report.valid;return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const report=await auditReleaseAssets({progress:(n,total,id)=>console.error(`PBR ${n}/${total}: ${id}`)});console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;
}
