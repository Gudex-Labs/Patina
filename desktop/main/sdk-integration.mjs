// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readBounded,atomic,safePath} from '../../packages/io/project-files.mjs';
import {mkdir,lstat} from 'node:fs/promises';
import {dirname,extname,isAbsolute,relative,sep} from 'node:path';
const idOk=v=>typeof v==='string'&&v.length>0&&v.length<=128&&/^[\w.-]+$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
const label=(v,n=120)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n):'';
const types={'.png':'texture','.jpg':'texture','.jpeg':'texture','.hdr':'environment','.patmat':'material','.patsmart':'smart-material','.patsmartmask':'smart-mask','.patmask':'mask','.patbrush':'brush'};
function records(raw,limit){
 // SDK 1.0 broker returns {items}; accept the legacy array too.
 const items=Array.isArray(raw)?raw:raw?.items;
 if(!Array.isArray(items))throw Error('SDK_INVALID_RESPONSE');
 const seen=new Set();return items.slice(0,limit).filter(r=>idOk(r?.id)&&!seen.has(r.id)&&seen.add(r.id)).map(r=>({id:r.id,title:label(r.title??r.name)||r.id,version:label(r.version,64),local:r.local===true}));
}
const inside=(root,file)=>{const rel=relative(root,file);return !!rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep);};
async function copyDirectory(path){
 const root=await safePath.directory(path);
 return {root,stat:await lstat(root,{bigint:true})};
}
async function copyFile(path,root){
 if(typeof path!=='string'||!isAbsolute(path))throw Error('SDK_INVALID_SELECTION');
 const file=await safePath(path,false);
 if(root&&!inside(root,file))throw Error('SDK_INVALID_SELECTION');
 if(!(await lstat(file)).isFile())throw Error('SDK_INVALID_SELECTION');return file;
}
// Only metadata is persisted, never local paths. Pending/uncertain records are not replayed.
export function createSdkIntegration({sdk,getProject,dialogs,registryFile,library,locale=()=> 'ru'}){
 let busy=false,resources=new Set(),workspaces=new Set();const l=(r,e)=>locale()==='ru'?r:e;
 async function registry(){try{const data=JSON.parse((await readBounded(registryFile,1024*1024)).toString('utf8'));if(!data||data.schema!==1||!Array.isArray(data.entries)||data.entries.length>5000||data.entries.some(r=>!idOk(r?.documentId)||!['pending','registered'].includes(r.state)||(r.state==='registered'&&!idOk(r.remoteId))))throw Error('SDK_REGISTRY_INVALID');return data.entries;}catch(e){if(e.code==='ENOENT')return [];throw Error('SDK_REGISTRY_INVALID');}}
 async function persist(entries,signal){await mkdir(dirname(registryFile),{recursive:true});await atomic(registryFile,Buffer.from(JSON.stringify({schema:1,entries})),{signal});}
 const current=()=>{const s=getProject();return s?.file&&!s.dirty&&idOk(s.document?.id)?s.document:null;};
 async function info(){const doc=current();let registration='none';try{if(doc)registration=(await registry()).find(r=>r.documentId===doc.id)?.state??'none';}catch{registration='invalid';}return {...sdk.info(),projectReady:!!doc,registration};}
 async function job(op,fn){if(busy)throw Error('SDK_BUSY');if(!sdk.can(op))throw Error('SDK_UNAVAILABLE');busy=true;try{return await fn();}finally{busy=false;}}
 function decisionSignal(){return AbortSignal.any([sdk.signal,AbortSignal.timeout(120000)]);}
 async function confirm(message,signal=decisionSignal()){
   if(signal.aborted)return false;
   const answer=await dialogs.showMessageBox({type:'question',message,buttons:[l('Продолжить','Continue'),l('Отмена','Cancel')],defaultId:1,cancelId:1,noLink:true,signal});
   return !signal.aborted&&answer.response===0;
 }
 return {info,updates:()=>job('updates',async()=>{const r=await sdk.request('updates');if(!r||!Object.hasOwn(r,'latest'))throw Error('SDK_INVALID_RESPONSE');const v=r.latest;if(v===null)return {latest:null};const version=label(typeof v==='string'?v:v?.version,64);if(!version)throw Error('SDK_INVALID_RESPONSE');return {latest:version};}),openPage:()=>job('openPage',async()=>({opened:(await sdk.request('openPage'))?.opened===true})),openUpdates:()=>job('openUpdates',async()=>({opened:(await sdk.request('openUpdates'))?.opened===true})),
 register:workspaceId=>job('register',async()=>{if(workspaceId!==undefined&&(!idOk(workspaceId)||!workspaces.has(workspaceId)))throw Error('SDK_INVALID_SELECTION');const doc=current();if(!doc)throw Error('SDK_SAVE_PROJECT_FIRST');const entries=await registry(),old=entries.find(r=>r.documentId===doc.id);if(old)return {state:old.state};if(entries.length>=5000)throw Error('SDK_REGISTRY_FULL');const name=label(doc.metadata.name,100);if(!name)throw Error('SDK_INVALID_PROJECT');if(!await confirm(l('Зарегистрировать в Gudex Labs только название проекта «'+name+'»? Файл и путь не передаются.','Register only the project name “'+name+'” in Gudex Labs? No file or path is sent.')))return {state:'cancelled'};if(!sdk.can('register')||current()?.id!==doc.id||current()?.metadata.name!==doc.metadata.name)throw Error('SDK_PROJECT_CHANGED');const record={documentId:doc.id,state:'pending'};entries.push(record);try{await persist(entries,sdk.signal);}catch(error){if(sdk.signal.aborted)throw Error('SDK_UNAVAILABLE');throw error;}if(!sdk.can('register')){entries.pop();await persist(entries);throw Error('SDK_UNAVAILABLE');}const params={name,tags:['patina']};if(workspaceId!==undefined)params.workspaceId=workspaceId;const result=await sdk.request('register',params);if(!idOk(result?.id))throw Error('SDK_INVALID_RESPONSE');record.state='registered';record.remoteId=result.id;await persist(entries);return {state:'registered'};}),
 recent:()=>job('recent',async()=>records(await sdk.request('recent'),10)),workspaces:()=>job('workspaces',async()=>{workspaces=new Set();const r=records(await sdk.request('workspaces'),10);workspaces=new Set(r.map(x=>x.id));return r;}),openWorkspace:id=>job('openWorkspace',async()=>{if(!idOk(id)||!workspaces.has(id))throw Error('SDK_INVALID_SELECTION');await sdk.request('openWorkspace',{id});return {requested:true};}),
 resources:()=>job('resources',async()=>{resources=new Set();const r=records(await sdk.request('resources'),100);resources=new Set(r.map(x=>x.id));return r;}),importResource:id=>job('importResource',async()=>{if(!idOk(id)||!resources.has(id))throw Error('SDK_INVALID_SELECTION');const result=await sdk.request('importResource',{id}); // Launcher owns consent and destination. No path from renderer.
 // SDK 1.0 exports a directory. Let the user choose one supported file in that copy.
 if(result===null||result?.cancelled===true||result?.canceled===true)return {copied:false,imported:false};
 const path=typeof result==='string'?result:result?.path;
 if(typeof path!=='string'||!isAbsolute(path))throw Error('SDK_INVALID_RESPONSE');
 if(!sdk.can('importResource'))return {copied:true,imported:false};
 const signal=decisionSignal();
 const entry=await safePath.inspect(path);let directory=null,file;
 if(entry.directory){
   directory=await copyDirectory(entry.path);
   if(!sdk.can('importResource'))return {copied:true,imported:false};
   const pick=await dialogs.showOpenDialog({title:l('Выберите файл из копии ресурса','Choose a file from the resource copy'),defaultPath:directory.root,properties:['openFile'],filters:[{name:'Patina',extensions:Object.keys(types).map(x=>x.slice(1))}]});
   if(pick.canceled||signal.aborted||!sdk.can('importResource'))return {copied:true,imported:false};
   if(!Array.isArray(pick.filePaths)||pick.filePaths.length!==1)throw Error('SDK_INVALID_SELECTION');
   file=await copyFile(pick.filePaths[0],directory.root);
 }else{file=await copyFile(entry.path,null);}
 const type=types[extname(file).toLowerCase()];if(!type)return {copied:true,imported:false};
 if(!sdk.can('importResource'))return {copied:true,imported:false};
 if(!await confirm(l('Добавить выбранную копию в локальную библиотеку Patina?','Add the exported copy to Patina’s local library?'),signal))return {copied:true,imported:false};
 if(!sdk.can('importResource'))return {copied:true,imported:false};
 if(directory){
   const current=await copyDirectory(path);
   if(current.stat.dev!==directory.stat.dev||current.stat.ino!==directory.stat.ino)throw Error('UNSAFE_PATH');
   file=await copyFile(file,current.root);
 }else{file=await copyFile(file,null);}
 if(signal.aborted||!sdk.can('importResource'))return {copied:true,imported:false};
 try{await library.importFile(file,{type,mode:'library',category:'Gudex Labs'},{signal});}
 catch(error){if(error.message==='ASSET_CANCELLED')return {copied:true,imported:false};throw error;}
 return {copied:true,imported:true};})};
}
