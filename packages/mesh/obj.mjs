// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {builder,fail,finite,orient,MAX_TRIANGLES} from './geometry.mjs';
function index(s,n){if(!/^-?\d+$/.test(s||''))fail('INVALID_MESH');const x=Number(s),i=x<0?n+x:x-1;if(!x||!Number.isSafeInteger(i)||i<0||i>=n)fail('INVALID_MESH');return i;}
// Ear clipping on the dominant projection; preserves concave faces and winding.
export function triangulate(p){if(p.length===3)return [[0,1,2]];if(p.length>256)fail('MESH_LIMIT');let normal=[0,0,0];for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];normal[0]+=(a[1]-b[1])*(a[2]+b[2]);normal[1]+=(a[2]-b[2])*(a[0]+b[0]);normal[2]+=(a[0]-b[0])*(a[1]+b[1]);}const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))),q=p.map(v=>v.filter((_,i)=>i!==axis));let area=0;for(let i=0;i<q.length;i++)area+=q[i][0]*q[(i+1)%q.length][1]-q[i][1]*q[(i+1)%q.length][0];const sign=Math.sign(area),left=q.map((_,i)=>i),out=[];if(!sign)fail('INVALID_FACE');while(left.length>3){let found=false;for(let j=0;j<left.length;j++){const a=left[(j+left.length-1)%left.length],b=left[j],c=left[(j+1)%left.length];if(orient(q[a],q[b],q[c])*sign<=1e-14)continue;if(left.some(k=>k!==a&&k!==b&&k!==c&&orient(q[a],q[b],q[k])*sign>=0&&orient(q[b],q[c],q[k])*sign>=0&&orient(q[c],q[a],q[k])*sign>=0))continue;out.push([a,b,c]);left.splice(j,1);found=true;break;}if(!found)fail('INVALID_FACE');}out.push(left);return out;}
export function parseOBJ(text,name,options={}) {
  const {maxTriangles=MAX_TRIANGLES,allowMissingUV=false,captureObjectNames=false}=options;
  const b=builder(name,'obj',options),p=[],uv=[],n=[];
  const stem=name.replace(/\.[^.]+$/,'');
  let material='Default',object='',group='',faces=0;
  for(const raw of text.split(/\r?\n/)) {
    const line=raw.split('#',1)[0].trim();
    if(!line) continue;
    const [k,...a]=line.split(/\s+/);
    if(['v','vt','vn'].includes(k)) {
      const count=k==='vt'?2:3;
      if(a.length<count||a.length>4) fail('INVALID_MESH');
      const values=a.map(Number);
      if(!values.every(finite)) fail('INVALID_MESH');
      if(k==='v'&&a.length===4&&values[3]!==1) fail('UNSUPPORTED_MESH');
      (k==='v'?p:k==='vt'?uv:n).push(values.slice(0,count));
      if(p.length+uv.length+n.length>maxTriangles*12) fail('MESH_LIMIT');
    } else if(k==='usemtl') {
      material=a.join(' ').slice(0,120)||'Default';
    } else if(k==='o'&&captureObjectNames) {
      object=a.join(' ');
      group='';
    } else if(k==='g'&&captureObjectNames) {
      group=a.join(' ');
    } else if(k==='f') {
      if(a.length<3||a.length>256) fail('INVALID_FACE');
      const refs=a.map(s=>{
        const r=s.split('/');
        if(r.length>3) fail('INVALID_MESH');
        if(!r[1]&&!allowMissingUV) fail('MISSING_UV');
        return [index(r[0],p.length),r[1]?index(r[1],uv.length):null,r[2]?index(r[2],n.length):null];
      });
      for(const tri of triangulate(refs.map(r=>p[r[0]]))) {
        if(++faces>maxTriangles) fail('MESH_LIMIT');
        const r=tri.map(i=>refs[i]);
        b.triangle(r.map(x=>p[x[0]]),r.map(x=>x[1]===null?null:uv[x[1]]),
          r.every(x=>x[2]!==null)?r.map(x=>n[x[2]]):null,material,material,object||group||stem);
      }
    } else if(['l','curv','surf','p'].includes(k)) {
      fail('UNSUPPORTED_MESH');
    }
  }
  return b.finish();
}
