// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Data-only generator descriptions. No evaluation of user code.
export const sources=['noise','pitting','scratches','grain','cells','cracks','weave','streaks','edgeWear','dirt','position','upward','thickness'];
export const bakedSource={edgeWear:'curvature',dirt:'ao',position:'position',upward:'worldNormal',thickness:'thickness'};
const plain=v=>v&&Object.getPrototypeOf(v)===Object.prototype;
const clamp=v=>Math.max(0,Math.min(1,v));
export function generator(source='noise',patch={}){return validateGenerator({source,seed:17,scale:12,balance:.5,contrast:2,intensity:1,black:0,white:1,blur:0,invert:false,...patch});}
export function validateGenerator(g){
 const ranges={seed:[0,2147483647],scale:[1,128],balance:[0,1],contrast:[.1,12],intensity:[0,1],black:[0,1],white:[0,1],blur:[0,8]};
 if(!plain(g)||Object.keys(g).length!==10||!sources.includes(g.source)||typeof g.invert!=='boolean'||!Object.entries(ranges).every(([k,[a,b]])=>Number.isFinite(g[k])&&g[k]>=a&&g[k]<=b)||!Number.isInteger(g.seed)||!Number.isInteger(g.blur)||g.black>=g.white)throw Error('INVALID_GENERATOR');
 return g;
}
function hash(x,y,s){let n=Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca6b)^Math.imul(s+1,0x27d4eb2d);n=Math.imul(n^(n>>>16),0x7feb352d);return ((n^(n>>>15))>>>0)/4294967296;}
const smooth=t=>t*t*(3-2*t),mix=(a,b,t)=>a+(b-a)*t;
function noise(x,y,s){const a=Math.floor(x),b=Math.floor(y),u=smooth(x-a),v=smooth(y-b);return mix(mix(hash(a,b,s),hash(a+1,b,s),u),mix(hash(a,b+1,s),hash(a+1,b+1,s),u),v);}
function cell(x,y,s){const a=Math.floor(x),b=Math.floor(y);let first=9,second=9;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const cx=a+i,cy=b+j,d=(x-cx-hash(cx,cy,s))**2+(y-cy-hash(cx,cy,s+13))**2;if(d<first){second=first;first=d;}else if(d<second)second=d;}return [Math.sqrt(first),Math.sqrt(second)-Math.sqrt(first)];}
export function rawPattern(g,u,v,bake=0){const x=u*g.scale,y=v*g.scale,s=g.seed,n=noise(x,y,s),f=.60*n+.28*noise(x*2.03,y*2.03,s+1)+.12*noise(x*4.11,y*4.11,s+2);switch(g.source){
 case 'pitting':return clamp(1-cell(x,y,s)[0]*1.9)*(.5+.5*f);
 case 'scratches':return clamp((noise(x*.32,y*13,s)-.65)*5)*noise(x*2,y*.4,s+1);
 case 'grain':return .55*noise(x*.2,y*12,s)+.45*(.5+.5*Math.sin(y*5+3*noise(x*.5,y*.2,s)));
 case 'cells':return clamp(cell(x,y,s)[0]);
 case 'cracks':return 1-clamp(cell(x,y,s)[1]*8);
 case 'weave':return .5+.25*Math.cos(x*Math.PI*2)+.25*Math.cos(y*Math.PI*2);
 case 'streaks':return .7*noise(x*3,y*.22,s)+.3*f;
 case 'edgeWear':case 'dirt':case 'position':case 'upward':case 'thickness':return clamp(bake*(.55+.65*f));
 default:return f;
 }}
export function maskValue(g,u,v,bake=0){let v0=clamp((rawPattern(g,u,v,bake)-(1-g.balance))*g.contrast+.5);v0=clamp((v0-g.black)/(g.white-g.black));if(g.invert)v0=1-v0;return clamp(v0*g.intensity);}
export function rasterGenerator(g,res,baked=null){validateGenerator(g);if(!Number.isInteger(res)||res<8||res>4096)throw Error('BRUSH_RESOLUTION');if(bakedSource[g.source]&&!baked)throw Error('GENERATOR_BAKE_REQUIRED');const out=new Uint8Array(res*res);for(let y=0;y<res;y++)for(let x=0;x<res;x++){let b=0;if(baked){const i=(Math.min(baked.res-1,Math.floor((y+.5)*baked.res/res))*baked.res+Math.min(baked.res-1,Math.floor((x+.5)*baked.res/res)))*4;const p=baked.data; if(p[i+3])b=g.source==='edgeWear'?clamp((p[i]/255-.5)*2):g.source==='dirt'?1-p[i]/255:['position','upward'].includes(g.source)?p[i+1]/255:p[i]/255;}out[y*res+x]=Math.round(maskValue(g,(x+.5)/res,(y+.5)/res,b)*255);}
 if(g.blur){let a=out;for(let axis=0;axis<2;axis++){const b=new Uint8Array(out.length),r=g.blur;for(let line=0;line<res;line++){
 const get=p=>a[axis?Math.max(0,Math.min(res-1,p))*res+line:line*res+Math.max(0,Math.min(res-1,p))];
 let sum=0;for(let d=-r;d<=r;d++)sum+=get(d);
 for(let p=0;p<res;p++){b[axis?p*res+line:line*res+p]=Math.round(sum/(2*r+1));sum+=get(p+r+1)-get(p-r);}
 }a=b;}return a;}return out;}
