// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {bytesFromBase64,inflateTile,FILL_TILE} from './tile-codec.mjs';
export function bitmapBytes(bitmap){
 if(!bitmap.encoding)return bytesFromBase64(bitmap.data);
 const res=bitmap.resolution,columns=res/FILL_TILE,out=new Uint8Array(res*res);
 for(let key=0;key<bitmap.tiles.length;key++){
  const tile=inflateTile(bitmap.tiles[key],1),x=(key%columns)*FILL_TILE,y=Math.floor(key/columns)*FILL_TILE;
  for(let row=0;row<FILL_TILE;row++)out.set(tile.subarray(row*FILL_TILE,(row+1)*FILL_TILE),(y+row)*res+x);
 }
 return out;
}
