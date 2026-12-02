// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Bounded stroke masks: UV texel runs, bottom-left origin, 8-bit coverage.
import {camera,normalizePositions,clamp,srgbToLinear} from '../render/math.mjs';
import {mirrorPointer} from './picker.mjs';
import {stencilAlpha} from './stencil.mjs';
import {validSamples} from './raster-colors.mjs';
export const MAX_STROKE_RUNS=60000, MAX_STROKES=256, MAX_PAINT_RES=4096, MAX_PAINT_PIXELS=16777216;
export const PAINT_RESOLUTIONS=Object.freeze([256,512,1024,2048,4096]);
// Eight RGBA8 GPU slices per spatial set: cap total at 512 MiB.
// Preserve the small-project budget and permit four independent 2K sets.
export const paintPixelBudget=res=>res===2048?MAX_PAINT_PIXELS:Math.max(2097152,res*res);
const fail=()=>{throw Error('INVALID_STROKE')};
export function validateStroke(s,res){if(!s||Object.getPrototypeOf(s)!==Object.prototype||Object.keys(s).length!==(Object.hasOwn(s,'samples')?4:3)||!Object.hasOwn(s,'tool')||!Object.hasOwn(s,'runs')||!Object.hasOwn(s,'values')||!['brush','eraser'].includes(s.tool)||!Array.isArray(s.runs)||!s.runs.length||s.runs.length%3||s.runs.length>MAX_STROKE_RUNS*3||!Array.isArray(s.values)||s.values.length!==8||s.values.every(v=>v===null))fail();let end=0;for(let i=0;i<s.runs.length;i+=3){const start=s.runs[i],n=s.runs[i+1],a=s.runs[i+2];if(!Number.isInteger(start)||!Number.isInteger(n)||!Number.isInteger(a)||start<end||n<1||start+n>res*res||a<1||a>255)fail();end=start+n;}for(const [c,v] of s.values.entries())if(v!==null&&(!Array.isArray(v)||v.length!==3||v.some(x=>!Number.isFinite(x)||x<0||x>1)||(![0,3,6].includes(c)&&(v[0]!==v[1]||v[1]!==v[2]))))fail();if(Object.hasOwn(s,'samples')&&!validSamples(s))fail();return s;}
export function encodeMask(mask,opacity=1){const runs=[];let i=0;while(i<mask.length){const a=Math.round(clamp(mask[i]*opacity,0,1)*255);if(!a){i++;continue;}const start=i++;while(i<mask.length&&Math.round(clamp(mask[i]*opacity,0,1)*255)===a)i++;runs.push(start,i-start,a);if(runs.length>MAX_STROKE_RUNS*3)throw Error('BRUSH_LIMIT');}return runs;}
export function brushValues(layer,channels){return channels.map(k=>layer.channels[k].enabled?layer.channels[k].value.map(v=>['baseColor','emissive'].includes(k)?srgbToLinear(v):v):null);}
// Resampling uses distance carried between pointer events, not event count.
export function stamps(points,spacing){const out=[];let prev=null,carry=0;for(const p of points){if(!p){prev=null;carry=0;continue;}if(!prev){out.push(p);prev=p;continue;}const dx=p.x-prev.x,dy=p.y-prev.y,len=Math.hypot(dx,dy);let t=spacing-carry;while(t<=len+1e-8){const f=Math.min(1,t/len);out.push({x:prev.x+dx*f,y:prev.y+dy*f,pressure:prev.pressure+(p.pressure-prev.pressure)*f});if(out.length>4096)throw Error('BRUSH_LIMIT');t+=spacing;}carry=(carry+len)%spacing;prev=p;}return out;}
function weightSquared(distanceSquared, radiusSquared, hardness) {
  if (distanceSquared >= radiusSquared) return 0;
  if (distanceSquared <= radiusSquared * hardness * hardness) return 1;
  const t = (1 - Math.sqrt(distanceSquared / radiusSquared)) / Math.max(1e-6, 1 - hardness);
  return t * t * (3 - 2 * t);
}

function raster(a, b, c, width, height, visit, budget) {
  const bx = b.x - a.x, by = b.y - a.y;
  const cx = c.x - a.x, cy = c.y - a.y;
  const area = bx * cy - by * cx;
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - .5));
  const x1 = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x) - .5));
  const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - .5));
  const y1 = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y) - .5));
  budget.n += Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
  if (budget.n > 40000000) throw Error('BRUSH_LIMIT');
  const du = cy / area, dv = -by / area, eu = -cx / area, ev = bx / area;
  for (let y = y0; y <= y1; y++) {
    const u0 = (x0 + .5 - a.x) * du + (y + .5 - a.y) * eu;
    const v0 = (x0 + .5 - a.x) * dv + (y + .5 - a.y) * ev;
    for (let x = x0; x <= x1; x++) {
      const u = u0 + (x - x0) * du, v = v0 + (x - x0) * dv;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) visit(x, y, u, v);
    }
  }
}

