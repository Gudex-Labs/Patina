// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createMountedPack} from './mounted-pack.mjs';
import {smartResources,smartThumbnail,decodeSmart} from '../materials/smart-catalog.mjs';
import {HDR_MIME} from '../render/rgbe.mjs';
import {mkdir} from 'node:fs/promises';
import {basename,extname,isAbsolute,join} from 'node:path';
import {atomic,readBounded,removeFile,safePath} from '../io/project-files.mjs';
import {imageThumbnail,materialThumbnail,presetThumbnail,hdrJob} from './image-codec.mjs';
import {inspectImage} from './image-header.mjs';
import {PRESET_MIME,PRESET_MAX_BYTES} from './presets.mjs';
import {
  MAX_IMAGE_BYTES,MAX_MATERIAL_BYTES,encodeMaterial,contentHash,metadataText,validateProvenance,validateTags,validHash
} from '../materials/schema.mjs';

const INDEX_FORMAT='gudex.patina.asset-index',INDEX_BYTES=4*1024*1024,MAX_ENTRIES=2048;
const MAX_LIBRARY_BYTES=2*1024*1024*1024,MAX_QUEUE=16,THUMBNAIL_BYTES=512*1024;
const imageTypes=new Set(['texture','alpha']);
const imageFormats={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
const documentFormats=new Map([
  ['smart-material',{extension:'.patsmart',mime:'application/vnd.gudex.patsmart+json',maxBytes:MAX_MATERIAL_BYTES}],
  ['smart-mask',{extension:'.patsmartmask',mime:'application/vnd.gudex.patsmartmask+json',maxBytes:65536}],
  ['material',{extension:'.patmat',mime:'application/vnd.gudex.patmat+json',maxBytes:MAX_MATERIAL_BYTES}],
  ['brush',{extension:'.patbrush',mime:PRESET_MIME.brush,maxBytes:PRESET_MAX_BYTES}],
  ['mask',{extension:'.patmask',mime:PRESET_MIME.mask,maxBytes:PRESET_MAX_BYTES}]
]);
export const assetCategories=Object.freeze([
  ['material',true],['smart-material',true],['smart-mask',true],['brush',true],['mask',true],
  ['alpha',true],['texture',true],['environment',true]
]);
const entryKeys=['id','type','name','category','tags','provenance','favorite','mode','sourceName','format','size','dimensions','linkedPath','thumbnailHash'];
const importFields=new Set(['type','mode','name','category','tags','provenance']);
const invalid=()=>{throw Error('INVALID_ASSET');};
const exact=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const plain=value=>value&&Object.getPrototypeOf(value)===Object.prototype;
const supportedType=type=>documentFormats.has(type)||imageTypes.has(type)||type==='environment';
const maxBytes=type=>documentFormats.get(type)?.maxBytes??MAX_IMAGE_BYTES;

function validMetadata({name,category,tags,provenance,favorite}) {
  return metadataText(name,120)&&name.length>0&&metadataText(category,60)&&validateTags(tags)&&
    validateProvenance(provenance)&&typeof favorite==='boolean';
}

function mimeFor(type,extension) {
  if(type==='environment'&&extension==='.hdr')return HDR_MIME;
  const document=documentFormats.get(type);
  if(document?.extension===extension) return document.mime;
  if(imageTypes.has(type)&&Object.hasOwn(imageFormats,extension)) return imageFormats[extension];
  throw Error('ASSET_UNSUPPORTED');
}

function validateIndex(input) {
  if(!exact(input,['format','version','entries'])||input.format!==INDEX_FORMAT||input.version!==1||
    !Array.isArray(input.entries)||input.entries.length>MAX_ENTRIES) throw Error('ASSET_INDEX_INVALID');
  const ids=new Set();
  let bytes=0;
  for(const entry of input.entries) {
    const fail=()=>{throw Error('ASSET_INDEX_INVALID');};
    if(!exact(entry,entryKeys)||!validHash(entry.id)||!validHash(entry.thumbnailHash)||ids.has(entry.id)||!supportedType(entry.type)||!validMetadata(entry)||
      !metadataText(entry.sourceName,255)||!entry.sourceName.length||/[\\/]/.test(entry.sourceName)||
      !['library','linked'].includes(entry.mode)||!Number.isInteger(entry.size)||entry.size<1||entry.size>MAX_MATERIAL_BYTES||
      (entry.mode==='library'&&entry.linkedPath!==null)||
      (entry.mode==='linked'&&(typeof entry.linkedPath!=='string'||entry.linkedPath.length>4096||!isAbsolute(entry.linkedPath)))) fail();
    const document=documentFormats.get(entry.type);
    if(document) {
      if(entry.format!==document.mime||entry.dimensions!==null||entry.size>document.maxBytes) fail();
    } else if(!(entry.type==='environment'?entry.format===HDR_MIME:['image/png','image/jpeg'].includes(entry.format))||entry.size>MAX_IMAGE_BYTES||
      !Array.isArray(entry.dimensions)||entry.dimensions.length!==2||
      !entry.dimensions.every(value=>Number.isInteger(value)&&value>0&&value<=4096)) fail();
    ids.add(entry.id);
    bytes+=entry.mode==='library'?entry.size:0;
  }
  if(bytes>MAX_LIBRARY_BYTES) throw Error('ASSET_INDEX_INVALID');
  return input.entries;
}

function publicEntry(entry) {
  const {linkedPath,thumbnailHash,...dto}=entry;
  return structuredClone(dto);
}

export function createAssetLibrary(path,{includeSmart=false,realOnly=false,mountPack=false,packOptions={}}={}) {
  const builtins=new Map((includeSmart?smartResources().filter(r=>!realOnly||r.entry.type==='smart-mask'):[]).map(r=>[r.entry.id,r]));
  const thumbnailsCache=new Map();
  const pack=mountPack?createMountedPack(packOptions):null;
  const favoritesFile=join(path,'mounted-favorites.json');let favoriteLoading;
  const favoritesSet=()=>favoriteLoading??=(async()=>{await index();try{const v=JSON.parse((await readBounded(favoritesFile,256*1024)).toString('utf8'));return new Set(Array.isArray(v)?v.filter(validHash).slice(0,4096):[]);}catch(e){if(e.code!=='ENOENT')console.warn('Patina: mounted favorites:',e.message);return new Set();}})();
  const builtinDto=r=>({...structuredClone(r.entry),builtIn:true});
  if(typeof path!=='string'||!isAbsolute(path)) invalid();
  const indexFile=join(path,'index.json'),objects=join(path,'objects'),thumbnails=join(path,'thumbnails');
  const objectPath=id=>join(objects,id+'.asset'),thumbnailPath=id=>join(thumbnails,id+'.png');
  let loading,queue=Promise.resolve(),queued=0;

  async function load() {
    await mkdir(path,{recursive:true});
    await safePath(indexFile,false);
    await mkdir(objects,{recursive:true});
    await mkdir(thumbnails,{recursive:true});
    await safePath(objectPath('probe'),false);
    await safePath(thumbnailPath('probe'),false);
    let bytes;
    try {bytes=await readBounded(indexFile,INDEX_BYTES);}
    catch(error) {if(error.code==='ENOENT') return new Map();throw error;}
    let input;
    try {input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
    catch {throw Error('ASSET_INDEX_INVALID');}
    return new Map(validateIndex(input).map(entry=>[entry.id,entry]));
  }

  function index() {
    loading??=load().catch(error=>{loading=undefined;throw error;});
    return loading;
  }

  function write(run) {
    if(queued>=MAX_QUEUE) return Promise.reject(Error('ASSET_BUSY'));
    queued++;
    const job=queue.then(async()=>run(await index())).finally(()=>queued--);
    queue=job.catch(()=>{});
    return job;
  }

  async function save(next,signal) {
    const bytes=Buffer.from(JSON.stringify({format:INDEX_FORMAT,version:1,entries:[...next.values()]}));
    if(bytes.length>INDEX_BYTES) throw Error('ASSET_LIBRARY_LIMIT');
    await atomic(indexFile,bytes,{signal});
  }

  async function writeObject(destination,bytes) {
    try {await atomic(destination,bytes,{exclusive:true});return true;}
    catch(error) {
      if(error.message!=='FILE_CHANGED') throw error;
      const stored=await readBounded(destination,Math.max(MAX_MATERIAL_BYTES,THUMBNAIL_BYTES));
      if(!stored.equals(Buffer.from(bytes))) throw Error('ASSET_CORRUPT');
      return false;
    }
  }

  function find(entries,id) {
    if(!validHash(id)) invalid();
    const entry=entries.get(id);
    if(!entry) throw Error('ASSET_NOT_FOUND');
    return entry;
  }

  async function resource(entry) {
    const source=entry.mode==='linked'?entry.linkedPath:objectPath(entry.id);
    let data;
    try {data=await readBounded(source,entry.size);}
    catch(error) {
      if(error.code==='ENOENT') throw Error('ASSET_MISSING');
      if(error.message==='FILE_TOO_LARGE') throw Error('ASSET_CHANGED');
      throw error;
    }
    if(contentHash(data)!==entry.id) throw Error('ASSET_CHANGED');
    return data;
  }

  function importOptions(options,signal) {
    if(!plain(options)||Object.keys(options).some(field=>!importFields.has(field))||
      !['embedded','library','linked'].includes(options.mode)) invalid();
    if(!supportedType(options.type)) throw Error('ASSET_UNSUPPORTED');
    if(signal?.aborted) throw Error('ASSET_CANCELLED');
  }

  async function importSource(entries,bytes,sourceName,linkedPath,options,signal) {
    if(!metadataText(sourceName,255)||!sourceName.length||/[\\/]/.test(sourceName)) invalid();
    const extension=extname(sourceName),format=mimeFor(options.type,extension.toLowerCase());
    const id=contentHash(bytes);
    const duplicate=entries.get(id);
    if(options.mode!=='embedded'&&duplicate) return {entry:publicEntry(duplicate),duplicate:true};
    let preview;
    if(options.type==='environment') preview=await hdrJob(bytes,{signal});
    else if(imageTypes.has(options.type)) preview=await imageThumbnail(bytes,{signal});
    else if(options.type==='material') preview=await materialThumbnail(bytes,{signal});
    else if(['smart-material','smart-mask'].includes(options.type)){const v=decodeSmart(bytes);if(v.format!==(options.type==='smart-material'?'gudex.patsmart':'gudex.patsmartmask'))invalid();preview={name:v.name,tags:v.tags,provenance:v.provenance,thumbnail:v.version===2?(await materialThumbnail(encodeMaterial(v.material),{signal})).thumbnail:smartThumbnail(v)};options={...options,category:options.category||v.category};}
    else preview=await presetThumbnail(bytes,options.type,{signal});
    if(preview.mime&&preview.mime!==format) throw Error('ASSET_UNSUPPORTED');
    const entry={id,type:options.type,name:options.name??preview.name??basename(sourceName,extension),
      category:options.category??'',tags:options.tags??preview.tags??[],provenance:preview.provenance??options.provenance,
      favorite:false,mode:options.mode,sourceName,format,size:bytes.length,
      dimensions:preview.width?[preview.width,preview.height]:null,linkedPath,thumbnailHash:contentHash(preview.thumbnail)};
    if(!validMetadata(entry)) invalid();
    if(signal?.aborted) throw Error('ASSET_CANCELLED');
    if(entry.mode==='embedded') return {entry:publicEntry(entry),bytes,thumbnail:preview.thumbnail,duplicate:false};
    const occupied=[...entries.values()].reduce((total,item)=>total+(item.mode==='library'?item.size:0),0);
    if(entries.size>=MAX_ENTRIES||(entry.mode==='library'&&occupied+entry.size>MAX_LIBRARY_BYTES)) throw Error('ASSET_LIBRARY_LIMIT');
    const next=new Map(entries).set(entry.id,entry);
    const created=[];
    try {
      if(entry.mode==='library'&&await writeObject(objectPath(entry.id),bytes))created.push(objectPath(entry.id));
      if(signal?.aborted)throw Error('ASSET_CANCELLED');
      if(await writeObject(thumbnailPath(entry.id),preview.thumbnail))created.push(thumbnailPath(entry.id));
      await save(next,signal);
    } catch(error) {
      for(const file of created)await removeFile(file).catch(()=>{});
      throw error;
    }
    entries.set(entry.id,entry);
    return {entry:publicEntry(entry),duplicate:false};
  }

  return {
    async init() {await index();},
    async refreshPack(){return pack?pack.refresh():0;},
    async list({query='',type=null,category=null,tag=null,favorites=false}={}) {
      if(!metadataText(query,120)||type!==null&&!assetCategories.some(([category])=>category===type)||category!==null&&!metadataText(category,60)||
        tag!==null&&!metadataText(tag,40)||typeof favorites!=='boolean') invalid();
      const needle=query.toLowerCase(),entries=await index();
      const all=[...entries.values()].map(e=>({...publicEntry(e),...(builtins.has(e.id)?{builtIn:true}:{})}));for(const [id,r] of builtins)if(!entries.has(id))all.push(builtinDto(r));
      if(pack){const fav=await favoritesSet();for(const e of await pack.entries()){const i=all.findIndex(x=>x.id===e.id);if(i>=0){all[i]={...e,favorite:fav.has(e.id)||all[i].favorite};}else all.push({...e,favorite:fav.has(e.id)});}}
      return all.filter(entry=>(!realOnly||!(['smart-material','material'].includes(entry.type)&&entry.provenance?.author==='Gudex Patina'&&['Original mathematical procedural starter library, Stage 11','Original procedural Patina starter resources'].includes(entry.provenance.source)))&&(!type||entry.type===type)&&(!category||entry.category===category)&&
        (!tag||entry.tags.includes(tag))&&(!favorites||entry.favorite)&&
        (!needle||[entry.name,entry.type,entry.category,...entry.tags].some(text=>text.toLowerCase().includes(needle))))
        .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
    },
    importFile(file,options,{signal}={}) {
      return write(async entries=>{
        importOptions(options,signal);
        const source=await safePath(file,false),sourceName=basename(source);
        if(source.length>4096) invalid();
        mimeFor(options.type,extname(sourceName).toLowerCase());
        const bytes=await readBounded(source,maxBytes(options.type));
        return importSource(entries,bytes,sourceName,options.mode==='linked'?source:null,options,signal);
      });
    },
    importBytes(bytes,sourceName,options,{signal}={}) {
      return write(async entries=>{
        importOptions(options,signal);
        if(options.mode==='linked'||!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>maxBytes(options.type)) invalid();
        return importSource(entries,Buffer.from(bytes),sourceName,null,options,signal);
      });
    },
    async resolve(id) {
      if(pack&&await pack.has(id))return pack.resolve(id);
      const entries=await index();if(!entries.has(id)&&builtins.has(id)){const r=builtins.get(id);return {entry:builtinDto(r),bytes:Buffer.from(r.bytes)};}
      const entry=find(entries,id);
      return {entry:publicEntry(entry),bytes:await resource(entry)};
    },
    async status(id) {
      if(pack&&await pack.has(id)){try{await pack.resolve(id);return 'ready';}catch(e){return e.code==='ENOENT'?'missing':e.message==='ASSET_CHANGED'?'changed':Promise.reject(e);}}
      const entries=await index();if(!entries.has(id)&&builtins.has(id))return 'ready';
      const entry=find(entries,id);
      try {await resource(entry);return 'ready';}
      catch(error) {
        if(error.message==='ASSET_MISSING') return 'missing';
        if(error.message==='ASSET_CHANGED') return 'changed';
        throw error;
      }
    },
    async thumbnail(id) {
      if(pack&&await pack.has(id))return pack.thumbnail(id);
      const entries=await index();if(!entries.has(id)&&builtins.has(id)){if(!thumbnailsCache.has(id)){if(thumbnailsCache.size>=64)thumbnailsCache.delete(thumbnailsCache.keys().next().value);thumbnailsCache.set(id,smartThumbnail(builtins.get(id).value));}return Buffer.from(thumbnailsCache.get(id));}
      const entry=find(entries,id);
      const bytes=await readBounded(thumbnailPath(id),THUMBNAIL_BYTES);
      if(contentHash(bytes)!==entry.thumbnailHash||inspectImage(bytes,{maxDimension:96}).mime!=='image/png') throw Error('ASSET_CORRUPT');
      return bytes;
    },
    edit(id,patch) {
      return write(async entries=>{
        if(!plain(patch)||Object.keys(patch).some(key=>!['name','category','tags','favorite','provenance'].includes(key)))invalid();
        if(pack&&await pack.has(id)){if(Object.keys(patch).length!==1||typeof patch.favorite!=='boolean')invalid();const fav=await favoritesSet(),next=new Set(fav);if(patch.favorite)next.add(id);else next.delete(id);await atomic(favoritesFile,Buffer.from(JSON.stringify([...next])));fav.clear();for(const key of next)fav.add(key);if(entries.has(id)){const edited={...entries.get(id),favorite:patch.favorite};const updated=new Map(entries).set(id,edited);await save(updated);entries.set(id,edited);}return {...(await pack.entries()).find(e=>e.id===id),favorite:patch.favorite};}
        if(!entries.has(id)&&builtins.has(id)){const r=builtins.get(id);if(!validMetadata({...r.entry,...patch}))invalid();await importSource(entries,r.bytes,r.entry.sourceName,null,{type:r.entry.type,mode:'library',category:r.entry.category},undefined);}
        const entry=find(entries,id);
        if(!plain(patch)||Object.keys(patch).some(key=>!['name','category','tags','favorite','provenance'].includes(key))) invalid();
        const edited={...entry,...structuredClone(patch)};
        if(!validMetadata(edited)) invalid();
        const next=new Map(entries).set(id,edited);
        await save(next);
        entries.set(id,edited);
        return publicEntry(edited);
      });
    },
    relink(id,file) {
      return write(async entries=>{
        const entry=find(entries,id);
        if(entry.mode!=='linked') invalid();
        const linkedPath=await safePath(file,false),sourceName=basename(linkedPath);
        if(linkedPath.length>4096||!metadataText(sourceName,255)||mimeFor(entry.type,extname(sourceName).toLowerCase())!==entry.format) invalid();
        const edited={...entry,linkedPath,sourceName};
        await resource(edited);
        const next=new Map(entries).set(id,edited);
        await save(next);
        entries.set(id,edited);
        return publicEntry(edited);
      });
    },
    remove(id,{referencedBy}={}) {
      return write(async entries=>{
        if(builtins.has(id)||pack&&await pack.has(id))throw Error('ASSET_BUILTIN');
        const entry=find(entries,id);
        if(typeof referencedBy!=='function') throw Error('ASSET_REFERENCE_CHECK_REQUIRED');
        const references=await referencedBy(id);
        if(!Array.isArray(references)) throw Error('ASSET_REFERENCE_CHECK_REQUIRED');
        if(references.length) throw Error('ASSET_IN_USE');
        const next=new Map(entries);
        next.delete(id);
        await save(next);
        entries.delete(id);
        const paths=[thumbnailPath(id)];
        if(entry.mode==='library') paths.push(objectPath(id));
        const cleanup=await Promise.allSettled(paths.map(removeFile));
        return {removed:true,cleanupPending:cleanup.some(item=>item.status==='rejected')};
      });
    }
  };
}
