// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createDocument,History,encode,decode,validate} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {rasterFill} from '../packages/materials/fill-raster.mjs';
import {SpatialTiles} from '../packages/paint-engine/tiles.mjs';
import {StrokeCoverage} from '../packages/paint-engine/brush.mjs';
import {createProjectController} from '../desktop/main/project-controller.mjs';
import {createProjects} from '../desktop/main/projects.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const mesh=(await importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)))).mesh;
const res=256;
const map={kind:'texture',image:'a'.repeat(64),colorSpace:'linear',projection:'uv',filter:'nearest',scale:[1,1],offset:[0,0],rotation:0};
const image={width:2,height:2,pixels:Uint8Array.from([255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255])};
const px=(data,x,y)=>Array.from(data.subarray((y*res+x)*3,(y*res+x)*3+3));
const embedded=(rgb,options=map)=>({resolution:res,data:Buffer.from(rgb).toString('base64'),image:{mime:'image/png',data:'AAAA'},map:options});
function history(){const h=new History(createDocument({name:'Texture integration',resolution:res,normalConvention:'opengl'}));h.importMesh(mesh);h.layer({op:'add',slot:0,type:'fill',name:'Fill',parent:null,index:0});return h;}
test('UV raster has bottom-origin and editable projection transforms',async()=>{
 const data=await rasterFill(mesh,0,res,'baseColor',map,image);
 assert.deepEqual(px(data,10,10),[0,0,255]);assert.deepEqual(px(data,200,200),[0,255,0]);
 const shifted=await rasterFill(mesh,0,res,'baseColor',{...map,offset:[.5,0]},image);
 assert.deepEqual(px(shifted,10,10),[255,255,255]);
 const linear=await rasterFill(mesh,0,res,'baseColor',{...map,colorSpace:'srgb'},{width:1,height:1,pixels:Uint8Array.of(128,128,128,255)});
 assert.deepEqual(px(linear,0,0),[55,55,55]);
});
test('triplanar projection is deterministic and produces finite tangent-space normal map bytes',async()=>{
 const opts={...map,projection:'triplanar'};
 const a=await rasterFill(mesh,0,res,'baseColor',opts,image),b=await rasterFill(mesh,0,res,'baseColor',opts,image);
 assert.deepEqual(a,b);assert.ok(a.some((x,i)=>x!==128));
 const n=await rasterFill(mesh,0,res,'normal',opts,{width:1,height:1,pixels:Uint8Array.of(128,128,255,255)});
 assert.equal(n.length,res*res*3);assert.ok(n.some((x,i)=>i%3===2&&x>200));
});
test('v7 fill maps roundtrip, dirty tiles, channel masking and undo; v6 cannot contain maps',async()=>{
 const h=history(),before=h.doc,id=before.layerStacks[0][0].id;
 const data=await rasterFill(mesh,0,res,'baseColor',map,image);
 h.layer({op:'material-textures',slot:0,id,values:{roughness:[.25,.25,.25]},maps:{baseColor:embedded(data)}});
 const after=h.doc;assert.equal(after.version,7);assert.deepEqual(decode(encode(after)),after);
 assert.throws(()=>validate({...after,version:5}),/INVALID_DOCUMENT/);
 const tiles=new SpatialTiles(after.layerStacks,res);assert.ok(tiles.slots.has(0));assert.ok(tiles.refresh().get(0).size>0);
 assert.deepEqual([...tiles.composite(0,0,0).slice(0,4)],[0,0,255,255]);
 h.layer({op:'mask-add',slot:0,id,base:0});assert.equal(new SpatialTiles(h.doc.layerStacks,res).composite(0,0,0)[3],0);
 h.undo();assert.deepEqual(h.doc,after);h.undo();assert.deepEqual(h.doc,before);h.redo();assert.deepEqual(h.doc,after);
 h.layer({op:'material-apply',slot:0,id,values:{baseColor:[1,0,0]}});assert.equal(h.doc.layerStacks[0][0].fillMaps,undefined);
});
test('alpha tip is stamp-local and asymmetric UV alpha orientation is correct',()=>{
 const options={mesh,slot:0,res,view:'uv',width:256,height:256,uvRect:{x:0,y:0,s:256},settings:{size:48,flow:1,hardness:1,spacing:.2,opacity:1},brushAlpha:{width:2,height:2,pixels:Uint8Array.of(255,255,0,0)}};
 const stroke=new StrokeCoverage(options);stroke.append({x:128,y:128,pressure:1});const runs=stroke.runs();
 const coverage=(x,y)=>runs.some((v,i)=>i%3===0&&y*res+x>=v&&y*res+x<v+runs[i+1]);
 assert.equal(coverage(128,140),true);assert.equal(coverage(128,116),false);
 const blank=new StrokeCoverage({...options,brushAlpha:{width:1,height:1,pixels:Uint8Array.of(0)}});blank.append({x:128,y:128,pressure:1});assert.deepEqual(blank.runs(),[]);
});
test('renderer cannot inject raster data through generic layer command',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'patina-fill-security-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const p=createProjects(folder),c=createProjectController(p,{});await c.initialize();
 await assert.rejects(c.command('layer',{op:'material-textures',slot:0,id:'x',maps:{},values:{}}),/INVALID_COMMAND/);
});
test('visible screen-source lookup crosses a UV seam and never samples the hidden island',async()=>{
 const {projectSurface,projectedUV}=await import('../packages/paint-engine/brush.mjs');
 const seam={positions:[-1,-1,0,0,-1,0,0,1,0,0,-1,0,1,-1,0,0,1,0,-1,-1,-.4,1,-1,-.4,0,1,-.4],uvs:[.05,.05,.35,.05,.35,.45,.65,.05,.95,.05,.65,.45,.05,.55,.95,.55,.5,.95],triangleSlots:[0,0,0]};
 const camera={yaw:0,pitch:0,distance:3,target:[0,0,0],ortho:true,isolate:false};
 const surf=projectSurface(seam,0,camera,256,256,res);
 const left=projectedUV(surf,110,140),right=projectedUV(surf,146,140);
 assert.ok(left&&right);assert.ok(left[0]<.5&&right[0]>.5&&left[1]<.5&&right[1]<.5);assert.equal(projectedUV(surf,0,0),null);
});
test('RGBE HDR decodes actual radiance, handles RLE, and feeds IBL rather than fake color',async()=>{
 const {decodeRGBE,hdrSampler}=await import('../packages/render/rgbe.mjs');
 const {environmentData}=await import('../packages/render/environment.mjs');
 const header=Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n');
 const raw=Buffer.concat([header,Buffer.from([128,64,32,131,128,64,32,131])]);
 const decoded=decodeRGBE(raw);assert.deepEqual([...decoded.pixels],[4,2,1,4,2,1]);assert.deepEqual(hdrSampler(decoded)([1,0,0]),[4,2,1]);
 const lighting=environmentData(hdrSampler(decoded));assert.ok(Math.abs(lighting.levels[0].faces[0][0]-4)<1e-5);assert.ok(Math.abs(lighting.irradiance.faces[2][0]-4)<1e-5);
 const rle=Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n'),Buffer.from([2,2,0,8,136,128,136,64,136,32,136,131])]);
 assert.equal(decodeRGBE(rle).pixels[21],4);assert.throws(()=>decodeRGBE(rle.subarray(0,-1)),/ASSET_HDR_INVALID/);
});
