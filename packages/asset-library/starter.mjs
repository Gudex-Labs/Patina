// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {PNG} from 'pngjs';
import {contentHash,encodeMaterial,MATERIAL_FORMAT} from '../materials/schema.mjs';
import {encodePreset} from './presets.mjs';

const provenance={author:'Gudex Patina',source:'Original procedural Patina starter resources',license:'Local Patina starter content'};
const byte=value=>Math.max(0,Math.min(255,Math.round(value)));
const scalar=value=>({kind:'constant',value:[value,value,value]});
const color=(r,g,b)=>({kind:'constant',value:[r,g,b]});
const noise=(x,y)=>{
  let n=Math.imul(x+203,0x9e3779b1)^Math.imul(y+483,0x85ebca6b);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  return ((n^(n>>>15))>>>0)/0x100000000;
};

function png(sample,size=128) {
  const data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const [r,g,b]=sample(x,y,size);
    data.set([byte(r),byte(g),byte(b),255],(y*size+x)*4);
  }
  return PNG.sync.write({width:size,height:size,data});
}

function surface(source,colorSpace) {
  const id=contentHash(source);
  return {
    map:{kind:'texture',image:id,colorSpace,projection:'uv',filter:'linear',scale:[1,1],offset:[0,0],rotation:0},
    image:{[id]:{mime:'image/png',data:source.toString('base64')}}
  };
}

function material(file,name,category,tags,channels,images={}) {
  return {file,options:{type:'material',mode:'library',category},
    bytes:encodeMaterial({format:MATERIAL_FORMAT,version:1,name,tags,provenance,channels,images})};
}

export function starterResources() {
  const timber=surface(png((x,y,size)=>{
    const grain=Math.sin(y/size*36*Math.PI+1.3*Math.sin(x/size*4*Math.PI)+.38*Math.sin(x/size*8*Math.PI));
    const v=grain*22+(noise(x,y)-.5)*15;
    return [143+v,85+v*.7,49+v*.43];
  }),'srgb');
  const limestone=surface(png((x,y,size)=>{
    const ridge=Math.sin((x+y)/size*8*Math.PI+.7*Math.sin(y/size*4*Math.PI));
    const v=ridge*11+(noise(x,y)-.5)*28;
    return [151+v,151+v,142+v];
  }),'srgb');
  const panels=surface(png((x,y,size)=>{
    const trace=4*Math.sin(y/size*14*Math.PI);
    const dot=noise(x,y)>.994?26:0,v=trace+dot;
    return [28+v,63+v,104+v];
  }),'srgb');
  const stamp=png((x,y,size)=>{
    const r=Math.min(1,Math.hypot(x+.5-size/2,y+.5-size/2)/(size*.45));
    const grey=255*(1-r*r*(3-2*r));return [grey,grey,grey];
  });
  const noiseMap=png((x,y)=>{const grey=noise(x,y)*255;return [grey,grey,grey];});
  const brush=encodePreset({format:'gudex.patbrush',version:1,name:'Soft round',tags:['Round','Soft'],provenance,
    settings:{size:48,flow:.65,hardness:.45,spacing:.18,opacity:1},alpha:null},'brush');
  const mask=encodePreset({format:'gudex.patmask',version:1,name:'Fine noise mask',tags:['Noise'],provenance,image:{mime:'image/png',data:noiseMap.toString('base64')},component:'luminance'},'mask');
  const texturedBrush=encodePreset({format:'gudex.patbrush',version:1,name:'Grain brush',tags:['Grain'],provenance,settings:{size:64,flow:.75,hardness:.65,spacing:.15,opacity:1},alpha:{mime:'image/png',data:noiseMap.toString('base64')}},'brush');
  return [
    material('copper.patmat','Copper','Metal',['Copper','Metal'],{baseColor:color(.96,.64,.52),roughness:scalar(.29),metallic:scalar(1)}),
    material('panel.patmat','Painted blue steel','Metal',['Paint','Steel'],{baseColor:panels.map,roughness:scalar(.46),metallic:scalar(.08)},panels.image),
    material('plastic.patmat','Dark molded plastic','Plastic',['Matte','Plastic'],{baseColor:color(.16,.17,.18),roughness:scalar(.53),metallic:scalar(0)}),
    material('wood.patmat','Warm wood','Wood',['Grain','Wood'],{baseColor:timber.map,roughness:scalar(.63)},timber.image),
    material('stone.patmat','Limestone','Stone',['Matte','Stone'],{baseColor:limestone.map,roughness:scalar(.78)},limestone.image),
    {file:'noise.png',bytes:noiseMap,options:{type:'texture',mode:'library',name:'Fine noise',tags:['Noise'],provenance}},
    {file:'soft-round.png',bytes:stamp,options:{type:'alpha',mode:'library',name:'Soft round alpha',tags:['Round'],provenance}},
    {file:'soft-round.patbrush',bytes:brush,options:{type:'brush',mode:'library',category:'Round'}},
    {file:'grain.patbrush',bytes:texturedBrush,options:{type:'brush',mode:'library',category:'Texture'}},
    {file:'fine-noise.patmask',bytes:mask,options:{type:'mask',mode:'library',category:'Noise'}}
  ];
}

export async function seedStarterResources(library,{signal}={}) {
  for(const {file,bytes,options} of starterResources()) await library.importBytes(bytes,file,options,{signal});
}
