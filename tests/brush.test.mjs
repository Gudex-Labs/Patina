// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {strokeMask,stamps,validateStroke,projectSurface} from '../packages/paint-engine/brush.mjs';import {compositeSpatial,paintSource,uvPixels} from '../packages/paint-engine/spatial.mjs';import {History,createDocument,encode,decode} from '../packages/document/document.mjs';import {makeLayer} from '../packages/document/layers.mjs';import {importMesh} from '../packages/mesh/import.mjs';import {createProjects} from '../desktop/main/projects.mjs';
const res=256,settings={size:48,flow:1,hardness:1,spacing:.25,opacity:1};const pt=(x,y,pressure=1)=>({x,y,pressure});const v=(color)=>[color,null,null,null,null,null,null,null];const stroke=(runs,color=[1,0,0],tool='brush')=>({tool,runs,values:v(color)});const at=(p,x,y)=>Array.from(p.slice((y*res+x)*4,(y*res+x)*4+4));const uv=(points,over={})=>strokeMask({slot:0,view:'uv',res,width:256,height:256,uvRect:{x:0,y:0,s:256},settings:{...settings,...over},points});const camera={yaw:0,pitch:0,distance:3,target:[0,0,0],ortho:true,isolate:false};const fixture=fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url));
test('stroke spacing is invariant to pointer event frequency',()=>{assert.deepEqual(stamps([pt(0,0),pt(48,0)],12),stamps([pt(0,0),pt(6,0),pt(24,0),pt(48,0)],12));});
test('UV brush actual texels, Y orientation, outside dab no changes',()=>{const l=makeLayer('paint','Paint','id');l.strokes=[stroke(uv([pt(64,32)]))];const p=compositeSpatial([l],0,res);assert.deepEqual(at(p,64,223),[255,0,0,255]);assert.deepEqual(at(p,64,32),[128,128,128,255]);assert.deepEqual(uv([pt(-30,-20)]),[]);const image=uvPixels([l],0,res);assert.deepEqual(at(image,64,32),[255,0,0,255]);});
test('flow accumulates, stroke opacity scales once, pressure shrinks brush',()=>{const l=makeLayer('paint','Paint','id');l.strokes=[stroke(uv([pt(100,100)],{flow:.5,opacity:.5}))];let p=paintSource(l,0,res);assert.equal(at(p,100,155)[3],64);l.strokes=[stroke(uv([pt(100,100,.5)]))];p=paintSource(l,0,res);assert.equal(at(p,100,155)[3],128);assert.equal(at(p,117,155)[3],0);});
test('eraser removes own coverage and disabled channel unchanged; new stroke color captured',()=>{const fill=makeLayer('fill','Under','f');fill.channels.baseColor.value=[0,0,1];const l=makeLayer('paint','Paint','p');l.strokes=[stroke(uv([pt(64,64)])),stroke(uv([pt(180,180)]),[0,1,0]),stroke(uv([pt(64,64)]),[1,0,0],'eraser')];const p=compositeSpatial([l,fill],0,res);assert.deepEqual(at(p,64,191),[0,0,255,255]);assert.deepEqual(at(p,180,75),[0,255,0,255]);assert.deepEqual(at(compositeSpatial([l,fill],1,res),180,75),[128,128,128,255]);});
// Two coplanar faces on adjacent geometry but separated UV islands; hidden duplicate behind.
const seam={positions:[-1,-1,0,0,-1,0,0,1,0,0,-1,0,1,-1,0,0,1,0,-1,-1,-.4,1,-1,-.4,0,1,-.4],uvs:[.05,.05,.35,.05,.35,.45,.65,.05,.95,.05,.65,.45,.05,.55,.95,.55,.5,.95],triangleSlots:[0,0,0]};
test('projected brush crosses UV seam and rejects occluded rear island',()=>{const runs=strokeMask({mesh:seam,slot:0,state:camera,width:256,height:256,res,points:[pt(128,140)],settings:{...settings,size:72},view:'3d'});assert.ok(runs.length);const layer=makeLayer('paint','Paint','p');layer.strokes=[stroke(runs)];const p=paintSource(layer,0,res);let left=0,right=0,hidden=0;for(let y=0;y<res;y++)for(let x=0;x<res;x++){if(p[(y*res+x)*4+3]){if(y>res*.5)hidden++;else if(x<res*.5)left++;else right++;}}assert.ok(left>0&&right>0,{left,right});assert.equal(hidden,0);});
test('3D miss does not change texture, different material not painted',()=>{const opts={mesh:seam,slot:0,state:camera,width:256,height:256,res,settings,view:'3d'};assert.deepEqual(strokeMask({...opts,points:[pt(0,0)]}),[]);assert.deepEqual(strokeMask({...opts,slot:1,points:[pt(128,140)]}),[]);});
test('stroke payload validation rejects overlapping/out-of-range runs and invalid values',()=>{for(const r of [[0,0,255],[65535,2,1],[0,2,1,1,1,2],[0,1,256]])assert.throws(()=>validateStroke(stroke(r),res),/INVALID_STROKE/);assert.throws(()=>validateStroke(stroke([0,1,1],[NaN,0,0]),res),/INVALID_STROKE/);});
test('v4 stroke is one command, save roundtrip and resolution change protection',async()=>{const h=new History(createDocument({name:'Brush',resolution:res,normalConvention:'opengl'}));h.importMesh((await importMesh(fixture)).mesh);h.layer({slot:0,op:'add',type:'paint',name:'Paint',parent:null,index:0});const before=h.doc;h.layer({slot:0,op:'stroke',id:before.layerStacks[0][0].id,stroke:stroke(uv([pt(80,80)]))});const after=h.doc;assert.equal(after.version,4);assert.deepEqual(decode(encode(after)),after);assert.throws(()=>h.edit({...after.metadata,resolution:512}),/BRUSH_RESOLUTION_LOCKED/);h.undo();assert.deepEqual(h.doc,before);h.redo();assert.deepEqual(h.doc,after);});
test('persist painted v4 project with real filesystem and undo/redo',async t=>{const d=await mkdtemp(join(tmpdir(),'patina-brush-'));t.after(()=>rm(d,{recursive:true,force:true}));const p=createProjects(d);await p.init();await p.new({name:'Brush',resolution:res,normalConvention:'opengl'});await p.importMesh(fixture);await p.layer({slot:0,op:'add',type:'paint',name:'Paint',parent:null,index:0});await p.layer({slot:0,op:'stroke',id:p.snapshot().document.layerStacks[0][0].id,stroke:stroke(uv([pt(128,128)]))});const doc=p.snapshot().document;assert.deepEqual((await p.recovery()).document,doc);await p.saveAs(join(d,'test.patina'),()=>true);await p.close();await p.open(join(d,'test.patina'));assert.deepEqual(p.snapshot().document,doc);});
test('nearby occluded surface is rejected rather than painted by depth tolerance',()=>{const near=structuredClone(seam);for(let i=20;i<near.positions.length;i+=3)near.positions[i]=-.0001;const runs=strokeMask({mesh:near,slot:0,state:camera,width:256,height:256,res,points:[pt(128,140)],settings:{...settings,size:72},view:'3d'});const l=makeLayer('paint','Paint','p');l.strokes=[stroke(runs)];const p=paintSource(l,0,res);for(let y=140;y<res;y++)for(let x=0;x<res;x++)assert.equal(p[(y*res+x)*4+3],0);});
test('trusted worker request creates actual multi-channel stroke and ignores no-hit',async()=>{const {makeStroke,brushRequest}=await import('../desktop/main/brush-job.mjs');const h=new History(createDocument({name:'Brush',resolution:res,normalConvention:'opengl'}));h.importMesh((await importMesh(fixture)).mesh);h.layer({slot:0,op:'add',type:'paint',name:'Paint',parent:null,index:0});let doc=h.doc,id=doc.layerStacks[0][0].id;h.layer({slot:0,op:'channel',id,channel:'roughness',field:'enabled',value:false});doc=h.doc;const request={id,slot:0,tool:'brush',view:'uv',width:256,height:256,points:[pt(128,128)],settings,camera,uvRect:{x:0,y:0,s:256}};const st=await makeStroke(doc,request);assert.ok(st.runs.length);assert.equal(st.values[1],null);assert.ok(st.values[2]);assert.equal(await makeStroke(doc,{...request,points:[pt(-100,-100)]}),null);assert.throws(()=>brushRequest(doc,{...request,width:Infinity}),/INVALID_STROKE/);assert.throws(()=>brushRequest(doc,{...request,points:[pt(1,1,2)]}),/INVALID_STROKE/);});