function transformPositions(positions, view, projection) {
  const modelToClip = new Float64Array(16);
  for (let column = 0; column < 16; column += 4) {
    for (let i = 0; i < 4; i++) {
      modelToClip[column + i] = projection[i] * view[column] + projection[i + 4] * view[column + 1]
        + projection[i + 8] * view[column + 2] + projection[i + 12] * view[column + 3];
    }
  }
  const vertices = new Array(positions.length / 3);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    vertices[i / 3] = Array.from({length: 4}, (_, k) =>
      modelToClip[k] * x + modelToClip[k + 4] * y + modelToClip[k + 8] * z + modelToClip[k + 12]);
  }
  return vertices;
}

// Clip before dividing by w. UV rasterization still interpolates against
// the original triangle so clipped faces retain their authored UVs.
const clipPlanes = [[0,1],[0,-1],[1,1],[1,-1],[2,1],[2,-1]];
function clipTriangle(points) {
  let polygon = points;
  for (const [axis, sign] of clipPlanes) {
    if (polygon.every(p => p[3] + p[axis] * sign >= 0)) continue;
    const output = [];
    let a = polygon.at(-1), ad = a[3] + a[axis] * sign;
    for (const b of polygon) {
      const bd = b[3] + b[axis] * sign;
      if ((ad >= 0) !== (bd >= 0)) {
        const t = ad / (ad - bd);
        output.push(a.map((v, k) => v + (b[k] - v) * t));
      }
      if (bd >= 0) output.push(b);
      a = b;
      ad = bd;
    }
    if (!output.length) return output;
    polygon = output;
  }
  return polygon;
}

const DEPTH_TIE = 1e-10;

