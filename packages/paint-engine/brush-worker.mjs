// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort,workerData} from 'node:worker_threads';
import {strokeMask} from './brush.mjs';
try{parentPort.postMessage({ok:true,runs:strokeMask(workerData)});}catch(e){parentPort.postMessage({ok:false,error:/^[A-Z_]{2,40}$/.test(e.message)?e.message:'BRUSH_FAILED'});}
