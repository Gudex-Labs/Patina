// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createDocument,History,decode,encode,validate} from '../packages/document/document.mjs';
import {makeLayer} from '../packages/document/layers.mjs';
import {makeMask,maskValues} from '../packages/document/masks.mjs';
import {compositeCPU} from '../packages/paint-engine/compositor.mjs';
import {SpatialTiles} from '../packages/paint-engine/tiles.mjs';
import {polygonFill} from '../packages/paint-engine/polygon-fill.mjs';
import {importMesh} from '../packages/mesh/import.mjs';

const res=256;
const fixture=fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url));

test('black and white mask constants apply to fill, paint, and pass-through group coverage',()=>{
  const fill=makeLayer('fill','Top','top');
  fill.channels.baseColor.value=[1,0,0];
  const below=makeLayer('fill','Base','base');
  below.channels.baseColor.value=[0,0,1];
  const group=makeLayer('group','Group','group');
  group.children.push(fill);
  const color=()=>[...compositeCPU([[group,below]]).slice(0,4)];
  group.mask=makeMask(0);
  assert.deepEqual(color(),[0,0,255,255]);
  group.mask.inverted=true;
  assert.deepEqual(color(),[255,0,0,255]);
  fill.mask=makeMask(0);
  assert.deepEqual(color(),[0,0,255,255]);
  fill.mask.enabled=false;
  assert.deepEqual(color(),[255,0,0,255]);
});

test('mask dirty tiles apply linear grayscale, eraser, and inversion',()=>{
  const fill=makeLayer('fill','Top','top');
  fill.channels.baseColor.value=[1,0,0];
  const below=makeLayer('fill','Base','base');
  below.channels.baseColor.value=[0,0,1];
  const group=makeLayer('group','Group','group');
  group.children.push(fill);
  group.mask=makeMask(0);
  const stroke={tool:'brush',runs:[0,1,255],values:maskValues(.5)};
  group.mask.strokes.push(stroke);
  let tiles=new SpatialTiles([[group,below]],res);
  assert.equal(tiles.refresh().get(0).get(0),255);
  let paint=tiles.composite(0,0,0);
  assert.deepEqual([...paint.slice(0,8)],[128,0,127,255,0,0,255,255]);
  assert.deepEqual([...tiles.soloTile(group.id,0).slice(0,4)],[128,128,128,255]);
  tiles.append(group.id,{...stroke,tool:'eraser'},false,'mask');
  assert.deepEqual([...tiles.composite(0,0,0).slice(0,4)],[0,0,255,255]);
  group.mask.inverted=true;
  tiles=new SpatialTiles([[group,below]],res);
  assert.deepEqual([...tiles.composite(0,0,0).slice(0,8)],[127,0,128,255,255,0,0,255]);
});

test('v5 persists masks, preserves source when copying, and rolls back as one action',async()=>{
  const h=new History(createDocument({name:'Masks',resolution:res,normalConvention:'opengl'}));
  h.importMesh((await importMesh(fixture)).mesh);
  h.layer({op:'add',type:'fill',name:'Color',slot:0,parent:null,index:0});
  const before=h.doc,id=before.layerStacks[0][0].id;
  h.layer({op:'mask-add',slot:0,id,base:0});
  const blank=h.doc;
  const stroke={tool:'brush',runs:[64,12,200],values:maskValues(.6)};
  h.layer({op:'mask-stroke',slot:0,id,stroke});
  const painted=h.doc;
  assert.equal(painted.version,5);
  assert.deepEqual(decode(encode(painted)),painted);
  assert.throws(()=>validate({...painted,version:4}),/INVALID_DOCUMENT/);
  assert.throws(()=>h.layer({op:'mask-stroke',slot:0,id,stroke:{...stroke,values:[[0,1,0],...Array(7).fill(null)]}}),/INVALID_MASK/);
  h.undo();
  assert.deepEqual(h.doc,blank);
  h.redo();
  assert.deepEqual(h.doc,painted);
  h.layer({op:'duplicate',slot:0,id});
  const [copy,original]=h.doc.layerStacks[0];
  assert.deepEqual(copy.mask,original.mask);
  h.layer({op:'mask-invert',slot:0,id:copy.id,value:true});
  assert.equal(h.doc.layerStacks[0][1].mask.inverted,false);
  h.layer({op:'mask-paste',slot:0,id:copy.id,mask:original.mask});
  assert.deepEqual(h.doc.layerStacks[0][0].mask,original.mask);
});

test('polygon fill separates triangle, UV island, connected and material selection',async()=>{
  const {mesh}=await importMesh(fixture);
  const options={mesh,slot:0,view:'uv',x:.14*res,y:.43*res,width:res,height:res,res,uvRect:{x:0,y:0,s:res}};
  const texels=runs=>runs.filter((_,i)=>i%3===1).reduce((a,b)=>a+b,0);
  const triangle=texels(polygonFill({...options,mode:'triangle'}));
  const island=texels(polygonFill({...options,mode:'island'}));
  const connected=texels(polygonFill({...options,mode:'mesh'}));
  const material=texels(polygonFill({...options,mode:'material'}));
  assert.ok(triangle>0&&triangle<island&&island<connected);
  assert.equal(connected,material);
  assert.deepEqual(polygonFill({...options,x:-1,mode:'triangle'}),[]);
});

