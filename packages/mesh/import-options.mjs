// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {cross,sub,unit,validateMesh} from './geometry.mjs';
export function importOptions(input){if(input===undefined)return {scale:1,up:'source',flipV:false,recomputeNormals:false,uvChannel:0};if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).some(k=>!['scale','up','flipV','recomputeNormals','uvChannel'].includes(k)))throw Error('INVALID_IMPORT_OPTIONS');const o={scale:1,up:'source',flipV:false,recomputeNormals:false,uvChannel:0,...input};if(typeof o.scale!=='number'||!Number.isFinite(o.scale)||o.scale<.0001||o.scale>10000||!['source','z-up','x-up'].includes(o.up)||typeof o.flipV!=='boolean'||typeof o.recomputeNormals!=='boolean'||!Number.isInteger(o.uvChannel)||o.uvChannel<0||o.uvChannel>3)throw Error('INVALID_IMPORT_OPTIONS');return o;}
export function transformImport(mesh,input){const o=importOptions(input);if(o.up==='source'&&o.scale===1&&!o.flipV&&!o.recomputeNormals)return validateMesh(mesh);const m={...mesh,positions:[...mesh.positions],normals:[...mesh.normals],uvs:[...mesh.uvs]};const axis=v=>o.up==='z-up'?[v[0],v[2],-v[1]]:o.up==='x-up'?[-v[1],v[0],v[2]]:v;
 for(let i=0;i<m.positions.length;i+=3){m.positions.splice(i,3,...axis(m.positions.slice(i,i+3)).map(x=>x*o.scale));m.normals.splice(i,3,...axis(m.normals.slice(i,i+3)));}
 if(o.recomputeNormals)for(let i=0;i<m.positions.length;i+=9){const n=unit(cross(sub(m.positions.slice(i+3,i+6),m.positions.slice(i,i+3)),sub(m.positions.slice(i+6,i+9),m.positions.slice(i,i+3))));m.normals.splice(i,9,...n,...n,...n);}
 // Flip in each UV tile rather than mapping multi-tile UVs into negative space.
 if(o.flipV)for(let i=0;i<m.uvs.length;i+=6){const v=[m.uvs[i+1],m.uvs[i+3],m.uvs[i+5]],tile=Math.floor(Math.min(...v)+1e-9);if(Math.max(...v)>tile+1+1e-9)throw Error('UDIM_CROSS_TILE');for(let k=1;k<6;k+=2)m.uvs[i+k]=2*tile+1-m.uvs[i+k];}
 for(const a of [m.positions,m.normals,m.uvs])for(let i=0;i<a.length;i++)if(a[i]===0)a[i]=0;
 return validateMesh(m);
}
