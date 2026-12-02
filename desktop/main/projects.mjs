// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {packMaskBitmap} from '../../packages/materials/tile-encode.mjs';
import {smartMask} from './smart-job.mjs';
import {inspectImage} from '../../packages/asset-library/image-header.mjs';
import {replaceDocument,resizeDocument,repairEmbeddedImage} from '../../packages/document/advanced.mjs';
import {prepareFill} from './material-job.mjs';
import {makeStroke,liveStroke} from './brush-job.mjs';
import {diagnose} from '../../packages/mesh/geometry.mjs';
import {decodeImage} from '../../packages/asset-library/image-codec.mjs';
import {importInWorker} from './mesh-job.mjs';
import {mkdir} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {createDocument,History,validate,metadata} from '../../packages/document/document.mjs';
import {verifyProjectBaking} from '../../packages/baking/document-maps.mjs';
import {loadProject,saveProject,readJson,writeJson,writeRecovery,removeFile,readBounded,digest,safePath,readProjectBytes,verifyTextureTiles} from '../../packages/io/project-files.mjs';
export function createProjects(directory,onRecovery=()=>{}){
 const recovery=join(directory,'project-recovery.json'),advancedBackup=join(directory,'advanced-previous.patina'),recentFile=join(directory,'recent-projects.json');let current=null,path=null,hash=null,recents=[],warning=null,diagnostics=null;
 let journalTask=null,journalRequested=false,journalRevision=0;
 const recentId=file=>digest(file);
 const snapshot=()=>({document:current?.doc??null,dirty:current?.dirty??false,canUndo:current?.canUndo??false,canRedo:current?.canRedo??false,file:path?basename(path):null,recents:recents.map(r=>({id:recentId(r.path),name:r.name,file:basename(r.path)})),warning,diagnostics,revision:current?.revision??null,meshKey:current?.meshKey??null,journalRevision,recoveryPending:!!journalTask});
 async function recent(){if(!path)return;recents=[{path,name:current.name},...recents.filter(r=>r.path!==path)].slice(0,12);try{await writeJson(recentFile,recents)}catch{if(warning!=='RECOVERY_FAILED')warning='RECENTS_FAILED'}}
 async function journal(){try{if(current?.dirty)await writeRecovery(recovery,current.recoveryDocument,path);else await removeFile(recovery);warning=null;}catch{warning='RECOVERY_FAILED'}}
 function scheduleJournal(){
   journalRequested=true;
   journalRevision++;
   if(journalTask) return;
   // Recovery writes share one queue. A newer stroke can replace a queued snapshot.
   journalTask=new Promise(resolve=>setImmediate(resolve)).then(async()=>{
     while(journalRequested){
       journalRequested=false;
       await journal();
     }
   }).finally(()=>{
     journalTask=null;
     onRecovery({journalRevision,recoveryPending:false,warning});
   });
 }
 return {snapshot,flushRecovery:()=>journalTask,async init(){await mkdir(directory,{recursive:true});try{const r=await readJson(recentFile);if(Array.isArray(r))recents=r.filter(x=>x&&typeof x.path==='string'&&x.path.length<4096&&typeof x.name==='string'&&x.name.length<=120).slice(0,12)}catch{}},
 async recovery(){try{const r=await readJson(recovery);if(r.version!==1)throw Error('INVALID_RECOVERY');return {document:await verifyProjectBaking(verifyTextureTiles(validate(r.document))),originalFile:typeof r.originalFile==='string'?basename(r.originalFile):null};}catch(e){if(e.code==='ENOENT')return null;throw Error('INVALID_RECOVERY');}},
 async restore(r){await journalTask;current=new History(validate(r.document));diagnostics=r.document.mesh?diagnose(r.document.mesh):null;path=null;hash=null;await journal();return snapshot();},
 async discardRecovery(){await journalTask;await removeFile(recovery);},
 async new(input){await journalTask;diagnostics=null;current=new History(createDocument(input));path=null;hash=null;await journal();return snapshot();},
 async open(file){await journalTask;const loaded=await loadProject(file);current=new History(loaded.doc,true);diagnostics=loaded.doc.mesh?diagnose(loaded.doc.mesh):null;path=loaded.file;hash=loaded.hash;await journal();await recent();return snapshot();},
 async openRecent(id){const r=recents.find(x=>recentId(x.path)===id);if(!r)throw Error('UNKNOWN_RECENT');return this.open(r.path);},
 async importMesh(file,signal,udim=false,options){await journalTask;if(!current)throw Error('NO_PROJECT');if(current.meshKey)throw Error('MESH_EXISTS');const result=await importInWorker(file,signal,udim,options);if(signal?.aborted)throw Error('IMPORT_CANCELLED');current.importMesh(result.mesh);diagnostics=result.diagnostics;await journal();return snapshot();},
 async replaceMesh(file,signal,udim=false,options){await journalTask;if(!current?.meshKey)throw Error('NO_MESH');const rev=current.revision;const result=await importInWorker(file,signal,udim,options);const next=await replaceDocument(current.doc,result.mesh,prepareFill);if(signal?.aborted)throw Error('IMPORT_CANCELLED');validate(next);await writeJson(advancedBackup,current.doc);current.commitAdvanced(next,rev);diagnostics=result.diagnostics;await journal();return snapshot();},
 async resize(input){await journalTask;if(!current)throw Error('NO_PROJECT');const rev=current.revision,next=await resizeDocument(current.doc,metadata(input),prepareFill,smartMask);validate(next);await writeJson(advancedBackup,current.doc);current.commitAdvanced(next,rev);await journal();return snapshot();},
 async restoreAdvanced(){await journalTask;const loaded=await loadProject(advancedBackup);current=new History(loaded.doc);diagnostics=loaded.doc.mesh?diagnose(loaded.doc.mesh):null;path=null;hash=null;await journal();return snapshot();},
 async repairResource(file){await journalTask;if(!current?.meshKey)throw Error('NO_MESH');const bytes=await readBounded(file,16*1024*1024),{mime}=inspectImage(bytes);const rev=current.revision;const next=repairEmbeddedImage(current.doc,digest(bytes),{mime,data:bytes.toString('base64')});current.commitAdvanced(next,rev);await journal();return snapshot();},
 async brush(input){await journalTask;if(!current)throw Error('NO_PROJECT');const stroke=await makeStroke(current.doc,input);if(stroke){current.layer({slot:input.slot,op:'stroke',id:input.id,stroke});await journal();}return snapshot();},
 async importStencil(file){
   if(!/\.(png|jpe?g)$/i.test(file)) throw Error('INVALID_MASK');
   const {width,height,pixels}=await decodeImage(await readBounded(file,8*1024*1024),{maxDimension:2048,maxPixels:4*1024*1024});
   const scale=Math.min(1,512/Math.max(width,height));
   const w=Math.max(1,Math.floor(width*scale)),h=Math.max(1,Math.floor(height*scale));
   const alpha=Buffer.alloc(w*h);
   for(let y=0;y<h;y++) for(let x=0;x<w;x++){
     const i=(Math.floor((y+.5)*height/h)*width+Math.floor((x+.5)*width/w))*4;
     alpha[y*w+x]=Math.round((.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*pixels[i+3]/255);
   }
   return {width:w,height:h,data:alpha.toString('base64')};
 },
 async importMask(file,{slot,id}){
   await journalTask;
   if(!current) throw Error('NO_PROJECT');
   const {res}=current.maskImportTarget(slot,id);
   if(res>4096) throw Error('BRUSH_RESOLUTION');
   if(!/\.(png|jpe?g)$/i.test(file)) throw Error('INVALID_MASK');
   const {width,height,pixels}=await decodeImage(await readBounded(file,16*1024*1024),{maxDimension:4096,maxPixels:16*1024*1024});
   const grayscale=Buffer.alloc(res*res);
   for(let y=0;y<res;y++) for(let x=0;x<res;x++){
     const ix=Math.min(width-1,Math.floor((x+.5)*width/res));
     const iy=Math.min(height-1,Math.floor((res-y-.5)*height/res));
     const i=(iy*width+ix)*4;
     grayscale[y*res+x]=Math.round((.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*pixels[i+3]/255);
   }
   current.layer({slot,id,op:'mask-bitmap',bitmap:packMaskBitmap(grayscale,res)});
   await journal();
   return snapshot();
 },
 async brushLive(input){
   if(!current) throw Error('NO_PROJECT');
   if(input?.revision!==current.revision) throw Error('INVALID_STROKE');
   const stroke=liveStroke(current,input);
   const mask=input.target==='mask';
   current.layer({slot:input.slot,op:mask?'mask-stroke':'stroke',id:input.id,stroke});
   scheduleJournal();
   return {stroke,version:current.version,dirty:current.dirty,canUndo:current.canUndo,canRedo:current.canRedo,warning,revision:current.revision,journalRevision,recoveryPending:true};
 },
 async layer(input){await journalTask;if(!current)throw Error('NO_PROJECT');current.layer(input);await journal();return snapshot();},
 async commitBakeMaps(record,expected){
   await journalTask;
   if(!current)throw Error('BAKE_STALE');
   current.bakeMaps(record,expected);
   await journal();
 },
 async edit(input){await journalTask;if(!current)throw Error('NO_PROJECT');current.edit(metadata(input));await journal();return snapshot();},
 async undo(){await journalTask;if(!current)throw Error('NO_PROJECT');const before=current.meshKey;current.undo();if(before!==current.meshKey)diagnostics=current.meshKey?diagnose(current.mesh):null;await journal();return snapshot();},
 async redo(){await journalTask;if(!current)throw Error('NO_PROJECT');const before=current.meshKey;current.redo();if(before!==current.meshKey)diagnostics=current.meshKey?diagnose(current.mesh):null;await journal();return snapshot();},
 async save(){await journalTask;if(!current||!path)throw Error('NO_PATH');const result=await saveProject(path,current.doc,hash);hash=result.hash;current.markSaved();await journal();await recent();return snapshot();},
 async saveAs(file,confirmOverwrite){await journalTask;if(!current)throw Error('NO_PROJECT');file=await safePath(file);if(file===path)return this.save();let expected=null;try{expected=digest(await readProjectBytes(file));}catch(e){if(e.code!=='ENOENT')throw e;}
 if(expected!==null&&!await confirmOverwrite())return snapshot();const result=await saveProject(file,current.doc,expected);path=result.file;hash=result.hash;current.markSaved();await journal();await recent();return snapshot();},
 async close(){await journalTask;await removeFile(recovery);current=null;path=null;hash=null;warning=null;diagnostics=null;return snapshot();}};
}
