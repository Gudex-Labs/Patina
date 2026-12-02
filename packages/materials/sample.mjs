// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {add,cross,dot,mul,srgbToLinear,unit} from '../render/math.mjs';

const wrap=(value,size)=>((value%size)+size)%size;
const lerp=(a,b,t)=>a+(b-a)*t;
const signedNormal=color=>color.map(value=>value*2-1);
const encodeNormal=normal=>unit(normal.some(value=>value!==0)?normal:[0,0,1]).map(value=>value*.5+.5);

function texel(image,x,y,channel,decode) {
  const offset=((image.height-1-wrap(y,image.height))*image.width+wrap(x,image.width))*4;
  return decode(image.pixels[offset+channel]/255);
}

function sample(image,[u,v],map) {
  const decode=map.colorSpace==='srgb'?srgbToLinear:value=>value;
  const cos=Math.cos(map.rotation),sin=Math.sin(map.rotation);
  const a=u*map.scale[0]-.5,b=v*map.scale[1]-.5;
  const x=(a*cos-b*sin+.5+map.offset[0])*image.width;
  const y=(a*sin+b*cos+.5+map.offset[1])*image.height;
  if(map.filter==='nearest') return [0,1,2].map(c=>texel(image,Math.floor(x),Math.floor(y),c,decode));
  const left=Math.floor(x-.5),bottom=Math.floor(y-.5);
  const t=x-.5-left,s=y-.5-bottom;
  return [0,1,2].map(c=>lerp(
    lerp(texel(image,left,bottom,c,decode),texel(image,left+1,bottom,c,decode),t),
    lerp(texel(image,left,bottom+1,c,decode),texel(image,left+1,bottom+1,c,decode),t),s));
}

function mapNormal(color,map) {
  const [x,y,z]=signedNormal(color),cos=Math.cos(map.rotation),sin=Math.sin(map.rotation);
  return [(x*cos+y*sin)*Math.sign(map.scale[0]),(y*cos-x*sin)*Math.sign(map.scale[1]),z];
}

const axes=[[1,0,0],[0,1,0],[0,0,1]];
function sampleTriplanar(image,map,position,normal,isNormal,tangent,bitangent) {
  const weights=normal.map(Math.abs),total=weights.reduce((a,b)=>a+b,0);
  let result=[0,0,0];
  for(const [axis,weight] of weights.entries()) {
    if(!weight) continue;
    const face=mul(axes[axis],Math.sign(normal[axis]));
    const side=cross(axes[axis===1?2:1],face);
    const up=cross(face,side);
    const color=sample(image,[dot(position,side),dot(position,up)],map);
    const [x,y,z]=isNormal?mapNormal(color,map):color;
    const value=isNormal?add(add(mul(side,x),mul(up,y)),mul(face,z)):color;
    result=add(result,mul(value,weight/total));
  }
  return isNormal?encodeNormal([dot(result,tangent),dot(result,bitangent),dot(result,normal)]):result;
}

// Coordinates are bottom-origin UVs and model-space orthonormal tangent frames.
export function sampleChannelMap(channel,map,image,coordinates) {
  const isColor=channel==='baseColor'||channel==='emissive',isNormal=channel==='normal';
  if(map.kind==='constant') return isColor?map.value.map(srgbToLinear):map.value;
  if(!image) throw Error('ASSET_MISSING');
  let color;
  if(map.projection==='triplanar') {
    const {position,normal,tangent,bitangent}=coordinates;
    if(!position||!normal||(isNormal&&(!tangent||!bitangent))) throw Error('INVALID_MATERIAL_COORDINATES');
    color=sampleTriplanar(image,map,position,normal,isNormal,tangent,bitangent);
  } else {
    if(!coordinates.uv) throw Error('INVALID_MATERIAL_COORDINATES');
    color=sample(image,coordinates.uv,map);
    if(isNormal) color=encodeNormal(mapNormal(color,map));
  }
  return isColor||isNormal?color:[color[0],color[0],color[0]];
}
