// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {defaultsByChannel,layerChannels} from '../document/layers.mjs';
import {sampleChannelMap} from './sample.mjs';
import {diffuse,specular,integrateBRDF} from '../render/environment.mjs';
import {add,clamp,cross,dot,linearToSrgb,mul,unit} from '../render/math.mjs';

const up=[0,1,0],view=[0,0,1];
const rgba=value=>Math.round(255*clamp(value,0,1));

function shade(material,images,position) {
  const tangent=unit(cross(up,position));
  const bitangent=cross(position,tangent);
  const uv=[Math.atan2(position[0],position[2])/(2*Math.PI)+.5,Math.asin(position[1])/Math.PI+.5];
  const coordinates={uv,position,normal:position,tangent,bitangent};
  const sample=channel=>{
    const map=material.channels[channel];
    return map?sampleChannelMap(channel,map,images.get(map.image),coordinates):defaultsByChannel[layerChannels.indexOf(channel)];
  };
  const base=sample('baseColor'),rough=Math.max(.045,sample('roughness')[0]);
  const metal=sample('metallic')[0],ao=sample('ao')[0],emissive=sample('emissive');
  const [nx,ny,nz]=sample('normal').map(value=>2*value-1);
  const normal=unit(add(add(mul(tangent,nx),mul(bitangent,ny)),mul(position,nz)));
  const nv=Math.max(dot(normal,view),.0001);
  const reflected=add(mul(normal,2*dot(normal,view)),mul(view,-1));
  const incident=diffuse(normal,8),reflection=specular(reflected,rough,12);
  const [brdfScale,brdfBias]=integrateBRDF(nv,rough,12);
  const color=base.map((value,component)=>{
    const f0=.04*(1-metal)+metal*value;
    const f=f0+(Math.max(1-rough,f0)-f0)*(1-nv)**5;
    const light=((1-f)*(1-metal)*incident[component]*value+reflection[component]*(f0*brdfScale+brdfBias))*ao+emissive[component];
    return rgba(linearToSrgb(light/(1+light)));
  });
  return [...color,rgba(sample('opacity')[0])];
}

export function renderMaterialThumbnail(material,images,size) {
  const pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const u=(x+.5-size/2)/(size*.43),v=(size/2-y-.5)/(size*.43);
    const index=(y*size+x)*4;
    const radius=u*u+v*v;
    if(radius<1) pixels.set(shade(material,images,[u,v,Math.sqrt(1-radius)]),index);
  }
  return {width:size,height:size,pixels};
}
