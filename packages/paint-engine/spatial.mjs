// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {strokeSamples} from './raster-colors.mjs';
import {layerChannels,blends,defaultsByChannel} from '../document/layers.mjs';
import {srgbToLinear,linearToSrgb,clamp} from '../render/math.mjs';
import {PAINT_TILE, paintPixelBudget, MAX_PAINT_RES} from './brush.mjs';
export const hasPaint=list=>list.some(l=>l.strokes?.length||hasPaint(l.children));
const byte=x=>Math.round(clamp(x,0,1)*255);
export function* spatialOps(list,c,inherited=1,includeEmpty=false,inheritedMasks=[]){const k=layerChannels[c];for(let i=list.length-1;i>=0;i--){const l=list[i],ch=l.channels[k],alpha=inherited*(l.visible&&ch.enabled?ch.opacity:0);if(!alpha)continue;const masks=l.mask?.enabled?[...inheritedMasks,l.id]:inheritedMasks;if(l.type==='group')yield* spatialOps(l.children,c,alpha,includeEmpty,masks);else if(l.type==='fill'||includeEmpty||l.strokes?.some(s=>s.values[c]!==null))yield {layer:l,alpha,masks,mode:blends.indexOf(ch.blend),value:ch.value.map(v=>c===0||c===6?srgbToLinear(v):v)};}}
// CPU raster replay generates straight-alpha source for one channel of one paint layer.
export function paintSource(layer,c,res){const p=new Uint8Array(res*res*4);for(const s of layer.strokes??[]){const v=s.values[c];if(v===null)continue;const packed=strokeSamples(s);for(let i=0;i<s.runs.length;i+=3){const [start,n,coverage]=s.runs.slice(i,i+3),a=coverage/255;for(let j=start*4;j<(start+n)*4;j+=4){const old=p[j+3]/255;if(s.tool==='eraser'){p[j+3]=byte(old*(1-a));continue;}const next=a+old*(1-a);for(let k=0;k<3;k++)p[j+k]=byte(((packed?packed.bytes[packed.offsets[i/3]+(j/4-start)*3+k]/255:v[k])*a+p[j+k]/255*old*(1-a))/next);p[j+3]=byte(next);}}}return p;}
export function initialSpatial(c,res){const p=new Uint8Array(res*res*4),v=defaultsByChannel[c].map(byte);for(let i=0;i<p.length;i+=4){p[i]=v[0];p[i+1]=v[1];p[i+2]=v[2];p[i+3]=255;}return p;}
function blend(a,b,m){switch(m){case 1:return a*b;case 2:return 1-(1-a)*(1-b);case 3:return a<.5?2*a*b:1-2*(1-a)*(1-b);case 4:return a+b;case 5:return a-b;case 6:return Math.min(a,b);case 7:return Math.max(a,b);default:return b;}}
export function compositeSpatial(list,c,res){const p=initialSpatial(c,res);for(const op of spatialOps(list,c)){const source=op.layer.type==='paint'?paintSource(op.layer,c,res):null;for(let j=0;j<p.length;j+=4){const a=op.alpha*(source?source[j+3]/255:1);if(!a)continue;let v=[0,1,2].map(k=>{const x=p[j+k]/255,b=source?source[j+k]/255:op.value[k];return x+(blend(x,b,op.mode)-x)*a;});if(c===3){const n=v.map(x=>2*x-1),len=Math.hypot(...n);v=len>1e-5?n.map(x=>x/len*.5+.5):[.5,.5,1];}for(let k=0;k<3;k++)p[j+k]=byte(v[k]);}}return p;}
export function uvPixels(list,c,res){const p=compositeSpatial(list,c,res),out=new Uint8ClampedArray(p.length);for(let y=0;y<res;y++)for(let x=0;x<res;x++){const i=(y*res+x)*4,j=((res-1-y)*res+x)*4;for(let k=0;k<3;k++)out[j+k]=c===0||c===6?byte(linearToSrgb(p[i+k]/255)):p[i+k];out[j+3]=255;}return out;}
export const spatialFragment=`#version 300 es
precision highp float;precision highp int;
uniform sampler2D previous,sourceMap;uniform vec3 value;uniform float alpha;uniform int mode,channel;uniform bool painted;out vec4 color;
vec3 blend(vec3 a,vec3 b,int m){if(m==1)return a*b;if(m==2)return 1.-(1.-a)*(1.-b);if(m==3)return mix(2.*a*b,1.-2.*(1.-a)*(1.-b),step(vec3(.5),a));if(m==4)return a+b;if(m==5)return a-b;if(m==6)return min(a,b);if(m==7)return max(a,b);return b;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 a=texelFetch(previous,p,0);vec4 b=painted?texelFetch(sourceMap,p,0):vec4(value,1.);float w=alpha*b.a;if(w<=0.){color=a;return;}vec3 v=mix(a.rgb,blend(a.rgb,b.rgb,mode),w);if(channel==3){vec3 n=v*2.-1.;v=length(n)>1e-5?normalize(n)*.5+.5:vec3(.5,.5,1.);}color=vec4(clamp(v,0.,1.),1.);}`;

