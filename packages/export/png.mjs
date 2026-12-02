// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {deflateSync} from 'node:zlib';
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);out.write(type,4,4,'ascii');out.set(data,8);let crc=0xffffffff;for(let i=4;i<8+data.length;i++)crc=table[(crc^out[i])&255]^(crc>>>8);out.writeUInt32BE((crc^0xffffffff)>>>0,8+data.length);return out;}
export function encodePNG(width,height,components,pixels,{srgb=false}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||![1,3,4].includes(components)||pixels.length!==width*height*components)throw Error('EXPORT_INVALID_IMAGE');
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]={1:0,3:2,4:6}[components];
 const stride=width*components,raw=Buffer.alloc((stride+1)*height);for(let y=0;y<height;y++){const row=y*(stride+1);raw[row]=1;for(let x=0;x<stride;x++)raw[row+1+x]=(pixels[y*stride+x]-(x>=components?pixels[y*stride+x-components]:0))&255;}
 // sRGB applies only to RGB; alpha remains linear. Data maps intentionally omit color profiles.
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),...(srgb?[chunk('sRGB',Buffer.from([0]))]:[]),chunk('IDAT',deflateSync(raw,{level:5})),chunk('IEND',Buffer.alloc(0))]);
}