test('surface picker and symmetry reflect about the model pivot and reject occlusion',async()=>{
  const {mirrorPointer,pickUV}=await import('../packages/paint-engine/picker.mjs');
  const {StrokeCoverage}=await import('../packages/paint-engine/brush.mjs');
  const plane={positions:[-1,-1,0,1,-1,0,-1,1,0,1,-1,0,1,1,0,-1,1,0],
    uvs:[0,0,1,0,0,1,1,0,1,1,0,1],triangleSlots:[0,0]};
  const options={mesh:plane,slot:0,view:'3d',width:256,height:256,res,
    state:{yaw:0,pitch:0,distance:3,target:[0,0,0],ortho:true,isolate:false},
    settings:{size:60,hardness:1,opacity:.5,flow:1,spacing:.2}};
  assert.ok(pickUV({...options,x:96,y:120})[0]<.5);
  const symmetry={axis:'x',pivot:0};
  const sibling=mirrorPointer(options,{x:96,y:120},symmetry);
  assert.ok(Math.abs(sibling.x-160)<1e-6);
  assert.ok(Math.abs(sibling.y-120)<1e-6);
  assert.equal(mirrorPointer(options,{x:128,y:120},symmetry),null);
  const stroke=new StrokeCoverage({...options,symmetry});
  stroke.append({x:115,y:120,pressure:1});
  const runs=stroke.runs();
  assert.ok(runs.length>0);
  assert.equal(Math.max(...runs.filter((_,i)=>i%3===2)),128);
  const occluder={positions:[...plane.positions,-1,-1,.1,1,-1,.1,-1,1,.1],
    uvs:[...plane.uvs,0,0,1,0,0,1],triangleSlots:[0,0,1]};
  assert.equal(pickUV({...options,mesh:occluder,x:96,y:128}),null);
});

test('a rotated and offset stencil clips accumulated brush coverage',async()=>{
  const {strokeMask}=await import('../packages/paint-engine/brush.mjs');
  const {stencilAlpha}=await import('../packages/paint-engine/stencil.mjs');
  const stencil={width:2,height:1,pixels:Uint8Array.of(255,0),scale:1,rotation:0,offsetX:0,offsetY:0};
  assert.equal(stencilAlpha(stencil,256,256)(116,128),1);
  assert.equal(stencilAlpha(stencil,256,256)(145,128),0);
  assert.equal(stencilAlpha({...stencil,rotation:90,offsetX:.125},256,256)(160,110),1);
  const runs=strokeMask({points:[{x:128,y:128,pressure:1}],view:'uv',width:res,height:res,res,uvRect:{x:0,y:0,s:res},
    stencil,settings:{size:50,flow:1,opacity:1,hardness:1,spacing:.1}});
  assert.ok(runs.length>0);
  for(let i=0;i<runs.length;i+=3) assert.ok((runs[i]%res)+runs[i+1]<=128);
});

test('sampled brush strokes replay variable colors exactly in dirty tiles and v5',async()=>{
  const {captureSamples}=await import('../packages/paint-engine/raster-colors.mjs');
  const {validateStroke}=await import('../packages/paint-engine/brush.mjs');
  const {compositeSpatial}=await import('../packages/paint-engine/spatial.mjs');
  const captured=captureSamples([63,3,255,2*res,1,128],res,(x,y)=>
    x===64?null:y===0?(x===63?[255,0,0]:[0,255,0]):[0,0,255]);
  assert.deepEqual(captured.runs,[63,1,255,65,1,255,512,1,128]);
  const sample={...captured,tool:'brush',values:[[0,0,0],...Array(7).fill(null)]};
  assert.equal(validateStroke(sample,res),sample);
  assert.throws(()=>validateStroke({...sample,samples:captured.samples+'A'},res),/INVALID_STROKE/);
  const paint=makeLayer('paint','Sampled','samples');
  paint.strokes=[sample];
  const tiles=new SpatialTiles([[paint]],res);
  assert.deepEqual([...tiles.composite(0,0,0).slice(63*4,64*4)],[255,0,0,255]);
  assert.deepEqual([...tiles.composite(0,1,0).slice(4,8)],[0,255,0,255]);
  assert.deepEqual([...compositeSpatial([paint],0,res).slice(65*4,66*4)],[0,255,0,255]);
  const h=new History(createDocument({name:'Samples',resolution:res,normalConvention:'opengl'}));
  h.importMesh((await importMesh(fixture)).mesh);
  h.layer({op:'add',type:'paint',name:'Sampled',slot:0,parent:null,index:0});
  h.layer({op:'stroke',slot:0,id:h.doc.layerStacks[0][0].id,stroke:sample});
  const doc=h.doc;
  assert.equal(doc.version,5);
  assert.deepEqual(decode(encode(doc)),doc);
  assert.throws(()=>validate({...doc,version:4}),/INVALID_DOCUMENT/);
});
