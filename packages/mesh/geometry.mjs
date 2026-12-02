// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Canonical triangle soup: metres for glTF, source units for OBJ; right-handed Y-up.
export const MAX_TRIANGLES=60000, MAX_SLOTS=128, MAX_SOURCE=16*1024*1024;
export const fail=code=>{throw Error(code)};
export const finite=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e9;
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const sub=(a,b)=>a.map((x,i)=>x-b[i]);
export const unit=a=>{const n=Math.hypot(...a);if(!Number.isFinite(n)||n<1e-20)fail('DEGENERATE_GEOMETRY');return a.map(x=>x/n)};
export const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export function builder(name,format,{maxTriangles=MAX_TRIANGLES,captureObjectNames=false}={}) {
  const mesh={name,format,positions:[],uvs:[],normals:[],slots:[],triangleSlots:[]};
  const slotMap=new Map(),objectMap=new Map(),objectNames=[],triangleObjects=[];
  let dropped=0,missingUvTriangles=0;
  function triangle(p,uv,n,key,label,objectName=name) {
    if(mesh.triangleSlots.length>=maxTriangles) fail('MESH_LIMIT');
    if(!p.flat().every(finite)||uv.some(v=>v&&!v.every(finite))) fail('INVALID_MESH');
    let normal;
    try { normal=unit(cross(sub(p[1],p[0]),sub(p[2],p[0]))); }
    catch { dropped++;return; }
    if(!slotMap.has(key)) {
      if(mesh.slots.length>=MAX_SLOTS) fail('MESH_LIMIT');
      slotMap.set(key,mesh.slots.length);
      mesh.slots.push(String(label).slice(0,120)||'Default');
    }
    const zero=x=>x===0?0:x;
    mesh.positions.push(...p.flat().map(zero));
    mesh.uvs.push(...uv.flatMap(pair=>(pair??[0,0]).map(zero)));
    mesh.normals.push(...(n?n.map(unit):[normal,normal,normal]).flat().map(zero));
    mesh.triangleSlots.push(slotMap.get(key));
    if(captureObjectNames) {
      const object=String(objectName).slice(0,255)||name;
      if(!objectMap.has(object)) {
        objectMap.set(object,objectNames.length);
        objectNames.push(object);
      }
      triangleObjects.push(objectMap.get(object));
      if(uv.some(pair=>pair===null)) missingUvTriangles++;
    }
  }
  return {
    triangle,
    finish() {
      if(!mesh.triangleSlots.length) fail('EMPTY_MESH');
      return captureObjectNames?{...mesh,dropped,objectNames,triangleObjects,missingUvTriangles}:{...mesh,dropped};
    },
  };
}
// Convex polygon clipping: positive intersection area means real UV overlap, not shared edges.
function intersects(a,b){let poly=a;const sign=Math.sign(orient(...b));for(let i=0;i<3;i++){const c=b[i],d=b[(i+1)%3],next=[];for(let j=0;j<poly.length;j++){const p=poly[j],q=poly[(j+1)%poly.length],u=orient(c,d,p)*sign,v=orient(c,d,q)*sign;if(u>=0)next.push(p);if((u<0)!==(v<0)){const t=u/(u-v);next.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);}}poly=next;if(poly.length<3)return false;}let area=0;for(let i=1;i<poly.length-1;i++)area+=orient(poly[0],poly[i],poly[i+1]);return Math.abs(area)>1e-10;}
export function diagnose(mesh){const result=mesh.slots.map(()=>({triangles:0,degenerate:0,outside:0,mirrored:0,overlapPairs:0,overlapComplete:true})),groups=mesh.slots.map(()=>[]);for(let i=0;i<mesh.triangleSlots.length;i++){const slot=mesh.triangleSlots[i],r=result[slot],a=Array.from({length:3},(_,j)=>mesh.uvs.slice(i*6+j*2,i*6+j*2+2)),area=orient(...a);r.triangles++;if(a.some(p=>p.some(x=>x<0||x>1)))r.outside++;if(Math.abs(area)<1e-12){r.degenerate++;continue;}if(area<0)r.mirrored++;const x=a.map(p=>p[0]),y=a.map(p=>p[1]);groups[slot].push({a,min:Math.min(...x),max:Math.max(...x),lo:Math.min(...y),hi:Math.max(...y)});}
 let budget=500000;for(let s=0;s<groups.length;s++){const g=groups[s].sort((a,b)=>a.min-b.min),r=result[s];outer:for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length&&g[j].min<g[i].max;j++){if(--budget<0){r.overlapComplete=false;break outer;}if(g[j].lo<g[i].hi&&g[j].hi>g[i].lo&&intersects(g[i].a,g[j].a))r.overlapPairs++;}}return result;}
export function validateMesh(m){if(!m||typeof m!=='object'||Object.keys(m).sort().join(',')!==(Object.hasOwn(m,'udimTiles')?'dropped,format,name,normals,positions,slots,triangleSlots,udimTiles,uvs':'dropped,format,name,normals,positions,slots,triangleSlots,uvs')||typeof m.name!=='string'||!m.name||m.name.length>255||/[\\/\x00-\x1f]/.test(m.name)||!['obj','gltf','glb','ply','fbx'].includes(m.format)||!Number.isSafeInteger(m.dropped)||m.dropped<0||!Array.isArray(m.triangleSlots)||!Array.isArray(m.slots)||m.slots.length<1||m.slots.length>MAX_SLOTS||m.slots.some(s=>typeof s!=='string'||!s.length||s.length>120))fail('INVALID_DOCUMENT');const n=m.triangleSlots.length;if(!n||n>MAX_TRIANGLES||m.triangleSlots.some(s=>!Number.isInteger(s)||s<0||s>=m.slots.length))fail('INVALID_DOCUMENT');for(const [k,l] of [['positions',n*9],['normals',n*9],['uvs',n*6]])if(!Array.isArray(m[k])||m[k].length!==l||!m[k].every(finite))fail('INVALID_DOCUMENT');if(new Set(m.triangleSlots).size!==m.slots.length)fail('INVALID_DOCUMENT');for(let i=0;i<m.normals.length;i+=3)if(Math.abs(Math.hypot(...m.normals.slice(i,i+3))-1)>1e-4)fail('INVALID_DOCUMENT');if(Object.hasOwn(m,'udimTiles')){if(!Array.isArray(m.udimTiles)||m.udimTiles.length!==m.slots.length||m.udimTiles.some((t,i)=>!t||Object.keys(t).sort().join(',')!=='material,tile'||typeof t.material!=='string'||!t.material.length||t.material.length>120||!Number.isInteger(t.tile)||t.tile<1001||t.tile>2000||m.slots[i]!==`${t.material.slice(0,110)} · ${t.tile}`)||new Set(m.udimTiles.map(t=>JSON.stringify([t.material,t.tile]))).size!==m.slots.length||m.uvs.some(v=>v<0||v>1))fail('INVALID_DOCUMENT');}return m;}
