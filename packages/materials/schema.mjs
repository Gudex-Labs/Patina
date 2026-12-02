// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createHash} from 'node:crypto';
import {layerChannels} from '../document/layers.mjs';

export const MATERIAL_FORMAT='gudex.patmat';
export const MAX_MATERIAL_BYTES=24*1024*1024;
export const MAX_IMAGE_BYTES=16*1024*1024;
const textureFields=['kind','image','colorSpace','projection','filter','scale','offset','rotation'];
const allowedColorSpace=new Set(['baseColor','emissive']);
const invalid=()=>{throw Error('INVALID_MATERIAL');};
const plain=value=>value&&Object.getPrototypeOf(value)===Object.prototype;
const exact=(value,keys)=>plain(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const unit=value=>Number.isFinite(value)&&value>=0&&value<=1;
const vector=(values,count,valid)=>Array.isArray(values)&&values.length===count&&Array.from(values).every(valid);
export const contentHash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export const metadataText=(value,limit)=>typeof value==='string'&&value.length<=limit&&value.trim()===value&&!/[\x00-\x1f\x7f]/.test(value);

export function validateProvenance(value) {
  return exact(value,['author','license','source'])&&metadataText(value.author,160)&&
    metadataText(value.license,160)&&value.license.length>0&&metadataText(value.source,1024)&&value.source.length>0;
}

export function validateTags(tags) {
  return Array.isArray(tags)&&tags.length<=32&&Array.from(tags).every(tag=>metadataText(tag,40)&&tag.length>0)&&
    new Set(tags.map(tag=>tag.toLowerCase())).size===tags.length;
}

export function validateChannelMap(channel,map) {
  if(!layerChannels.includes(channel)) invalid();
  if(map?.kind==='constant') {
    if(!exact(map,['kind','value'])||!vector(map.value,3,unit)) invalid();
    if(!['baseColor','emissive','normal'].includes(channel)&&(map.value[0]!==map.value[1]||map.value[0]!==map.value[2])) invalid();
    return map;
  }
  if(!exact(map,textureFields)||map.kind!=='texture'||!validHash(map.image)||
    !(map.colorSpace==='linear'||map.colorSpace==='srgb'&&allowedColorSpace.has(channel))||
    !['uv','triplanar'].includes(map.projection)||!['nearest','linear'].includes(map.filter)||
    !vector(map.scale,2,value=>Number.isFinite(value)&&Math.abs(value)>=1/1024&&Math.abs(value)<=1024)||
    !vector(map.offset,2,value=>Number.isFinite(value)&&Math.abs(value)<=1024)||
    !Number.isFinite(map.rotation)||Math.abs(map.rotation)>Math.PI*2) invalid();
  return map;
}

export function decodeMaterialImage(image) {
  if(!exact(image,['mime','data'])||!['image/png','image/jpeg'].includes(image.mime)||typeof image.data!=='string'||
    !image.data.length||image.data.length>Math.ceil(MAX_IMAGE_BYTES/3)*4||image.data.length%4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) invalid();
  const bytes=Buffer.from(image.data,'base64');
  if(bytes.length>MAX_IMAGE_BYTES||bytes.toString('base64')!==image.data) invalid();
  return bytes;
}

export function validateMaterial(value) {
  if(!exact(value,['format','version','name','tags','provenance','channels','images'])||
    value.format!==MATERIAL_FORMAT||value.version!==1||!metadataText(value.name,120)||!value.name.length||
    !validateTags(value.tags)||!validateProvenance(value.provenance)||!plain(value.channels)||!plain(value.images)) invalid();
  const channels=Object.entries(value.channels);
  if(!channels.length||channels.length>layerChannels.length) invalid();
  const referenced=new Set();
  for(const [channel,map] of channels) {
    validateChannelMap(channel,map);
    if(map.kind==='texture') referenced.add(map.image);
  }
  if(Object.keys(value.images).length!==referenced.size||[...referenced].some(id=>!Object.hasOwn(value.images,id))) invalid();
  let bytes=0;
  for(const [id,image] of Object.entries(value.images)) {
    const data=decodeMaterialImage(image);
    bytes+=image.data.length;
    if(bytes>MAX_MATERIAL_BYTES||contentHash(data)!==id) invalid();
  }
  return value;
}

export function decodeMaterial(source) {
  if(!(source instanceof Uint8Array)||source.byteLength>MAX_MATERIAL_BYTES) invalid();
  try {
    return validateMaterial(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(source)));
  } catch {
    invalid();
  }
}

export function encodeMaterial(value) {
  const bytes=Buffer.from(JSON.stringify(validateMaterial(value))+'\n');
  if(bytes.length>MAX_MATERIAL_BYTES) invalid();
  return bytes;
}
