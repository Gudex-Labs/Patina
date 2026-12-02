// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Explicit UDIM import: independent material/tile stacks using local UVs.
// Faces crossing tile borders are rejected, never silently clamped.
import {MAX_SLOTS,validateMesh} from './geometry.mjs';
export function splitUDIM(mesh){
 validateMesh(mesh);if(mesh.udimTiles)return mesh;
 if(new Set(mesh.slots).size!==mesh.slots.length)throw Error('REMAP_AMBIGUOUS');
 const slots=[],udimTiles=[],lookup=new Map(),uvs=[],triangleSlots=[];
 for(let i=0;i<mesh.triangleSlots.length;i++){
  const uv=mesh.uvs.slice(i*6,i*6+6),u=uv.filter((_,j)=>j%2===0),v=uv.filter((_,j)=>j%2===1);
  const tile=(a)=>{const lo=Math.min(...a),hi=Math.max(...a),n=Math.floor(lo+1e-9);if(lo<n-1e-9||hi>n+1+1e-9)throw Error('UDIM_CROSS_TILE');return n;};
  const x=tile(u),y=tile(v);if(x<0||x>9||y<0||y>99)throw Error('UDIM_RANGE');
  const material=mesh.slots[mesh.triangleSlots[i]],number=1001+x+10*y,key=JSON.stringify([mesh.triangleSlots[i],number]);
  if(!lookup.has(key)){if(slots.length>=MAX_SLOTS)throw Error('MESH_LIMIT');lookup.set(key,slots.length);slots.push(`${material.slice(0,110)} · ${number}`);udimTiles.push({material,tile:number});}
  triangleSlots.push(lookup.get(key));uvs.push(...uv.map((n,j)=>Math.max(0,Math.min(1,n-(j%2?y:x)))));
 }
 return validateMesh({...mesh,slots,udimTiles,triangleSlots,uvs});
}
