// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {decodeSmart,encodeSmart} from '../../packages/materials/smart-catalog.mjs';
import {hdrJob} from '../../packages/asset-library/image-codec.mjs';
import {extname} from 'node:path';
import {atomic} from '../../packages/io/project-files.mjs';
import {decodePreset} from '../../packages/asset-library/presets.mjs';
import {decodeMaterial,validHash,contentHash} from '../../packages/materials/schema.mjs';

export const assetChannels={assetsList:'patina:assets-list',assetThumbnail:'patina:asset-thumbnail',assetImport:'patina:asset-import',
  assetCancel:'patina:asset-cancel',assetSeed:'patina:asset-seed',assetEdit:'patina:asset-edit',assetStatus:'patina:asset-status',
  assetRelink:'patina:asset-relink',assetRemove:'patina:asset-remove',assetExport:'patina:asset-export',assetApply:'patina:asset-apply',assetSaveSmart:'patina:asset-save-smart'};

const extensions={'smart-material':['patsmart'],'smart-mask':['patsmartmask'],material:['patmat'],brush:['patbrush'],mask:['patmask'],texture:['png','jpg','jpeg'],alpha:['png','jpg','jpeg'],environment:['hdr']};
const invalid=()=>{throw Error('INVALID_ASSET');};
const plain=value=>value&&Object.getPrototypeOf(value)===Object.prototype;

