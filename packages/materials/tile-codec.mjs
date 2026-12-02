// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Inflate} from '../../vendor/pako/inflate.mjs';
export const FILL_TILE=64;
export const bytesFromBase64=s=>{if(typeof Buffer!=='undefined')return Uint8Array.from(Buffer.from(s,'base64'));const raw=atob(s),out=new Uint8Array(raw.length);for(let i=0;i<out.length;i++)out[i]=raw.charCodeAt(i);return out;};
export function inflateTile(encoded,channels){
 const length=FILL_TILE**2*channels;
 if(![1,3].includes(channels)||typeof encoded!=='string'||encoded.length>Math.ceil((length+64)/3)*4)throw Error('INVALID_FILL_MAP');
 const src=bytesFromBase64(encoded),inf=new Inflate({chunkSize:length+1,windowBits:15});let out=null;
 inf.onData=chunk=>{if(out||chunk.length!==length)throw Error('INVALID_FILL_MAP');out=chunk;};
 try{if(!inf.push(src,false)||inf.err||!inf.ended||!out||inf.strm.avail_in!==0)throw Error('INVALID_FILL_MAP');}catch{throw Error('INVALID_FILL_MAP');}
 return out;
}