export function projectSurface(mesh, slot, state, w, h, res, isolate = false,
  positions = normalizePositions(mesh.positions), aspect = w / h) {
  const {view, projection} = camera(state, aspect);
  const vertices = transformPositions(positions, view, projection);
  const screen = p => ({x: (p[0] / p[3] * .5 + .5) * w, y: (.5 - p[1] / p[3] * .5) * h, z: p[2] / p[3]});
  const depth = new Float64Array(w * h).fill(Infinity);
  const owners = new Int32Array(w * h).fill(-1), fragments = new Int32Array(w * h);
  const screenTriangles = [], front = new Set(), budget = {n: 0};

  for (let i = 0; i < mesh.triangleSlots.length; i++) {
    if (isolate && mesh.triangleSlots[i] !== slot) continue;
    const poly = clipTriangle(vertices.slice(i * 3, i * 3 + 3)).map(screen);
    for (let j = 1; j < poly.length - 1; j++) {
      const a = poly[0], b = poly[j], c = poly[j + 1];
      const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
      const area = bx * cy - by * cx;
      if (Math.abs(area) < 1e-9) continue;
      if (area < 0) front.add(i);
      const fragment = screenTriangles.length;
      const dz1 = b.z - a.z, dz2 = c.z - a.z;
      screenTriangles.push({a, du: cy / area, dv: -by / area, eu: -cx / area, ev: bx / area, dz1, dz2});
      raster(a, b, c, w, h, (x, y, u, v) => {
        const index = y * w + x, z = a.z + u * dz1 + v * dz2;
        // A coplanar fragment drawn later must not take ownership from the first.
        if (z + DEPTH_TIE < depth[index]) {
          depth[index] = z;
          owners[index] = i;
          fragments[index] = fragment;
        }
      }, budget);
    }
  }

  const px = new Float32Array(res * res).fill(NaN), py = new Float32Array(res * res);
  let overlap = null;
  const shared = [];
  for (const i of front) {
    if (mesh.triangleSlots[i] !== slot) continue;
    const [a, b, c] = vertices.slice(i * 3, i * 3 + 3);
    const dx1 = b[0] - a[0], dx2 = c[0] - a[0], dy1 = b[1] - a[1], dy2 = c[1] - a[1];
    const dz1 = b[2] - a[2], dz2 = c[2] - a[2], dw1 = b[3] - a[3], dw2 = c[3] - a[3];
    const uv = Array.from({length: 3}, (_, j) => ({x: mesh.uvs[i * 6 + j * 2] * res, y: mesh.uvs[i * 6 + j * 2 + 1] * res}));
    raster(...uv, res, res, (x, y, u, v) => {
      const qw = a[3] + u * dw1 + v * dw2;
      if (qw <= 0) return;
      const inverseW = 1 / qw;
      const qz = (a[2] + u * dz1 + v * dz2) * inverseW;
      if (qz < -1 || qz > 1) return;
      const qx = ((a[0] + u * dx1 + v * dx2) * inverseW * .5 + .5) * w;
      const qy = (.5 - (a[1] + u * dy1 + v * dy2) * inverseW * .5) * h;
      if (qx < 0 || qy < 0 || qx >= w || qy >= h) return;
      const j = Math.floor(qy) * w + Math.floor(qx), owner = owners[j];
      if (owner < 0) return;
      if (owner !== i) {
        const fragment = screenTriangles[fragments[j]];
        const x = qx - fragment.a.x, y = qy - fragment.a.y;
        const u = x * fragment.du + y * fragment.eu, v = x * fragment.dv + y * fragment.ev;
        if (u >= -1e-7 && v >= -1e-7 && u + v <= 1.0000001) {
          const z = fragment.a.z + u * fragment.dz1 + v * fragment.dz2;
          if (qz > z + DEPTH_TIE || (owner < i && Math.abs(qz - z) <= DEPTH_TIE)
              || mesh.triangleSlots[owner] !== slot || !front.has(owner)) return;
        }
      }
      const idx = y * res + x;
      if (Number.isNaN(px[idx])) {
        px[idx] = qx;
        py[idx] = qy;
      } else if (Math.abs(px[idx] - qx) > 1e-4 || Math.abs(py[idx] - qy) > 1e-4) {
        // The same texel may be visible at multiple mirrored/overlapping UVs.
        // A dab takes the maximum of their weights instead of stacking opacity.
        overlap ??= new Uint8Array(res * res);
        overlap[idx] = 1;
        if (shared.length >= res * res * 3) throw Error('BRUSH_LIMIT');
        shared.push(idx, qx, qy);
      }
    }, budget);
  }
  return {px,py,owners,front,w,h,slot,mesh,overlap,shared,vertices};
}
// Lookup the visible source triangle at a screen point, then solve for
// perspective-correct barycentric coordinates in its original clip triangle.
export function projectedUV(surface,x,y){
 const {w,h,owners,front,mesh,slot,vertices}=surface;
 if(x<0||y<0||x>=w||y>=h||!Number.isFinite(x)||!Number.isFinite(y))return null;
 const face=owners[Math.floor(y)*w+Math.floor(x)];
 if(face<0||!front.has(face)||mesh.triangleSlots[face]!==slot)return null;
 const [a,b,c]=vertices.slice(face*3,face*3+3),nx=2*x/w-1,ny=1-2*y/h;
 const ax=a[0]-nx*a[3],ay=a[1]-ny*a[3];
 const bx=b[0]-nx*b[3]-ax,by=b[1]-ny*b[3]-ay,cx=c[0]-nx*c[3]-ax,cy=c[1]-ny*c[3]-ay;
 const det=bx*cy-by*cx;if(Math.abs(det)<1e-12)return null;
 const u=(-ax*cy+ay*cx)/det,v=(-bx*ay+by*ax)/det;
 if(u<-.0001||v<-.0001||u+v>1.0001)return null;
 const k=face*6,uv=mesh.uvs;
 const result=[0,1].map(j=>uv[k+j]*(1-u-v)+uv[k+2+j]*u+uv[k+4+j]*v);
 return result.every(t=>t>=0&&t<1)?result:null;
}
// The same rasterizer feeds the live view and the persisted UV runs.
const BIN = 16;
const TILE = 64;
export const PAINT_TILE = TILE;