export class SpatialGPU {
  constructor(gl) {
    this.gl=gl;
    this.map=new Int32Array(128);
    this.reset(0);
  }

  reset(res) {
    const gl=this.gl;
    this.res=res;
    this.map.fill(-1);
    this.count=0;
    this.warmSlot=null;
    this.uploaded=new Set();
    gl.deleteTexture(this.array??null);
    this.array=gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.array);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA8,1,1,1);
    this.allocated=false;
    this.configure();
  }

  configure() {
    const gl=this.gl;
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  }

  prepare(slot) {
    const gl=this.gl;
    gl.activeTexture(gl.TEXTURE4);
    if(!this.allocated) {
      const capacity=paintPixelBudget(this.res)/(this.res*this.res);
      if(this.res>MAX_PAINT_RES||this.res>gl.getParameter(gl.MAX_TEXTURE_SIZE)||capacity*8>gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)) throw Error('BRUSH_RESOLUTION');
      const texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA8,this.res,this.res,capacity*8);
      if(gl.getError()!==gl.NO_ERROR) {
        gl.deleteTexture(texture);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.array);
        throw Error('SPATIAL_GPU_STORAGE');
      }
      gl.deleteTexture(this.array);
      this.array=texture;
      this.configure();
      this.capacity=capacity;
      this.allocated=true;
    }
    if(this.map[slot]<0) {
      if(this.count>=this.capacity) throw Error('BRUSH_RESOLUTION');
      const used=new Set(this.map);
      let index=0;
      while(used.has(index)) index++;
      this.map[slot]=index;
      this.count++;
      return true;
    }
    return false;
  }

  warm(slot) {
    if(this.count) return false;
    this.prepare(slot);
    this.warmSlot=slot;
    return true;
  }

  upload(slot,key,channel,data) {
    const tileKey=(slot*8+channel)*(this.res/PAINT_TILE)**2+key;
    if(!data[3]&&!this.uploaded.has(tileKey)) return;
    const gl=this.gl;
    if(this.warmSlot!==null) {
      this.map[this.warmSlot]=-1;
      this.count=0;
      this.warmSlot=null;
    }
    this.prepare(slot);
    const size=PAINT_TILE,columns=this.res/size;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.array);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,(key%columns)*size,Math.floor(key/columns)*size,this.map[slot]*8+channel,size,size,1,gl.RGBA,gl.UNSIGNED_BYTE,data);
    if(data[3])this.uploaded.add(tileKey);else this.uploaded.delete(tileKey);
  }

  release(slot) {
    if(this.map[slot]<0||slot===this.warmSlot) return;
    // A recycled physical slice must not expose the previous set's texels.
    const gl=this.gl,columns=this.res/PAINT_TILE,span=columns**2;
    const lo=slot*8*span,hi=lo+8*span;
    const zero=new Uint8Array(PAINT_TILE**2*4);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.array);
    for(const id of this.uploaded)if(id>=lo&&id<hi){
      const relative=id-lo,c=Math.floor(relative/span),key=relative%span;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,(key%columns)*PAINT_TILE,Math.floor(key/columns)*PAINT_TILE,this.map[slot]*8+c,PAINT_TILE,PAINT_TILE,1,gl.RGBA,gl.UNSIGNED_BYTE,zero);
      this.uploaded.delete(id);
    }
    this.map[slot]=-1;
    this.count--;
  }

  dispose() {
    this.gl.deleteTexture(this.array);
  }
}
