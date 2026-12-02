// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {sampleChannelMap} from './sample.mjs';
import {srgbToLinear} from '../render/math.mjs';
import {rasterBakeSurface,sampleBakeSurface} from '../baking/surface.mjs';
import {makeTangentBasis} from '../baking/tangents.mjs';
import {padBakeMaps} from '../baking/padding.mjs';
import {defaultsByChannel,layerChannels} from '../document/layers.mjs';
// Fast UV path: native target resolution, no RGBA intermediate or per-pixel JS arrays.
const srgb=Float64Array.from({length:256},(_,v)=>srgbToLinear(v/255));
const linear=Float64Array.from({length:256},(_,v)=>v/255);
const wrap=(n,m)=>((n%m)+m)%m;
const byte=v=>Math.round(Math.max(0,Math.min(1,v))*255);
function rasterUV(res,channel,map,image,dx){
 const out=new Uint8Array(res*res*3),{width:w,height:h,pixels}=image;
 const lut=map.colorSpace==='srgb'?srgb:linear,cos=Math.cos(map.rotation),sin=Math.sin(map.rotation),[su,sv]=map.scale,[ou,ov]=map.offset;
 const normal=channel==='normal',scalar=!['baseColor','normal','emissive'].includes(channel),nearest=map.filter==='nearest';
 for(let y=0;y<res;y++){
  const b=(y+.5)/res*sv-.5;
  for(let x=0;x<res;x++){
   const a=(x+.5)/res*su-.5,px=(a*cos-b*sin+.5+ou)*w,py=(a*sin+b*cos+.5+ov)*h;
   const lx=Math.floor(px-(nearest?0:.5)),ly=Math.floor(py-(nearest?0:.5));
   const tx=nearest?0:px-.5-lx,ty=nearest?0:py-.5-ly;
   const p00=((h-1-wrap(ly,h))*w+wrap(lx,w))*4;
   const p10=((h-1-wrap(ly,h))*w+wrap(lx+1,w))*4;
   const p01=((h-1-wrap(ly+1,h))*w+wrap(lx,w))*4;
   const p11=((h-1-wrap(ly+1,h))*w+wrap(lx+1,w))*4;
   const fetch=c=>{const q=lut[pixels[p00+c]];if(nearest)return q;const r=q+(lut[pixels[p10+c]]-q)*tx,t=lut[pixels[p01+c]],u=t+(lut[pixels[p11+c]]-t)*tx;return r+(u-r)*ty;};
   let r=fetch(0),g=scalar?r:fetch(1),z=scalar?r:fetch(2);
   if(normal){r=2*r-1;g=2*g-1;z=2*z-1;const nx=(r*cos+g*sin)*Math.sign(su),ny=(g*cos-r*sin)*Math.sign(sv),len=Math.hypot(nx,ny,z);r=len>0?nx/len*.5+.5:.5;g=len>0?ny/len*.5+.5:.5;z=len>0?z/len*.5+.5:1;if(dx)g=1-g;}
   const i=(y*res+x)*3;out[i]=byte(r);out[i+1]=byte(g);out[i+2]=byte(z);
  }
 }
 return out;
}
export async function rasterFill(mesh,slot,res,channel,map,image,normalConvention='opengl'){
 if(![256,512,1024,2048,4096].includes(res))throw Error('BRUSH_RESOLUTION');
 const dx=channel==='normal'&&normalConvention==='directx';
 if(dx){const pixels=image.pixels.slice();for(let i=1;i<pixels.length;i+=4)pixels[i]=255-pixels[i];image={...image,pixels};}
 if(map.projection==='uv')return rasterUV(res,channel,map,image,dx);
 const rgba=new Uint8Array(res*res*4),rgb=new Uint8Array(res*res*3);
 const byte=v=>Math.round(Math.max(0,Math.min(1,v))*255);
 const surface=map.projection==='triplanar'?rasterBakeSurface(mesh,slot,res):null;
 const basis=surface&&channel==='normal'?makeTangentBasis(mesh):null;
 const coords={position:[0,0,0],normal:[0,0,1]};
 for(let i=0;i<res*res;i++){
   let color;
   if(surface){const face=surface.triangleIds[i];if(face>=0){const u=surface.weights[i*2],v=surface.weights[i*2+1];sampleBakeSurface(mesh,face,u,v,coords);const frame=basis?.at(face,u,v,coords.normal);if(!basis||frame)color=sampleChannelMap(channel,map,image,{...coords,...frame});}}
   else color=sampleChannelMap(channel,map,image,{uv:[(i%res+.5)/res,(Math.floor(i/res)+.5)/res]});
   color??=defaultsByChannel[layerChannels.indexOf(channel)];
   if(dx)color=[color[0],1-color[1],color[2]];
   rgba[i*4]=byte(color[0]);rgba[i*4+1]=byte(color[1]);rgba[i*4+2]=byte(color[2]);rgba[i*4+3]=255;
 }
 if(surface)await padBakeMaps({fill:rgba},surface.triangleIds,res,8);
 for(let i=0;i<res*res;i++){rgb[i*3]=rgba[i*4];rgb[i*3+1]=rgba[i*4+1];rgb[i*3+2]=rgba[i*4+2];}
 return rgb;
}
