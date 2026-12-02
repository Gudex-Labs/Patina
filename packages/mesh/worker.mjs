// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort,workerData} from 'node:worker_threads';import {importMesh} from './import.mjs';
import {transformImport} from './import-options.mjs';
import {splitUDIM} from './udim.mjs';import {diagnose} from './geometry.mjs';
try{const result=await importMesh(workerData.file,workerData.options,{diagnostics:false});result.mesh=transformImport(result.mesh,workerData.options);if(workerData.udim){result.mesh=splitUDIM(result.mesh);}result.diagnostics=diagnose(result.mesh);parentPort.postMessage({ok:true,...result})}catch(e){parentPort.postMessage({ok:false,error:/^[A-Z_]{2,40}$/.test(e.message)?e.message:e.code||'INVALID_MESH'})}
