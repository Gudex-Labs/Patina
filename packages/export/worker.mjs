// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort,workerData} from 'node:worker_threads';
import {open} from 'node:fs/promises';
import {join} from 'node:path';
import {createRaster} from './raster.mjs';
import {encodePNG} from './png.mjs';
const abort=new AbortController();parentPort.on('message',message=>{if(message==='cancel')abort.abort();});
try{
 const {doc,plan,directory}=workerData,raster=createRaster(doc);let done=0;
 for(const file of plan.files){if(abort.signal.aborted)throw Error('EXPORT_CANCELLED');parentPort.postMessage({progress:{done,total:plan.files.length,file:file.name}});const {pixels,components}=await raster.image(file,plan,abort.signal);if(abort.signal.aborted)throw Error('EXPORT_CANCELLED');const png=encodePNG(file.dimension,file.dimension,components,pixels,{srgb:file.srgb});if(abort.signal.aborted)throw Error('EXPORT_CANCELLED');const handle=await open(join(directory,file.name),'wx');parentPort.postMessage({owned:file.name});try{await handle.writeFile(png);await handle.sync();}finally{await handle.close();}done++;parentPort.postMessage({progress:{done,total:plan.files.length,file:file.name}});}
 if(abort.signal.aborted)throw Error('EXPORT_CANCELLED');parentPort.postMessage({ok:true});
}catch(e){parentPort.postMessage({error:abort.signal.aborted?'EXPORT_CANCELLED':/^[A-Z_]+$/.test(e.message)?e.message:e.code||'EXPORT_IO'});}finally{parentPort.close();}
