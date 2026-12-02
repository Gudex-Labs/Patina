// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort,workerData} from 'node:worker_threads';
import {rasterFill} from './fill-raster.mjs';
import {packFillTiles} from './tile-encode.mjs';
try{const rgb=await rasterFill(...workerData);if(workerData[2]>1024)parentPort.postMessage({packed:packFillTiles(rgb,workerData[2],workerData[3])});else parentPort.postMessage({rgb},[rgb.buffer]);}catch(e){parentPort.postMessage({error:e.message});}