test('dirty tiles match reference across tile edges, with preview and erase',async()=>{
  const {SpatialTiles}=await import('../packages/paint-engine/tiles.mjs');
  const {StrokeCoverage,PAINT_TILE}=await import('../packages/paint-engine/brush.mjs');
  const paint=makeLayer('paint','Brush','p'),fill=makeLayer('fill','Ground','f');
  fill.channels.baseColor.value=[.1,.35,.8];
  paint.strokes=[stroke(uv([pt(60,189),pt(79,198)],{opacity:.7}))];
  const tiles=new SpatialTiles([[paint,fill]],res);
  tiles.refresh();
  const coverage=new StrokeCoverage({view:'uv',res,width:res,height:res,uvRect:{x:0,y:0,s:res},settings});
  coverage.append(pt(63,191));
  coverage.append(pt(74,196));
  const candidate=stroke(coverage.runs(),[1,0,0],'eraser');
  const preview={id:paint.id,slot:0,tool:candidate.tool,values:candidate.values,coverage};
  const expected=compositeSpatial([{...paint,strokes:[...paint.strokes,candidate]},fill],0,res);
  const dirty=tiles.refresh(preview).get(0);
  assert.ok(dirty.size>=2);
  const compare=(key,preview)=>{
    const data=tiles.composite(0,key,0,preview),columns=res/PAINT_TILE;
    const x=(key%columns)*PAINT_TILE,y=Math.floor(key/columns)*PAINT_TILE;
    for(let row=0;row<PAINT_TILE;row++) {
      const offset=((y+row)*res+x)*4;
      assert.deepEqual(data.slice(row*PAINT_TILE*4,(row+1)*PAINT_TILE*4),expected.slice(offset,offset+PAINT_TILE*4));
    }
  };
  for(const [key,mask] of dirty) {
    assert.equal(mask,1);
    compare(key,preview);
  }
  assert.equal(tiles.refresh(preview).size,0);
  tiles.append(paint.id,candidate);
  for(const key of tiles.refresh().get(0).keys()) compare(key);
});

