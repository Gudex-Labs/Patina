// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {decodeMaterialImage,metadataText,validateProvenance,validateTags} from '../materials/schema.mjs';

const baseFields=['format','version','name','tags','provenance'];
const settingBounds={size:[1,256],flow:[0,1],hardness:[0,1],spacing:[.05,1],opacity:[0,1]};
export const PRESET_MAX_BYTES=24*1024*1024;
export const PRESET_MIME={brush:'application/vnd.gudex.patbrush+json',mask:'application/vnd.gudex.patmask+json'};
const formats={brush:'gudex.patbrush',mask:'gudex.patmask'};
const invalid=()=>{throw Error('INVALID_ASSET_PRESET');};
const exact=(object,keys)=>object&&Object.getPrototypeOf(object)===Object.prototype&&
  Object.keys(object).length===keys.length&&keys.every(key=>Object.hasOwn(object,key));

function validatePreset(value,type) {
  const fields=type==='brush'?['settings','alpha']:['image','component'];
  if(!Object.hasOwn(formats,type)||!exact(value,[...baseFields,...fields])||value.format!==formats[type]||value.version!==1||
    !metadataText(value.name,120)||!value.name.length||!validateTags(value.tags)||!validateProvenance(value.provenance)) invalid();
  if(type==='brush') {
    if(!exact(value.settings,Object.keys(settingBounds))) invalid();
    for(const [key,[min,max]] of Object.entries(settingBounds)) {
      const input=value.settings[key];
      if(!Number.isFinite(input)||input<min||input>max) invalid();
    }
    if(value.alpha!==null) decodeMaterialImage(value.alpha);
  } else {
    if(!['red','alpha','luminance'].includes(value.component)) invalid();
    decodeMaterialImage(value.image);
  }
  return value;
}

export function encodePreset(value,type) {
  const bytes=Buffer.from(JSON.stringify(validatePreset(value,type))+'\n');
  if(bytes.length>PRESET_MAX_BYTES) invalid();
  return bytes;
}

export function decodePreset(bytes,type) {
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>PRESET_MAX_BYTES) invalid();
  try {return validatePreset(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),type);}
  catch {invalid();}
}
