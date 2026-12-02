// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {deflateSync} from 'node:zlib';
import {FILL_TILE} from './tile-codec.mjs';
export function packFillTiles(rgb,res,channel){
 if(![256,512,1024,2048,4096].includes(res)||rgb.length!==res*res*3)throw Error('INVALID_FILL_MAP');
 const components=['baseColor','normal','emissive'].includes(channel)?3:1,columns=res/FILL_TILE,tiles=[],raw=Buffer.alloc(FILL_TILE**2*components);
 for(let ty=0;ty<columns;ty++)for(let tx=0;tx<columns;tx++){
  for(let y=0;y<FILL_TILE;y++){
   const start=((ty*FILL_TILE+y)*res+tx*FILL_TILE)*3;
   if(components===3)raw.set(rgb.subarray(start,start+FILL_TILE*3),y*FILL_TILE*3);
   else for(let x=0;x<FILL_TILE;x++)raw[y*FILL_TILE+x]=rgb[start+x*3];
  }
  tiles.push(deflateSync(raw,{level:3}).toString('base64'));
 }
 return {encoding:'deflate-tiles-v1',components,tiles};
}
export function packMaskBitmap(gray,res){
 if(gray.length!==res*res||![256,512,1024,2048,4096].includes(res))throw Error('INVALID_MASK');
 if(res<=1024)return {resolution:res,data:Buffer.from(gray).toString('base64')};
 const columns=res/FILL_TILE,raw=Buffer.alloc(FILL_TILE**2),tiles=[];
 for(let ty=0;ty<columns;ty++)for(let tx=0;tx<columns;tx++){
  for(let y=0;y<FILL_TILE;y++){const start=(ty*FILL_TILE+y)*res+tx*FILL_TILE;raw.set(gray.subarray(start,start+FILL_TILE),y*FILL_TILE);}
  tiles.push(deflateSync(raw,{level:3}).toString('base64'));
 }
 return {resolution:res,encoding:'deflate-tiles-v1',tiles};
}
