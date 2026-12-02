// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort,workerData} from 'node:worker_threads';
import {rasterGenerator,bakedSource,validateGenerator} from './smart-core.mjs';
import {packMaskBitmap} from './tile-encode.mjs';
import {decodeBakedMap} from '../baking/document-maps.mjs';
try{const {generators,res,record,slot}=workerData;const baked=new Map(),results=[];for(const g of generators){validateGenerator(g);const kind=bakedSource[g.source];let source=null;if(kind){if(!record?.sets.find(s=>s.slot===slot)?.maps[kind])throw Error('GENERATOR_BAKE_REQUIRED');if(!baked.has(kind))baked.set(kind,{res:record.resolution,data:await decodeBakedMap(record,slot,kind)});source=baked.get(kind);}results.push(packMaskBitmap(rasterGenerator(g,res,source),res));}parentPort.postMessage({results});}catch(e){parentPort.postMessage({error:/^[A-Z_]+$/.test(e.message)?e.message:'GENERATOR_FAILED'});}
