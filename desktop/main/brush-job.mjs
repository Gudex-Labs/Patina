// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {brushValues,validateStroke,MAX_PAINT_RES} from '../../packages/paint-engine/brush.mjs';
import {findVisibleLayer,layerChannels} from '../../packages/document/layers.mjs';
const plain=v=>v&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function brushRequest(doc,request){const fail=()=>{throw Error('INVALID_STROKE')};if(!doc?.mesh||!exact(request,['id','slot','tool','view','width','height','points','settings','camera','uvRect'])||!Number.isInteger(request.slot)||!doc.layerStacks?.[request.slot]||!['brush','eraser'].includes(request.tool)||!['3d','uv'].includes(request.view)||!number(request.width,1,8192)||!number(request.height,1,8192)||!Array.isArray(request.points)||!request.points.length||request.points.length>4096||request.points.some(p=>!exact(p,['x','y','pressure'])||!number(p.x,-16384,16384)||!number(p.y,-16384,16384)||!number(p.pressure,0,1)))fail();const stack=doc.layerStacks[request.slot],layer=findVisibleLayer(stack,request.id);if(layer?.type!=='paint')fail();const res=doc.metadata.resolution;if(res>MAX_PAINT_RES)throw Error('BRUSH_RESOLUTION');const {camera,settings,uvRect}=request;if(!exact(camera,['yaw','pitch','distance','target','ortho','isolate'])||!number(camera.yaw,-1e6,1e6)||!number(camera.pitch,-Math.PI/2,Math.PI/2)||!number(camera.distance,.12,100)||!Array.isArray(camera.target)||camera.target.length!==3||camera.target.some(v=>!number(v,-1e6,1e6))||typeof camera.ortho!=='boolean'||typeof camera.isolate!=='boolean'||!exact(settings,['size','flow','hardness','spacing','opacity'])||!number(settings.size,1,256)||!number(settings.flow,0,1)||!number(settings.hardness,0,1)||!number(settings.spacing,.05,1)||!number(settings.opacity,0,1)||!exact(uvRect,['x','y','s'])||!number(uvRect.x,-1e8,1e8)||!number(uvRect.y,-1e8,1e8)||!number(uvRect.s,.01,200000))fail();const values=brushValues(layer,layerChannels);return {values,res,options:{mesh:doc.mesh,slot:request.slot,state:camera,width:request.width,height:request.height,res,points:request.points,settings,view:request.view,uvRect}};}
export async function makeStroke(doc,request){const {values,res,options}=brushRequest(doc,request);if(!values.some(v=>v!==null))return null;const runs=await new Promise((resolve,reject)=>{const w=new Worker(new URL('../../packages/paint-engine/brush-worker.mjs',import.meta.url),{workerData:options,resourceLimits:{maxOldGenerationSizeMb:128}});let settled=false;const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);void w.terminate();error?reject(error):resolve(result);};const timer=setTimeout(()=>finish(Error('BRUSH_TIMEOUT')),15000);w.once('message',r=>r.ok?finish(null,r.runs):finish(Error(r.error)));w.once('error',()=>finish(Error('BRUSH_FAILED')));w.once('exit',()=>finish(Error('BRUSH_FAILED')));});return runs.length?validateStroke({tool:request.tool,runs,values},res):null;}

export function liveStroke(history,input) {
  const target=input?.target??'paint';
  const keys=['id','slot','tool','runs','documentId','revision',...(input?.target!==undefined?['target']:[]),...(target==='mask'?['value']:[]),...(input?.samples!==undefined?['samples','channel']:[])];
  if(!exact(input,keys)||!['paint','mask'].includes(target)||
     typeof input.id!=='string'||input.id.length!==36||
     !Number.isInteger(input.slot)) throw Error('INVALID_STROKE');
  const {res,documentId,values}=history.brushTarget(input.slot,input.id,target,input.value);
  if(input.documentId!==documentId) throw Error('INVALID_STROKE');
  if(res>MAX_PAINT_RES) throw Error('BRUSH_RESOLUTION');
  const stroke={tool:input.tool,runs:input.runs,values};
  if(input.samples!==undefined) {
    const lane=layerChannels.indexOf(input.channel);
    if(target!=='paint'||lane<0||!values[lane]) throw Error('INVALID_STROKE');
    stroke.values=values.map((value,c)=>lane===c?value:null);
    stroke.samples=input.samples;
  }
  return validateStroke(stroke,res);
}
