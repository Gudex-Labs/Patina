// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {mkdir,rm,lstat,rmdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {exportPlan} from '../../packages/export/plan.mjs';
import {createPathGuard} from '../../packages/io/path-policy.mjs';
const guard=createPathGuard();
// Output is a new directory, exclusively reserved. Existing folders/files are never replaced.
export function createExportController({getProject,dialogs,locale=()=> 'ru',onProgress=()=>{}}){
 let active=null;const l=(ru,en)=>locale()==='ru'?ru:en;
 function snapshot(identity){const s=getProject();if(!s.document?.mesh||!identity||identity.documentId!==s.document.id||identity.revision!==s.revision)throw Error('EXPORT_STALE');return s.document;}
 async function run(identity,request){if(active)throw Error('EXPORT_BUSY');const doc=snapshot(identity),plan=exportPlan(doc,request);const state={cancelled:false,worker:null,done:null};active=state;
 state.done=(async()=>{let directory=null,created=false,success=false,identityAtCreation=null;const owned=new Set();
 try{const parent=await choosePath();if(!parent||state.cancelled)return {cancelled:true};snapshot(identity);
 // Guard all ancestors and canonicalize the chosen local directory using the existing file policy.
 const probe=await guard(join(parent,'.patina-export-probe'),false);const canonical=dirname(probe);const folderPath=join(canonical,plan.folder);
 if(state.cancelled)return {cancelled:true};
 try{await mkdir(folderPath,{recursive:false});}catch(e){if(e.code==='EEXIST')throw Error('EXPORT_EXISTS');throw e;}directory=folderPath;created=true;identityAtCreation=await lstat(directory,{bigint:true});
 const real=dirname(await guard(join(directory,'.patina-export-probe'),false));if(real!==directory)throw Error('UNSAFE_PATH');
 if(state.cancelled)return {cancelled:true};
 const result=await new Promise((resolve,reject)=>{const worker=new Worker(new URL('../../packages/export/worker.mjs',import.meta.url),{workerData:{doc,plan,directory}});state.worker=worker;let outcome=null;worker.on('message',m=>{if(m.owned)owned.add(m.owned);else if(m.progress)onProgress(m.progress);else outcome=m;});worker.once('error',reject);worker.once('exit',code=>{state.worker=null;if(code!==0||!outcome)reject(Error('EXPORT_WORKER'));else resolve(outcome);});if(state.cancelled)worker.postMessage('cancel');});
 if(state.cancelled||result.error==='EXPORT_CANCELLED')return {cancelled:true};if(!result.ok)throw Error(result.error||'EXPORT_WORKER');success=true;return {count:plan.files.length,directory,files:plan.files.map(f=>f.name)};
 }finally{if(created&&!success){try{const s=await lstat(directory,{bigint:true});if(!identityAtCreation||s.dev!==identityAtCreation.dev||s.ino!==identityAtCreation.ino||!s.isDirectory()||s.isSymbolicLink())throw Error('UNSAFE_PATH');for(const name of owned){const file=join(directory,name);try{const info=await lstat(file);if(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1)await rm(file);}catch(e){if(e.code!=='ENOENT')throw e;}}await rmdir(directory);}catch(e){if(e.code!=='ENOENT')throw Error('EXPORT_CLEANUP_FAILED');}}}
 })().finally(()=>{active=null;});return state.done;
 }
 async function choosePath(){const p=await dialogs.showOpenDialog({title:l('Выберите родительскую папку экспорта','Choose export parent folder'),properties:['openDirectory','createDirectory']});return p.canceled||p.filePaths?.length!==1?null:p.filePaths[0];}
 function cancel(){if(!active)return false;active.cancelled=true;active.worker?.postMessage('cancel');return true;}
 return {start:run,cancel,async stop(){const done=active?.done;cancel();try{await done;}catch{}},get running(){return !!active;}};
}