export function createAssetController(library,dialogs,{locale=()=> 'ru',realPack=false,applyMaterial,applyTextureMaterial,applyMask,applyBrush,applySmart,applySmartMask,saveSmartRecipe,embedAsset,
  referencedBy=()=>[]}={}) {
  let active=null,applyActive=null;
  const l=(ru,en)=>locale()==='ru'?ru:en;
  function filter(type) {
    if(!Object.hasOwn(extensions,type)) throw Error('ASSET_UNSUPPORTED');
    return [{name:extensions[type].map(ext=>ext.toUpperCase()).join(' / '),extensions:extensions[type]}];
  }

  async function job(work,{application=false}={}) {
    if(application?applyActive:active) throw Error('ASSET_BUSY');
    const controller=new AbortController();
    if(application)applyActive=controller;else active=controller;
    try {return await work(controller.signal);}
    finally {if(application)applyActive=null;else active=null;}
  }

  async function open(type,title) {
    const result=await dialogs.showOpenDialog({title,properties:['openFile','dontAddToRecent'],filters:filter(type)});
    return !result.canceled&&result.filePaths?.length===1?result.filePaths[0]:null;
  }

  return {
    assetsList(filters) {
      if(filters!==undefined&&(!plain(filters)||Object.keys(filters).some(key=>!['query','type','category','tag','favorites'].includes(key)))) invalid();
      return library.list(filters);
    },
    async assetThumbnail(id) {
      return 'data:image/png;base64,'+(await library.thumbnail(id)).toString('base64');
    },
    assetImport(options) {
      if(!plain(options)||!Object.hasOwn(extensions,options.type)||!['library','linked','embedded'].includes(options.mode)) invalid();
      if(options.mode==='embedded'&&typeof embedAsset!=='function') throw Error('ASSET_EMBED_UNAVAILABLE');
      return job(async signal=>{
        const file=await open(options.type,l('Импорт ресурса','Import asset'));
        if(!file) return null;
        const result=await library.importFile(file,options,{signal});
        if(options.mode==='embedded') return embedAsset(result.entry,result.bytes);
        return result;
      });
    },
    assetCancel() {
      const current=active??applyActive;current?.abort();
      return !!current;
    },
    cancelAll() {
      const pending=!!(active||applyActive);active?.abort();applyActive?.abort();return pending;
    },
    assetSeed() {return realPack?library.refreshPack():job(async signal=>(await import('../../packages/asset-library/starter.mjs')).seedStarterResources(library,{signal}));},
    assetEdit(id,patch) {return library.edit(id,patch);},
    async assetStatus(id) {
      const status=await library.status(id);
      if(status!=='ready') return {status,canApply:false};
      const {entry,bytes}=await library.resolve(id);
      const canApply=entry.type==='smart-material'?typeof applySmart==='function':entry.type==='smart-mask'?typeof applySmartMask==='function':entry.type==='material'?(typeof applyTextureMaterial==='function'||typeof applyMaterial==='function'&&Object.values(decodeMaterial(bytes).channels).every(map=>map.kind==='constant')):entry.type==='mask'?typeof applyMask==='function':entry.type==='brush'||entry.type==='alpha'?typeof applyBrush==='function':entry.type==='environment'||entry.type==='texture'&&typeof applyTextureMaterial==='function';
      return {status,canApply};
    },
    async assetRelink(id) {
      if(!validHash(id)) invalid();
      const entry=(await library.list()).find(item=>item.id===id);
      if(entry?.mode!=='linked') invalid();
      const file=await open(entry.type,l('Восстановить связь с ресурсом','Relink asset'));
      return file?library.relink(id,file):null;
    },
    async assetRemove(id) {
      if(!validHash(id)) invalid();
      const result=await dialogs.showMessageBox({type:'warning',
        message:l('Удалить ресурс из локальной библиотеки?','Remove this asset from the local library?'),
        buttons:[l('Удалить','Remove'),l('Отмена','Cancel')],defaultId:1,cancelId:1,noLink:true});
      return result.response===0?library.remove(id,{referencedBy}):null;
    },
    async assetExport(id) {
      const {entry,bytes}=await library.resolve(id);
      const suffix=extname(entry.sourceName).toLowerCase();
      const name=entry.name.replace(/[<>:"/\\|?*]/g,'_').replace(/[. ]+$/,'')||'Asset';
      const result=await dialogs.showSaveDialog({title:l('Экспорт ресурса','Export asset'),defaultPath:name+suffix,filters:filter(entry.type)});
      if(result.canceled||!result.filePath) return false;
      const picked=extname(result.filePath).toLowerCase();
      if(picked&&picked!==suffix) throw Error('ASSET_UNSUPPORTED');
      await atomic(picked?result.filePath:result.filePath+suffix,bytes,{exclusive:true});
      return true;
    },
    assetSaveSmart(target){return job(async signal=>{if(!saveSmartRecipe)throw Error('ASSET_APPLY_UNAVAILABLE');const recipe=await saveSmartRecipe(target);const file=(recipe.name.replace(/[^a-z0-9_-]+/gi,'-').slice(0,100)||'custom')+'.patsmart';return library.importBytes(encodeSmart(recipe),file,{type:'smart-material',mode:'library',category:'Custom'},{signal});});},
    async assetApply(id,target) {
      return job(async signal=>{
        const {entry,bytes}=await library.resolve(id);
        if(signal.aborted)throw Error('ASSET_CANCELLED');
        if(entry.type==='smart-material')return applySmart?.(target,decodeSmart(bytes),signal)??invalid();
        if(entry.type==='smart-mask')return applySmartMask?.(target,decodeSmart(bytes),signal)??invalid();
        if(entry.type==='environment')return {assetEnvironment:true,lighting:await hdrJob(bytes,{signal,lighting:true})};
        if(entry.type==='brush')return applyBrush?.(decodePreset(bytes,'brush'),signal)??invalid();
        if(entry.type==='alpha')return applyBrush?.({alpha:{mime:entry.format,data:bytes.toString('base64')}},signal)??invalid();
        if(entry.type==='mask')return applyMask?.(target,decodePreset(bytes,'mask'),signal)??invalid();
        if(entry.type==='texture'){
          const channel=target?.channel;
          const hash=contentHash(bytes);
          return applyTextureMaterial?.(target,{channels:{[channel]:{kind:'texture',image:hash,colorSpace:['baseColor','emissive'].includes(channel)?'srgb':'linear',projection:'uv',filter:'linear',scale:[1,1],offset:[0,0],rotation:0}},images:{[hash]:{mime:entry.format,data:bytes.toString('base64')}}},signal)??invalid();
        }
        if(entry.type!=='material')invalid();
        const material=decodeMaterial(bytes),{channels}=material;
        // The full material path replaces its channel set atomically, even for constant-only recipes.
        if(applyTextureMaterial)return applyTextureMaterial(target,material,signal);
        if(target?.id===null||Object.values(channels).some(map=>map.kind!=='constant'))throw Error('ASSET_TEXTURE_NOT_READY');
        if(!applyMaterial)throw Error('ASSET_APPLY_UNAVAILABLE');
        const {channel,...base}=target??{};
        return applyMaterial(base,Object.fromEntries(Object.entries(channels).map(([channel,map])=>[channel,map.value])));
      },{application:true});
    }
  };
}
