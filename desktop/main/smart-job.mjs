// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {randomUUID} from 'node:crypto';
import {makeLayer,layerChannels} from '../../packages/document/layers.mjs';
import {makeMask} from '../../packages/document/masks.mjs';
import {prepareFill} from './material-job.mjs';
import {validateSmart} from '../../packages/materials/smart-catalog.mjs';
import {validateGenerator} from '../../packages/materials/smart-core.mjs';
export function generateMasks(doc,slot,generators,{signal}={}){const res=doc.metadata.resolution;if(![256,512,1024,2048,4096].includes(res))throw Error('BRUSH_RESOLUTION');generators.forEach(validateGenerator);if(signal?.aborted)throw Error('ASSET_CANCELLED');if(!generators.length)return Promise.resolve([]);return new Promise((resolve,reject)=>{const worker=new Worker(new URL('../../packages/materials/smart-worker.mjs',import.meta.url),{workerData:{generators,res,record:doc.bakedMaps,slot},resourceLimits:{maxOldGenerationSizeMb:192}});let done=false;const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);void worker.terminate();err?reject(Error(err)):resolve(value);};const cancel=()=>finish('ASSET_CANCELLED');const timer=setTimeout(()=>finish('ASSET_TIMEOUT'),res>1024?180000:45000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();worker.once('message',r=>finish(r.error,r.results));worker.once('error',()=>finish('GENERATOR_FAILED'));worker.once('exit',()=>finish('GENERATOR_FAILED'));});}
export async function texturedSmartGroup(doc,slot,recipe,{signal,prepare=prepareFill}={}){
 validateSmart(recipe);if(recipe.version!==2)throw Error('INVALID_SMART_MATERIAL');
 const {material}=recipe,res=doc.metadata.resolution;
 if(![256,512,1024,2048,4096].includes(res))throw Error('BRUSH_RESOLUTION');
 const group=makeLayer('group',recipe.name,randomUUID());
 const base=makeLayer('fill','PBR surface / Original maps',randomUUID());
 for(const c of layerChannels)base.channels[c].enabled=false;
 base.fillMaps={};
 for(const [channel,map] of Object.entries(material.channels)){
   if(signal?.aborted)throw Error('ASSET_CANCELLED');
   base.channels[channel].enabled=true;
   if(map.kind==='constant')base.channels[channel].value=map.value.slice();
   else base.fillMaps[channel]=await prepare(doc.mesh,slot,res,channel,map,material.images[map.image],doc.metadata.normalConvention,signal);
 }
 if(signal?.aborted)throw Error('ASSET_CANCELLED');
 // Neutral, disabled adjustment layers never overwrite the downloaded appearance.
 const adjustment=(name,channel,value,blend)=>{const l=makeLayer('fill',name,randomUUID());for(const c of layerChannels)l.channels[c].enabled=false;Object.assign(l.channels[channel],{enabled:true,value,blend});l.visible=false;return l;};
 const tint=adjustment('Tint / Multiply','baseColor',[1,1,1],'multiply');
 const rough=adjustment('Roughness override','roughness',[.5,.5,.5],'normal');
 group.children=[tint,rough,base];
 return group;
}
export async function smartGroup(doc,slot,material,options){if(material.version===2)return texturedSmartGroup(doc,slot,material,options);const specs=material.layers,generated=await generateMasks(doc,slot,specs.filter(s=>s.generator).map(s=>s.generator),options);let index=0;const group=makeLayer('group',material.name,randomUUID());group.children=specs.map(s=>{const layer=makeLayer('fill',s.name,randomUUID());for(const c of layerChannels)layer.channels[c].enabled=false;for(const [c,v] of Object.entries({baseColor:s.color,roughness:Array(3).fill(s.roughness),metallic:Array(3).fill(s.metallic),height:Array(3).fill(s.height)}))Object.assign(layer.channels[c],{enabled:true,value:v});if(s.generator)layer.mask={...makeMask(0,'Generator · '+s.generator.source),generator:s.generator,bitmap:generated[index++]};return layer;}).reverse();return group;}
export async function smartMask(doc,slot,g,old=null,options){const [data]=await generateMasks(doc,slot,[g],options);return {...(old??makeMask(0,'Generator · '+g.source)),generator:g,bitmap:data};}

// Export only the supported procedural recipe subset; never silently drop edits.
export function recipeFromGroup(group){
 const fail=()=>{throw Error('SMART_RECIPE_UNSUPPORTED');};
 const standard=c=>c.opacity===1&&c.blend==='normal';
 if(group?.type!=='group'||group.mask||!group.visible||group.children.length<1||group.children.length>8||Object.values(group.channels).some(c=>!c.enabled||!standard(c)))fail();
 const channels=['baseColor','roughness','metallic','height'];
 const layers=[...group.children].reverse().map(layer=>{
   if(layer.type!=='fill'||!layer.visible||layer.fillMaps||layer.children.length||Object.entries(layer.channels).some(([key,c])=>!standard(c)||c.enabled!==channels.includes(key)))fail();
   if(layer.mask&&(!layer.mask.generator||!layer.mask.enabled||layer.mask.inverted||layer.mask.anchor||layer.mask.strokes.length||layer.mask.base!==0))fail();
   return {name:layer.name,color:layer.channels.baseColor.value.slice(),roughness:layer.channels.roughness.value[0],metallic:layer.channels.metallic.value[0],height:layer.channels.height.value[0],generator:layer.mask?.generator??null};
 });
 return {format:'gudex.patsmart',version:1,name:group.name,category:'Custom',tags:['Procedural','Custom'],provenance:{author:'Patina user',source:'Locally saved procedural layer group',license:'User-owned local preset'},layers};
}