// Compact screen-bin index: exactly four bytes per visible texel reference.
// Two linear passes avoid millions of boxed numbers and oversized JS arrays.
export function buildProjectionBins(surface) {
  const {w,h,px,py,shared}=surface,columns=Math.ceil(w/BIN),count=columns*Math.ceil(h/BIN);
  const offsets=new Uint32Array(count+1);
  const bin=(x,y)=>Math.floor(y/BIN)*columns+Math.floor(x/BIN);
  for(let i=0;i<px.length;i++)if(Number.isFinite(px[i]))offsets[bin(px[i],py[i])+1]++;
  for(let i=0;i<shared.length;i+=3)offsets[bin(shared[i+1],shared[i+2])+1]++;
  for(let i=1;i<=count;i++)offsets[i]+=offsets[i-1];
  const refs=new Uint32Array(offsets[count]),cursor=offsets.slice(0,count);
  for(let i=0;i<px.length;i++)if(Number.isFinite(px[i]))refs[cursor[bin(px[i],py[i])]++]=i;
  for(let i=0;i<shared.length;i+=3)refs[cursor[bin(shared[i+1],shared[i+2])]++]=px.length+i;
  const bins=Array.from({length:count},(_,i)=>refs.subarray(offsets[i],offsets[i+1]));
  return {bins,columns,bytes:refs.byteLength};
}

export class StrokeCoverage {
  constructor({mesh,slot,state,width,height,res,settings,view,uvRect,symmetry=null,stencil=null,brushAlpha=null}, cache) {
    if (!PAINT_RESOLUTIONS.includes(res)) throw Error('BRUSH_RESOLUTION');
    Object.assign(this,{res,settings,view,uvRect,slot,mesh});
    this.alpha=stencilAlpha(stencil,width,height);
    this.tip=brushAlpha;
    this.tiles = new Map();
    this.dirty = new Set();
    this.count = 0;
    this.work = 0;
    this.spacing = Math.max(1, settings.size * settings.spacing);
    this.carry = 0;
    if (view === '3d') {
      this.symmetry=symmetry;
      this.pickOptions={mesh,slot,width,height,state};
      this.scale = Math.min(1,1024/Math.max(width,height));
      const w = Math.max(1,Math.round(width*this.scale));
      const h = Math.max(1,Math.round(height*this.scale));
      const key = JSON.stringify([slot,state,w,h,res]);
      let entry = cache?.get(mesh);
      if (entry?.key !== key) {
        const surface = projectSurface(mesh,slot,state,w,h,res,state.isolate);
        const {bins,columns}=buildProjectionBins(surface);
        entry = {key,surface,bins,columns};
        cache?.set(mesh,entry);
      }
      this.projection = entry;
    }
  }

  append(p) {
    if (!p) {
      this.previous = null;
      this.carry = 0;
      return;
    }
    const prev = this.previous;
    this.previous = p;
    if (!prev) {
      this.stamp(p);
      return;
    }
    const dx=p.x-prev.x, dy=p.y-prev.y, distance=Math.hypot(dx,dy);
    if (!distance) return;
    for (let start=this.spacing-this.carry;start<=distance+1e-8;start+=this.spacing) {
      const t = Math.min(1,start/distance);
      this.stamp({x:prev.x+dx*t,y:prev.y+dy*t,pressure:prev.pressure+(p.pressure-prev.pressure)*t});
    }
    this.carry=(this.carry+distance)%this.spacing;
  }

  cover(x,y,alpha) {
    if (alpha <= 0) return;
    const columns = this.res/TILE;
    const key = Math.floor(y/TILE)*columns+Math.floor(x/TILE);
    let tile = this.tiles.get(key);
    if (!tile) this.tiles.set(key,tile=new Float32Array(TILE*TILE));
    const i = (y%TILE)*TILE+x%TILE;
    const before = tile[i];
    tile[i] += (1-before)*alpha;
    if (this.quantize(before)!==this.quantize(tile[i])) this.dirty.add(key);
  }

  quantize(alpha) {
    return Math.round(clamp(alpha*this.settings.opacity,0,1)*255);
  }

