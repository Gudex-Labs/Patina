// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const mul=(a,s)=>a.map(v=>v*s);
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const unit=a=>mul(a,1/(Math.hypot(...a)||1));
export function bounds(positions){const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let i=0;i<positions.length;i++) {let j=i%3;lo[j]=Math.min(lo[j],positions[i]);hi[j]=Math.max(hi[j],positions[i]);}const center=mul(add(lo,hi),.5);let radius=0;for(let i=0;i<positions.length;i+=3)radius=Math.max(radius,Math.hypot(...sub(positions.slice(i,i+3),center)));return {center,radius:Math.max(radius,1e-12)};}
export function normalizePositions(positions){const {center,radius}=bounds(positions);return Float32Array.from(positions,(v,i)=>(v-center[i%3])/radius);}
export function camera(state,aspect){const {yaw,pitch,distance,target,ortho}=state;const eye=add(target,mul([Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)],distance));const z=unit(sub(eye,target)),x=unit(cross([0,1,0],z)),y=cross(z,x);const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];const near=.005,far=2000,f=1/Math.tan(Math.PI/8),s=distance/f;const projection=ortho?[1/(s*aspect),0,0,0,0,1/s,0,0,0,0,-2/(far-near),0,0,0,-(far+near)/(far-near),1]:[f/aspect,0,0,0,0,f,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0];return {eye,x,y,view,projection};}
export function frameDistance(aspect){return 1.15/Math.sin(Math.atan(Math.tan(Math.PI/8)*Math.min(1,aspect)));}
export function srgbToLinear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
export function linearToSrgb(v){return v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;}