test('live IPC commit validates target and retains prior project on invalid runs',async t=>{
  const d=await mkdtemp(join(tmpdir(),'patina-live-api-'));
  t.after(()=>rm(d,{recursive:true,force:true}));
  const projects=createProjects(d);
  await projects.init();
  await projects.new({name:'Live',resolution:res,normalConvention:'opengl'});
  await projects.importMesh(fixture);
  await projects.layer({slot:0,op:'add',type:'paint',name:'Paint',parent:null,index:0});
  const before=projects.snapshot().document;
  const input={revision:projects.snapshot().revision,documentId:before.id,id:before.layerStacks[0][0].id,slot:0,tool:'brush',runs:uv([pt(126,127)])};
  await assert.rejects(projects.brushLive({...input,documentId:'stale'}),/INVALID_STROKE/);
  await assert.rejects(projects.brushLive({...input,runs:[res*res,1,255]}),/INVALID_STROKE/);
  assert.deepEqual(projects.snapshot().document,before);
  const result=await projects.brushLive(input);
  assert.deepEqual(result.stroke.runs,input.runs);
  assert.equal(result.canUndo,true);
  await assert.rejects(projects.brushLive(input),/INVALID_STROKE/);
  assert.equal(projects.snapshot().document.version,4);
  assert.equal(result.recoveryPending,true);
  await projects.flushRecovery();
  assert.equal(projects.snapshot().recoveryPending,false);
  assert.equal((await projects.recovery()).document.layerStacks[0][0].strokes.length,1);
  await projects.undo();
  assert.deepEqual(projects.snapshot().document,before);
});