  tipWeight(dx,dy,r){
    if(!this.tip?.pixels)return 1;const {width,height,pixels}=this.tip;const u=(dx/r+1)/2,v=(dy/r+1)/2;if(u<0||v<0||u>=1||v>=1)return 0;return pixels[Math.floor(v*height)*width+Math.floor(u*width)]/255;
  }
  stamp(p) {
    if (++this.count>4096) throw Error('BRUSH_LIMIT');
    const {size,hardness,flow}=this.settings;
    const radius=size*.5*Math.max(.05,p.pressure);
    const strength=flow*p.pressure;
    if (!strength || !this.settings.opacity) return;
    if (this.view==='3d') {
      const {surface,bins,columns}=this.projection;
      const {w,h,px,py,owners,front,overlap,shared}=surface;
      const centerHit=point=>{
        const x=Math.floor(point.x*this.scale),y=Math.floor(point.y*this.scale);
        if(x<0||y<0||x>=w||y>=h) return false;
        const owner=owners[y*w+x];
        return this.mesh.triangleSlots[owner]===this.slot&&front.has(owner);
      };
      if(!centerHit(p)) return;
      const reflected=this.symmetry?mirrorPointer(this.pickOptions,p,this.symmetry):null;
      const centers=reflected&&centerHit(reflected)?[p,reflected]:[p];
      const r=radius*this.scale,r2=r*r;
      const maxCoverage=overlap||centers.length>1?new Map():null;
      for(const center of centers) {
        const cx=center.x*this.scale,cy=center.y*this.scale;
        for(let by=Math.max(0,Math.floor((cy-r)/BIN));by<=Math.min(Math.ceil(h/BIN)-1,Math.floor((cy+r)/BIN));by++) {
          for(let bx=Math.max(0,Math.floor((cx-r)/BIN));bx<=Math.min(columns-1,Math.floor((cx+r)/BIN));bx++) {
            const bin=bins[by*columns+bx];
            this.work+=bin.length;
            if(this.work>70000000) throw Error('BRUSH_LIMIT');
            for(const i of bin) {
              const extra=i-px.length;
              const idx=extra<0?i:shared[extra];
              const x=extra<0?px[i]:shared[extra+1],y=extra<0?py[i]:shared[extra+2];
              const dx=x-cx,dy=y-cy;
              const alpha=this.alpha?.(x/this.scale,y/this.scale)??1;
              const value=weightSquared(dx*dx+dy*dy,r2,hardness)*strength*alpha*this.tipWeight(dx,dy,r);
              if(!value) continue;
              if(centers.length>1||overlap?.[idx]) maxCoverage.set(idx,Math.max(maxCoverage.get(idx)??0,value));
              else this.cover(idx%this.res,Math.floor(idx/this.res),value);
            }
          }
        }
      }
      if(maxCoverage) for(const [index,value] of maxCoverage) this.cover(index%this.res,Math.floor(index/this.res),value);
      return;
    }
    const {x,y,s}=this.uvRect;
    if(p.x<x||p.y<y||p.x>=x+s||p.y>=y+s) return;
    const cx=(p.x-x)*this.res/s,cy=(1-(p.y-y)/s)*this.res,r=radius*this.res/s;
    const x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(this.res,Math.ceil(cx+r));
    const y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(this.res,Math.ceil(cy+r));
    this.work+=(x1-x0)*(y1-y0);
    if(this.work>70000000) throw Error('BRUSH_LIMIT');
    for(let v=y0;v<y1;v++) for(let u=x0;u<x1;u++) {
      const dx=u+.5-cx,dy=v+.5-cy;
      const alpha=this.alpha?.(x+(u+.5)*s/this.res,y+(1-(v+.5)/this.res)*s)??1;
      this.cover(u,v,weightSquared(dx*dx+dy*dy,r*r,hardness)*strength*alpha*this.tipWeight(dx,-dy,r));
    }
  }

  runs() {
    const runs=[];
    const columns=this.res/TILE;
    const keys=[...this.tiles.keys()].sort((a,b)=>a-b);
    let lastEnd=-1;
    for (let first=0;first<keys.length;) {
      const row=Math.floor(keys[first]/columns);
      let last=first+1;
      while(last<keys.length && Math.floor(keys[last]/columns)===row) last++;
      for(let y=0;y<TILE;y++) for(let k=first;k<last;k++) {
        const key=keys[k], tile=this.tiles.get(key);
        for(let x=0;x<TILE;x++) {
          const a=this.quantize(tile[y*TILE+x]);
          if (!a) continue;
          const i=(row*TILE+y)*this.res+(key%columns)*TILE+x;
          if(i===lastEnd && runs.at(-1)===a) runs[runs.length-2]++;
          else runs.push(i,1,a);
          lastEnd=i+1;
          if(runs.length>MAX_STROKE_RUNS*3) throw Error('BRUSH_LIMIT');
        }
      }
      first=last;
    }
    return runs;
  }
}

export function strokeMask(options) {
  const {points,settings:{size,flow,hardness,spacing,opacity},width,height}=options;
  if(![size,flow,hardness,spacing,opacity,width,height].every(Number.isFinite)||size<1||size>256||flow<0||flow>1||hardness<0||hardness>1||spacing<.05||spacing>1||opacity<0||opacity>1||width<=0||height<=0||points.length>4096||points.some(p=>p&&(![p.x,p.y,p.pressure].every(Number.isFinite)||p.pressure<0||p.pressure>1))) throw Error('INVALID_STROKE');
  const coverage=new StrokeCoverage(options);
  for(const p of points) coverage.append(p);
  return coverage.runs();
}
