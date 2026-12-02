// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {FILL_TILE} from "./tile-codec.mjs";
// Browser-safe validation of embedded fill maps. RGB8 linear, bottom-origin.
const plain=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const fail=()=>{throw Error('INVALID_FILL_MAP');};
const b64=(s,n)=>typeof s==='string'&&s.length===Math.ceil(n/3)*4&&/^[A-Za-z0-9+/]+$/.test(s);
export function validateFillMap(m,res=null){
 if(!plain(m)||![256,512,1024,2048,4096].includes(m.resolution)||(res!==null&&m.resolution!==res)||!plain(m.image)||!plain(m.map))fail();
 if(m.encoding==='deflate-tiles-v1'){
   if(Object.keys(m).length!==6||![1,3].includes(m.components)||!Array.isArray(m.tiles)||m.tiles.length!==(m.resolution/FILL_TILE)**2)fail();
   const max=Math.ceil((FILL_TILE**2*m.components+64)/3)*4;
   for(const t of m.tiles)if(typeof t!=='string'||!t.length||t.length>max||t.length%4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(t))fail();
 }else if(Object.keys(m).length!==4||m.resolution>1024||!b64(m.data,m.resolution**2*3))fail();
 const {image,map}=m;
 if(Object.keys(image).length!==2||!['image/png','image/jpeg'].includes(image.mime)||typeof image.data!=='string'||!image.data.length||image.data.length>Math.ceil(16*1024*1024/3)*4||image.data.length%4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(image.data))fail();
 const vector=(v,p)=>Array.isArray(v)&&v.length===2&&v.every(p);
 if(Object.keys(map).length!==8||map.kind!=='texture'||typeof map.image!=='string'||!(/^[a-f0-9]{64}$/).test(map.image)||!['linear','srgb'].includes(map.colorSpace)||!['uv','triplanar'].includes(map.projection)||!['nearest','linear'].includes(map.filter)||!vector(map.scale,v=>Number.isFinite(v)&&Math.abs(v)>=1/1024&&Math.abs(v)<=1024)||!vector(map.offset,v=>Number.isFinite(v)&&Math.abs(v)<=1024)||!Number.isFinite(map.rotation)||Math.abs(map.rotation)>Math.PI*2)fail();
 return m;
}
