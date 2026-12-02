// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {withConvertedMesh} from './mesh-convert.mjs';
import {Worker} from 'node:worker_threads';
export async function importInWorker(file,signal,udim=false,options){try{return await runWorker(file,signal,udim,options);}catch(e){if(!/\.fbx$/i.test(file)||e.message!=='UNSUPPORTED_FBX'||!process.env.PATINA_BLENDER_PATH)throw e;return withConvertedMesh(file,signal,converted=>runWorker(converted,signal,udim,options));}}
function runWorker(file,signal,udim=false,options){return new Promise((resolve,reject)=>{if(signal?.aborted){reject(Error('IMPORT_CANCELLED'));return;}const w=new Worker(new URL('../../packages/mesh/worker.mjs',import.meta.url),{workerData:{file,udim,options},resourceLimits:{maxOldGenerationSizeMb:256}});let settled=false;const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);void w.terminate();error?reject(error):resolve(result);};const cancel=()=>finish(Error('IMPORT_CANCELLED'));const timer=setTimeout(()=>finish(Error('IMPORT_TIMEOUT')),30000);signal?.addEventListener('abort',cancel,{once:true});w.once('message',r=>r.ok?finish(null,r):finish(Error(r.error)));w.once('error',()=>finish(Error('IMPORT_FAILED')));w.once('exit',()=>finish(Error('IMPORT_FAILED')));});}
