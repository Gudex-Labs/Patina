// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {inspectImage} from './image-header.mjs';
import {MAX_MATERIAL_BYTES} from '../materials/schema.mjs';
import {PRESET_MAX_BYTES,PRESET_MIME} from './presets.mjs';

const knownErrors=new Set(['ASSET_DECODE_FAILED','ASSET_IMAGE_LIMIT','INVALID_MATERIAL','INVALID_ASSET_PRESET','ASSET_HDR_INVALID']);

function imageJob(data,transferList,signal) {
  if(signal?.aborted) return Promise.reject(Error('ASSET_CANCELLED'));
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./image-worker.mjs',import.meta.url),{
      workerData:data,transferList,resourceLimits:{maxOldGenerationSizeMb:256,stackSizeMb:4}
    });
    let settled=false;
    const finish=(error,result)=>{
      if(settled) return;
      settled=true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      void worker.terminate().catch(()=>{});
      if(error) reject(Error(error));
      else resolve(result);
    };
    const cancel=()=>finish('ASSET_CANCELLED');
    const timer=setTimeout(()=>finish('ASSET_TIMEOUT'),(data.header?.width*data.header?.height>1024**2||data.materialSource)?90000:15000);
    worker.once('message',result=>{
      if(result.ok) finish(null,result.data);
      else finish(knownErrors.has(result.error)?result.error:'ASSET_DECODE_FAILED');
    });
    worker.once('error',()=>finish('ASSET_DECODE_FAILED'));
    worker.once('exit',()=>finish('ASSET_DECODE_FAILED'));
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted) cancel();
  });
}

async function runImage(bytes,{signal,maxDimension,maxPixels,thumbnailSize=0}={}) {
  if(signal?.aborted) throw Error('ASSET_CANCELLED');
  if(!Number.isInteger(thumbnailSize)||thumbnailSize<0||thumbnailSize>256) throw Error('ASSET_IMAGE_LIMIT');
  const header=inspectImage(bytes,{maxDimension,maxPixels});
  const source=Uint8Array.from(bytes);
  return imageJob({source,header,thumbnailSize},[source.buffer],signal);
}

export function decodeImage(bytes,options={}) {
  return runImage(bytes,{...options,thumbnailSize:0});
}

export function imageThumbnail(bytes,{size=96,...options}={}) {
  if(!Number.isInteger(size)||size<1||size>256) return Promise.reject(Error('ASSET_IMAGE_LIMIT'));
  return runImage(bytes,{...options,thumbnailSize:size});
}

export function materialThumbnail(bytes,{signal,size=96}={}) {
  if(!(bytes instanceof Uint8Array)||bytes.length>MAX_MATERIAL_BYTES) return Promise.reject(Error('INVALID_MATERIAL'));
  if(!Number.isInteger(size)||size<1||size>256) return Promise.reject(Error('ASSET_IMAGE_LIMIT'));
  const materialSource=Uint8Array.from(bytes);
  return imageJob({materialSource,thumbnailSize:size},[materialSource.buffer],signal);
}

export function presetThumbnail(bytes,type,{signal,size=96}={}) {
  if(!(bytes instanceof Uint8Array)||bytes.length>PRESET_MAX_BYTES||!Object.hasOwn(PRESET_MIME,type)) return Promise.reject(Error('INVALID_ASSET_PRESET'));
  if(!Number.isInteger(size)||size<1||size>256) return Promise.reject(Error('ASSET_IMAGE_LIMIT'));
  const presetSource=Uint8Array.from(bytes);
  return imageJob({presetSource,presetType:type,thumbnailSize:size},[presetSource.buffer],signal);
}

export function hdrJob(bytes,{signal,lighting=false}={}){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>16*1024*1024)return Promise.reject(Error('ASSET_IMAGE_LIMIT'));
 const hdrSource=Uint8Array.from(bytes);return imageJob({hdrSource,hdrLighting:lighting},[hdrSource.buffer],signal);
}
