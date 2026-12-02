// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {SpatialTiles} from '../packages/paint-engine/tiles.mjs';
import {SpatialGPU} from '../packages/paint-engine/spatial.mjs';
import {paintPixelBudget} from '../packages/paint-engine/brush.mjs';
import {makeLayer,validateStacks} from '../packages/document/layers.mjs';
import {History,createDocument,decode,encode} from '../packages/document/document.mjs';
import {builder,MAX_TRIANGLES,validateMesh} from '../packages/mesh/geometry.mjs';
import {importInWorker} from '../desktop/main/mesh-job.mjs';
const stamp={tool:'brush',runs:[0,1,255],values:[[1,0,0],null,null,null,null,null,null,null]};
const paint=()=>({...makeLayer('paint','Paint',randomUUID()),strokes:[stamp]});
test('deadline queue preserves unprocessed channels and prioritizes active texture set',()=>{
 const tiles=new SpatialTiles([[],[]],2048);tiles.mark(0,0,255);tiles.mark(1,1,255);
 let time=0,seen=[];const run=()=>tiles.drain(null,{prioritySlot:1,budgetMs:7,maxChannels:96,clock:()=>time},(s,k,c)=>{seen.push([s,k,c]);time+=4;});
 assert.equal(run(),2);assert.deepEqual(seen,[[1,1,0],[1,1,1]]);assert.equal(tiles.pending.get(1).get(1),252);
 while(tiles.pending.size)run();assert.equal(seen.length,16);assert.equal(new Set(seen.map(x=>x.join(':'))).size,16);assert.deepEqual(seen.at(-1),[0,0,7]);
});
test('active stroke channels are preferred and a failed upload remains dirty',()=>{
 const tiles=new SpatialTiles([[],[]],1024);tiles.mark(0,0,255);const preview={slot:1,values:stamp.values,coverage:{dirty:new Set([4]),tiles:new Map([[4,[]]])}};
 assert.throws(()=>tiles.drain(preview,{maxChannels:1},()=>{throw Error('upload');}),/upload/);assert.equal(tiles.pending.get(1).get(4),1);assert.equal(preview.coverage.dirty.size,0);
 const seen=[];tiles.drain(preview,{maxChannels:1},(...x)=>seen.push(x));assert.deepEqual(seen,[[1,4,0]]);assert.equal(tiles.pending.has(1),false);assert.equal(tiles.pending.get(0).get(0),255);
});
test('four independent 2K stacks persist and composite, while a fifth and second 4K are rejected',()=>{
 const b=builder('four.obj','obj');for(let i=0;i<4;i++)b.triangle([[i,0,0],[i+1,0,0],[i,1,0]],[[0,0],[1,0],[0,1]],null,i,`Slot ${i}`);const mesh=b.finish();
 const h=new History(createDocument({name:'Four',resolution:2048,normalConvention:'opengl'}));h.importMesh(mesh);
 for(let slot=0;slot<4;slot++){h.layer({slot,op:'add',type:'paint',name:'Paint',parent:null,index:0});h.layer({slot,op:'stroke',id:h.doc.layerStacks[slot][0].id,stroke:{...stamp,values:[[slot/3,0,1-slot/3],...stamp.values.slice(1)]}});}
 const d=decode(encode(h.doc)),tiles=new SpatialTiles(d.layerStacks,2048);for(let slot=0;slot<4;slot++)assert.deepEqual([...tiles.composite(slot,0,0).slice(0,4)],[Math.round(slot/3*255),0,Math.round((1-slot/3)*255),255]);
 assert.equal(paintPixelBudget(2048)*32,512*1024**2);assert.throws(()=>validateStacks(Array.from({length:5},()=>[paint()]),5,2048),/BRUSH_RESOLUTION/);assert.throws(()=>validateStacks([[paint()],[paint()]],2,4096),/BRUSH_RESOLUTION/);
});
function mockGL(){const writes=[];const gl={TEXTURE4:4,TEXTURE_2D_ARRAY:1,RGBA8:2,RGBA:3,UNSIGNED_BYTE:4,MAX_ARRAY_TEXTURE_LAYERS:5,MAX_TEXTURE_SIZE:6,NO_ERROR:0,LINEAR:7,CLAMP_TO_EDGE:8,createTexture:()=>({}),deleteTexture(){},activeTexture(){},bindTexture(){},texStorage3D(){},texParameteri(){},getParameter:p=>p===6?4096:2048,getError:()=>0,texSubImage3D(...a){writes.push({x:a[2],y:a[3],z:a[4],alpha:a.at(-1)[3]});}};return {gl,writes};}
test('released GPU slot clears all occupied tile slices before reuse',()=>{const {gl,writes}=mockGL(),g=new SpatialGPU(gl);g.reset(2048);const tile=new Uint8Array(64**2*4);tile[3]=255;g.upload(1,3,0,tile);g.upload(1,4,7,tile);g.upload(2,0,0,tile);const old=g.map[1];g.release(1);assert.deepEqual(writes.slice(-2),[{x:192,y:0,z:old*8,alpha:0},{x:256,y:0,z:old*8+7,alpha:0}]);assert.equal(g.uploaded.size,1);g.upload(3,0,0,tile);assert.equal(g.map[3],old);assert.equal(g.count,2);});
test('native worker imports a 32768-triangle OBJ and its document roundtrips',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'patina-large-'));t.after(()=>rm(dir,{recursive:true,force:true}));const path=join(dir,'grid.obj'),n=128,rows=[];
 for(let y=0;y<=n;y++)for(let x=0;x<=n;x++)rows.push(`v ${x} ${y} 0`,`vt ${x/n} ${y/n}`);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const a=y*(n+1)+x+1,b=a+1,c=a+n+1,d=c+1;rows.push(`f ${a}/${a} ${b}/${b} ${d}/${d} ${c}/${c}`);}
 await writeFile(path,rows.join('\n'));const start=performance.now(),{mesh,diagnostics}=await importInWorker(path);t.diagnostic(`worker import ${Math.round(performance.now()-start)} ms`);assert.equal(mesh.triangleSlots.length,32768);assert.equal(diagnostics[0].triangles,32768);assert.equal(diagnostics[0].overlapPairs,0);
 const h=new History(createDocument({name:'Large mesh',resolution:1024,normalConvention:'opengl'}));h.importMesh(mesh);assert.equal(decode(encode(h.doc)).mesh.triangleSlots.length,32768);assert.equal(MAX_TRIANGLES,60000);assert.throws(()=>validateMesh({...mesh,triangleSlots:new Array(MAX_TRIANGLES+1).fill(0)}),/INVALID_DOCUMENT/);
});
import {buildProjectionBins} from '../packages/paint-engine/brush.mjs';
test('packed screen bins preserve overlap reference ordering with exactly four bytes per reference',()=>{
 const surface={w:32,h:32,px:Float32Array.of(1,17,NaN,1),py:Float32Array.of(2,2,0,20),shared:[0,2,3,1,20,20]};
 const {bins,columns,bytes}=buildProjectionBins(surface);assert.equal(columns,2);assert.deepEqual(bins.map(b=>Array.from(b)),[[0,4],[1],[3],[7]]);assert.equal(bytes,20);assert.ok(bins.every(b=>b instanceof Uint32Array));
});
import {createProjects} from '../desktop/main/projects.mjs';
test('geometry identity and diagnostics survive layer undo/redo and refresh when mesh is removed',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'patina-diagnostics-'));t.after(()=>rm(dir,{recursive:true,force:true}));const path=join(dir,'triangle.obj');await writeFile(path,'v 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n');
 const p=createProjects(dir);await p.init();await p.new({name:'QA',resolution:1024,normalConvention:'opengl'});const a=await p.importMesh(path);await p.layer({slot:0,op:'add',type:'paint',name:'Paint',parent:null,index:0});const b=await p.undo();assert.equal(a.meshKey,b.meshKey);assert.deepEqual(a.diagnostics,b.diagnostics);const c=await p.undo();assert.equal(c.meshKey,null);assert.equal(c.diagnostics,null);const d=await p.redo();assert.equal(a.meshKey,d.meshKey);assert.deepEqual(a.diagnostics,d.diagnostics);
});
test('GPU allocation failure leaves prior texture and slot map intact and allows retry',()=>{
 const {gl}=mockGL();let error=0,last=null;gl.bindTexture=(_target,texture)=>{last=texture;};gl.getError=()=>error;const g=new SpatialGPU(gl);g.reset(4096);const original=g.array;const tile=new Uint8Array(64**2*4);tile[3]=255;error=1285;assert.throws(()=>g.upload(0,0,0,tile),/SPATIAL_GPU_STORAGE/);assert.equal(g.array,original);assert.equal(last,original);assert.equal(g.map[0],-1);assert.equal(g.uploaded.size,0);error=0;g.upload(0,0,0,tile);assert.equal(g.map[0],0);assert.equal(g.uploaded.size,1);
});
