// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {decodeImage} from '../../packages/asset-library/image-codec.mjs';
import {decodeMaterialImage,validateChannelMap,contentHash} from '../../packages/materials/schema.mjs';
export async function prepareFill(mesh,slot,res,channel,map,image,normalConvention='opengl',signal){
 if(signal?.aborted)throw Error('ASSET_CANCELLED');
 validateChannelMap(channel,map);
 if(![256,512,1024,2048,4096].includes(res))throw Error('BRUSH_RESOLUTION');
 const bytes=decodeMaterialImage(image);
 if(contentHash(bytes)!==map.image)throw Error('INVALID_MATERIAL');
 const decoded=await decodeImage(bytes,{maxDimension:4096,maxPixels:16*1024*1024,signal});
 return prepareDecodedFill(mesh,slot,res,channel,map,image,decoded,normalConvention,signal);
}
// Shared worker entry after a validated image has been decoded.
export async function prepareDecodedFill(mesh,slot,res,channel,map,image,decoded,normalConvention='opengl',signal){
 if(signal?.aborted)throw Error('ASSET_CANCELLED');
 validateChannelMap(channel,map);
 if(![256,512,1024,2048,4096].includes(res)||!Number.isInteger(decoded.width)||!Number.isInteger(decoded.height)||decoded.width<1||decoded.height<1||decoded.width>4096||decoded.height>4096||!(decoded.pixels instanceof Uint8Array)||decoded.pixels.length!==decoded.width*decoded.height*4)throw Error('INVALID_MATERIAL');
 const data=await new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('../../packages/materials/fill-worker.mjs',import.meta.url),{workerData:[mesh,slot,res,channel,map,decoded,normalConvention],resourceLimits:{maxOldGenerationSizeMb:384}});
   let done=false;const finish=(e,v)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);void worker.terminate();e?reject(Error(e)):resolve(v);};
   const cancel=()=>finish('ASSET_CANCELLED');const timer=setTimeout(()=>finish('ASSET_TIMEOUT'),res>1024?180000:30000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
   worker.once('message',r=>finish(r.error,r.packed??r.rgb));worker.once('error',()=>finish('ASSET_DECODE_FAILED'));worker.once('exit',()=>finish('ASSET_DECODE_FAILED'));
 });
 return {resolution:res,...(data.encoding?data:{data:Buffer.from(data).toString('base64')}),image,map};
}
export async function grayscaleAsset(image,{resolution=null,component='luminance',bottom=false,signal}={}){
 if(signal?.aborted)throw Error('ASSET_CANCELLED');
 const {width,height,pixels}=await decodeImage(decodeMaterialImage(image),{maxDimension:4096,maxPixels:16*1024*1024,signal});
 const scale=Math.min(1,512/Math.max(width,height)),w=resolution??Math.max(1,Math.floor(width*scale)),h=resolution??Math.max(1,Math.floor(height*scale));
 const data=Buffer.alloc(w*h);
 for(let y=0;y<h;y++){
  if(y%32===0){await new Promise(resolve=>setImmediate(resolve));if(signal?.aborted)throw Error('ASSET_CANCELLED');}
  for(let x=0;x<w;x++){
  const i=(Math.min(height-1,Math.floor(((bottom?h-y-1:y)+.5)*height/h))*width+Math.min(width-1,Math.floor((x+.5)*width/w)))*4;
  data[y*w+x]=component==='alpha'?pixels[i+3]:Math.round((component==='red'?pixels[i]:.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*pixels[i+3]/255);
 }}
 if(signal?.aborted)throw Error('ASSET_CANCELLED');
 return {width:w,height:h,data:data.toString('base64')};
}
