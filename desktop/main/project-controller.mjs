// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {importOptions} from '../../packages/mesh/import-options.mjs';
import {packMaskBitmap} from '../../packages/materials/tile-encode.mjs';
import {hasSpatialStrokes} from '../../packages/document/layers.mjs';
import {assertNormalConventionChange} from '../../packages/document/document.mjs';
import {randomUUID} from 'node:crypto';
import {smartGroup,smartMask,recipeFromGroup} from './smart-job.mjs';
import {validateGenerator} from '../../packages/materials/smart-core.mjs';
import {prepareFill,grayscaleAsset} from './material-job.mjs';
import {findLayer,layerChannels,makeLayer} from '../../packages/document/layers.mjs';
// Native dialogs and all mutations are serialized. The renderer never supplies a filesystem path.
export function createProjectController(projects,dialogs,locale=()=> 'ru'){
 let queue=Promise.resolve(),importAbort=null;const run=fn=>{const job=queue.then(fn);queue=job.catch(()=>{});return job;};
 const l=(ru,en)=>locale()==='en'?en:ru;
 async function ask(message,buttons,defaultId=0,cancelId=buttons.length-1){return (await dialogs.showMessageBox({type:'warning',message,buttons,defaultId,cancelId,noLink:true})).response;}
 const filter=[{name:'Patina Project',extensions:['patina']}];
 async function save(as=false){const s=projects.snapshot();if(!s.document)throw Error('NO_PROJECT');if(!as&&s.file)return projects.save();const r=await dialogs.showSaveDialog({title:l('Сохранить проект','Save project'),defaultPath:(s.document.metadata.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'')||'Untitled')+'.patina',filters:filter});if(r.canceled||!r.filePath)return s;const dest=/\.patina$/i.test(r.filePath)?r.filePath:r.filePath+'.patina';return projects.saveAs(dest,async()=>await ask(l('Заменить существующий файл? Будет сохранена резервная копия.','Replace the existing file? A backup will be kept.'),[l('Заменить','Replace'),l('Отмена','Cancel')],1,1)===0);}
 async function guard(){if(!projects.snapshot().dirty)return true;const r=await ask(l('Сохранить изменения проекта?','Save project changes?'),[l('Сохранить','Save'),l('Не сохранять','Discard'),l('Отмена','Cancel')],0,2);if(r===2)return false;if(r===1)return true;return !(await save()).dirty;}
 const applyMaterial=(target,values)=>run(async()=>{
   if(!target||Object.getPrototypeOf(target)!==Object.prototype||Object.keys(target).length!==4||
     !['documentId','revision','id','slot'].every(key=>Object.hasOwn(target,key))||
     ![target.documentId,target.revision,target.id].every(value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value))||
     !Number.isInteger(target.slot)||target.slot<0||target.slot>=128) throw Error('INVALID_ASSET');
   await projects.flushRecovery?.();
   const current=projects.snapshot();
   if(!current.document||current.document.id!==target.documentId||current.revision!==target.revision) throw Error('ASSET_TARGET_CHANGED');
   return projects.layer({op:'material-apply',slot:target.slot,id:target.id,values});
 });
 function assetTarget(target){
   const current=projects.snapshot();
   if(!target||Object.getPrototypeOf(target)!==Object.prototype||Object.keys(target).some(k=>!['documentId','revision','id','slot','channel'].includes(k))||!Number.isInteger(target.slot)||target.slot<0||!current.document||current.document.id!==target.documentId||current.revision!==target.revision)throw Error('ASSET_TARGET_CHANGED');
   const layer=findLayer(current.document.layerStacks?.[target.slot]??[],target.id)?.node;
   if(!layer)throw Error('INVALID_ASSET');return {current,layer};
 }
 const applyTextureMaterial=(target,material,signal)=>run(async()=>{
   await projects.flushRecovery?.();const current=projects.snapshot();if(!target||Object.getPrototypeOf(target)!==Object.prototype||Object.keys(target).some(k=>!['documentId','revision','id','slot','channel'].includes(k))||!current.document?.mesh||current.document.id!==target.documentId||current.revision!==target.revision||!Number.isInteger(target.slot)||!current.document.textureSets[target.slot])throw Error('ASSET_TARGET_CHANGED');
   const complete=material.format==='gudex.patmat';const layer=target.id?assetTarget(target).layer:null;if(layer&&layer.type!=='fill'||!layer&&!complete)throw Error('INVALID_ASSET');
   const {mesh,metadata}=current.document,values={},maps={};
   for(const [channel,map] of Object.entries(material.channels)){
     if(signal?.aborted)throw Error('ASSET_CANCELLED');
     if(!layerChannels.includes(channel))throw Error('INVALID_ASSET');
     if(map.kind==='constant')values[channel]=map.value;
     else maps[channel]=await prepareFill(mesh,target.slot,metadata.resolution,channel,map,material.images[map.image],metadata.normalConvention,signal);
   }
   if(signal?.aborted)throw Error('ASSET_CANCELLED');
   if(!layer){const node=makeLayer('fill',material.name,randomUUID());for(const c of layerChannels)node.channels[c].enabled=false;for(const [c,v] of Object.entries(values))Object.assign(node.channels[c],{enabled:true,value:v});for(const c of Object.keys(maps))node.channels[c].enabled=true;if(Object.keys(maps).length)node.fillMaps=maps;return projects.layer({op:'material-insert',slot:target.slot,node});}
   return projects.layer({op:'material-textures',slot:target.slot,id:target.id,values,maps,...(complete?{replace:true}:{})});
 });
 const applyMask=(target,preset,signal)=>run(async()=>{
   if(signal?.aborted)throw Error('ASSET_CANCELLED');
   await projects.flushRecovery?.();const {current,layer}=assetTarget(target);
   const res=current.document.metadata.resolution;if(![256,512,1024,2048,4096].includes(res))throw Error('BRUSH_RESOLUTION');
   if(layer.mask&&await ask(l('Заменить существующую маску?','Replace existing mask?'),[l('Заменить','Replace'),l('Отмена','Cancel')],1,1)!==0)return current;
   const {data}=await grayscaleAsset(preset.image,{resolution:res,component:preset.component,bottom:true,signal});
   if(signal?.aborted)throw Error('ASSET_CANCELLED');
   return projects.layer({op:'mask-paste',slot:target.slot,id:target.id,mask:{name:preset.name,enabled:true,inverted:false,base:0,strokes:[],bitmap:packMaskBitmap(Buffer.from(data,'base64'),res)}});
 });
 const applySmart=(target,material,signal)=>run(async()=>{
   await projects.flushRecovery?.();const current=projects.snapshot();if(!target||!current.document?.mesh||current.document.id!==target.documentId||current.revision!==target.revision||!Number.isInteger(target.slot)||!current.document.textureSets[target.slot])throw Error('ASSET_TARGET_CHANGED');
   const group=await smartGroup(current.document,target.slot,material,{signal});if(signal?.aborted)throw Error('ASSET_CANCELLED');return projects.layer({op:'smart-insert',slot:target.slot,node:group});
 });
 const applySmartMask=(target,material,signal)=>run(async()=>{
   const {current,layer}=assetTarget(target);if(layer.mask&&await ask(l('Заменить существующую маску?','Replace existing mask?'),[l('Заменить','Replace'),l('Отмена','Cancel')],1,1)!==0)return current;
   const mask=await smartMask(current.document,target.slot,material.generator,null,{signal});if(signal?.aborted)throw Error('ASSET_CANCELLED');return projects.layer({op:'mask-paste',slot:target.slot,id:target.id,mask});
 });
 const saveSmartRecipe=target=>run(async()=>{const {layer}=assetTarget(target);return recipeFromGroup(layer);});
 const applyBrush=async(preset,signal)=>{if(signal?.aborted)throw Error('ASSET_CANCELLED');const alpha=preset.alpha?await grayscaleAsset(preset.alpha,{signal}):null;if(signal?.aborted)throw Error('ASSET_CANCELLED');return {assetBrush:true,settings:preset.settings??null,alpha};};
 return {get:()=>projects.snapshot(),cancelImport:()=>{importAbort?.abort();return !!importAbort;},run,applyMaterial,applyTextureMaterial,applyMask,applyBrush,applySmart,applySmartMask,saveSmartRecipe,initialize:()=>run(async()=>{await projects.init();let r;try{r=await projects.recovery();}catch{const choice=await ask(l('Файл восстановления повреждён. Удалить его или завершить приложение?','Recovery file is invalid. Delete it or exit?'),[l('Удалить','Delete'),l('Выход','Exit')],1,1);if(choice===1)return false;await projects.discardRecovery();return true;}if(r){const choice=await ask(l('Найден несохранённый проект. Восстановить как отдельную копию?','Unsaved project found. Restore as a separate copy?'),[l('Восстановить','Restore'),l('Удалить','Discard'),l('Выход','Exit')],0,2);if(choice===2)return false;if(choice===0)await projects.restore(r);else await projects.discardRecovery();}return true;}),
 command:(name,payload)=>run(async()=>{if(name!=='brushLive')await projects.flushRecovery?.();switch(name){case 'new':if(await guard())await projects.new(payload);break;case 'open':{const r=await dialogs.showOpenDialog({title:l('Открыть проект','Open project'),properties:['openFile'],filters:filter});if(!r.canceled&&r.filePaths?.length===1&&await guard())await projects.open(r.filePaths[0]);break;}case 'recent':if(typeof payload!=='string'||!/^[a-f0-9]{64}$/.test(payload))throw Error('UNKNOWN_RECENT');if(await guard())await projects.openRecent(payload);break;case 'importUDIM':case 'replaceMesh':case 'importMesh':{const options=importOptions(payload);if(!projects.snapshot().document)throw Error('NO_PROJECT');const replacing=name==='replaceMesh',doc=projects.snapshot().document;if(replacing&&!doc.mesh)throw Error('NO_MESH');if(!replacing&&doc.mesh)throw Error('MESH_EXISTS');if(replacing&&await ask(l('Заменить модель? Слои сохраняются только при совместимых UV. Запечённые карты будут удалены, маски генераторов останутся как снимки до повторного запекания и пересчёта. Будет создана локальная резервная копия.','Replace mesh? Layers require compatible UVs. Baked maps will be cleared; generator masks remain snapshots until rebaked and refreshed. A local backup will be kept.'),[l('Заменить','Replace'),l('Отмена','Cancel')],1,1)!==0)break;const r=await dialogs.showOpenDialog({title:l('Импорт модели','Import mesh'),properties:['openFile'],filters:[{name:'3D Mesh',extensions:['obj','gltf','glb','ply','fbx']}]});if(!r.canceled&&r.filePaths?.length===1){importAbort=new AbortController();try{if(replacing)await projects.replaceMesh(r.filePaths[0],importAbort.signal,!!doc.mesh.udimTiles,options);else await projects.importMesh(r.filePaths[0],importAbort.signal,name==='importUDIM',options);}catch(e){if(e.message!=='IMPORT_CANCELLED')throw e;}finally{importAbort=null;}}break;}case 'importStencil':{
   if(payload!==undefined) throw Error('INVALID_COMMAND');
   const result=await dialogs.showOpenDialog({title:l('Загрузить трафарет','Load stencil'),properties:['openFile'],
     filters:[{name:'PNG / JPEG',extensions:['png','jpg','jpeg']}]});
   if(result.canceled||result.filePaths?.length!==1) return null;
   return projects.importStencil(result.filePaths[0]);
 }case 'importMask':{
   if(!payload||Object.getPrototypeOf(payload)!==Object.prototype||Object.keys(payload).length!==2||
      !Number.isInteger(payload.slot)||typeof payload.id!=='string'||!/^[0-9a-f-]{36}$/i.test(payload.id)) throw Error('INVALID_MASK');
   const result=await dialogs.showOpenDialog({title:l('Импорт растровой маски','Import bitmap mask'),properties:['openFile'],
     filters:[{name:'PNG / JPEG',extensions:['png','jpg','jpeg']}]});
   if(!result.canceled&&result.filePaths?.length===1) await projects.importMask(result.filePaths[0],payload);
   break;
 }case 'fillMap':{
   const {current,layer}=assetTarget(payload?.target),channel=payload?.target?.channel,old=layer.fillMaps?.[channel];
   if(!old||!layerChannels.includes(channel))throw Error('INVALID_FILL_MAP');
   let value=null;
   if(payload.patch!==null){const patch=payload.patch;if(!patch||Object.getPrototypeOf(patch)!==Object.prototype||Object.keys(patch).some(k=>!['projection','filter','scale','offset','rotation'].includes(k)))throw Error('INVALID_FILL_MAP');
     value=await prepareFill(current.document.mesh,payload.target.slot,current.document.metadata.resolution,channel,{...old.map,...patch},old.image,current.document.metadata.normalConvention);}
   await projects.layer({op:'material-textures',slot:payload.target.slot,id:payload.target.id,values:{},maps:{[channel]:value}});break;
 }case 'anchor':{
   const {layer}=assetTarget(payload?.target);if(!layer.mask||!(payload.source===null||typeof payload.source==='string'))throw Error('ANCHOR_INVALID');const mask={...layer.mask};if(payload.source===null)delete mask.anchor;else mask.anchor=payload.source;await projects.layer({op:'mask-paste',slot:payload.target.slot,id:payload.target.id,mask});break;
 }case 'generator':{
   const {current,layer}=assetTarget(payload?.target);if(!layer.mask?.generator)throw Error('INVALID_GENERATOR');
   const mask=await smartMask(current.document,payload.target.slot,validateGenerator(payload.generator),layer.mask);await projects.layer({op:'mask-paste',slot:payload.target.slot,id:payload.target.id,mask});break;
 }case 'brushLive':return projects.brushLive(payload);case 'brush':await projects.brush(payload);break;case 'layer':if(['stroke','mask-stroke','mask-bitmap','material-apply','material-textures','material-insert','smart-insert'].includes(payload?.op))throw Error('INVALID_COMMAND');await projects.layer(payload);break;case 'repairResource':{const r=await dialogs.showOpenDialog({title:l('Выберите оригинальную карту (точный SHA-256)','Select original map (exact SHA-256)'),properties:['openFile'],filters:[{name:'PNG / JPEG',extensions:['png','jpg','jpeg']}]});if(!r.canceled&&r.filePaths?.length===1)await projects.repairResource(r.filePaths[0]);break;}case 'restoreAdvanced':if(await guard())await projects.restoreAdvanced();break;case 'edit':{const doc=projects.snapshot().document;if(doc)assertNormalConventionChange(doc,payload?.normalConvention);if(doc&&payload?.resolution!==doc.metadata.resolution&&(doc.version===4||doc.layerStacks?.some(hasSpatialStrokes))){if(await ask(l('Изменить разрешение? Мазки и маски будут пересчитаны с возможной потерей мелких деталей. Исходные текстуры заливок будут заново растеризованы. Сохранится локальная копия.','Change resolution? Paint and masks will be resampled, possibly losing fine details. Fill maps will be rasterized from their source images. A local backup will be kept.'),[l('Изменить','Resize'),l('Отмена','Cancel')],1,1)===0)await projects.resize(payload);}else await projects.edit(payload);break;}case 'undo':await projects.undo();break;case 'redo':await projects.redo();break;case 'save':await save();break;case 'saveAs':await save(true);break;case 'close':if(await guard())await projects.close();break;default:throw Error('INVALID_COMMAND');}return projects.snapshot();}),
 close:()=>run(async()=>{await projects.flushRecovery?.();if(!await guard())return false;await projects.close();return true;})};
}
