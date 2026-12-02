// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {add,camera,cross,dot,mul,normalizePositions,sub,unit} from '../render/math.mjs';

const normalizedMeshes=new WeakMap();

export function pickUV({mesh,slot,view,x,y,width,height,state,uvRect}) {
  if(x<0||x>=width||y<0||y>=height) return null;
  if(view==='uv') {
    const u=(x-uvRect.x)/uvRect.s,v=1-(y-uvRect.y)/uvRect.s;
    return u>=0&&u<1&&v>=0&&v<1?[u,v]:null;
  }
  return pickSurface({mesh,slot,x,y,width,height,state})?.uv??null;
}

export function pickSurface({mesh,slot,x,y,width,height,state}) {
  if(x<0||x>=width||y<0||y>=height) return null;
  let positions=normalizedMeshes.get(mesh);
  if(!positions) {
    positions=normalizePositions(mesh.positions);
    normalizedMeshes.set(mesh,positions);
  }
  const cam=camera(state,width/height);
  const target=unit(sub(state.target,cam.eye));
  const offset=add(mul(cam.x,(2*x/width-1)/cam.projection[0]),mul(cam.y,(1-2*y/height)/cam.projection[5]));
  const origin=state.ortho?add(cam.eye,offset):cam.eye,direction=state.ortho?target:unit(add(target,offset));
  let hit=null,nearest=Infinity;
  for(let i=0;i<mesh.triangleSlots.length;i++) {
    if(state.isolate&&mesh.triangleSlots[i]!==slot) continue;
    const offset=i*9;
    const a=positions.subarray(offset,offset+3);
    const ab=sub(Array.from(positions.subarray(offset+3,offset+6)),a);
    const ac=sub(Array.from(positions.subarray(offset+6,offset+9)),a);
    const p=cross(direction,ac),det=dot(ab,p);
    if(Math.abs(det)<1e-9) continue;
    const from=sub(origin,a),u=dot(from,p)/det;
    if(u<0||u>1) continue;
    const q=cross(from,ab),v=dot(direction,q)/det;
    if(v<0||u+v>1) continue;
    const t=dot(ac,q)/det,depth=t*dot(direction,target);
    if(depth<.005||depth>2000||t>=nearest) continue;
    hit={face:i,u,v,front:det>0};
    nearest=t;
  }
  if(!hit?.front||mesh.triangleSlots[hit.face]!==slot) return null;
  const {face,u,v}=hit,uv=face*6;
  return {position:add(origin,mul(direction,nearest)),uv:[0,1].map(k=>mesh.uvs[uv+k]*(1-u-v)+mesh.uvs[uv+k+2]*u+mesh.uvs[uv+k+4]*v)};
}

export function mirrorPointer(options,point,symmetry) {
  const {state,width,height}=options;
  const hit=pickSurface({...options,x:point.x,y:point.y});
  if(!hit) return null;
  const axis='xyz'.indexOf(symmetry.axis);
  if(axis<0||Math.abs(hit.position[axis]-symmetry.pivot)<1e-6) return null;
  const position=hit.position.slice();
  position[axis]=2*symmetry.pivot-position[axis];
  const cam=camera(state,width/height),delta=sub(position,cam.eye);
  const depth=dot(delta,unit(sub(state.target,cam.eye)));
  if(depth<.005||depth>2000) return null;
  const perspective=state.ortho?1:depth;
  const x=(dot(delta,cam.x)*cam.projection[0]/perspective+1)*width/2;
  const y=(1-dot(delta,cam.y)*cam.projection[5]/perspective)*height/2;
  const shown=pickSurface({...options,x,y});
  if(!shown||Math.hypot(...sub(shown.position,position))>.005) return null;
  return {x,y};
}
