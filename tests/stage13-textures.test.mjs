// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {deflateSync} from 'node:zlib';
import {validatePreferencesPatch,createSettings} from '../desktop/main/settings.mjs';
import {defaultDock,dockAction} from '../desktop/renderer/dock-layout.mjs';
import {prepareDecodedFill,prepareFill} from '../desktop/main/material-job.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {rasterFill} from '../packages/materials/fill-raster.mjs';
import {sampleChannelMap} from '../packages/materials/sample.mjs';
import {packFillTiles,packMaskBitmap} from '../packages/materials/tile-encode.mjs';
import {inflateTile} from '../packages/materials/tile-codec.mjs';
import {bitmapBytes} from '../packages/materials/bitmap-codec.mjs';
import {createDocument,History,encode,decode} from '../packages/document/document.mjs';
import {createProjects} from '../desktop/main/projects.mjs';
import {loadProject,saveProject,verifyTextureTiles} from '../packages/io/project-files.mjs';
import {SpatialTiles} from '../packages/paint-engine/tiles.mjs';
import {exportPlan} from '../packages/export/plan.mjs';
import {createRaster} from '../packages/export/raster.mjs';
import {encodePNG} from '../packages/export/png.mjs';
import {contentHash} from '../packages/materials/schema.mjs';
import {generator} from '../packages/materials/smart-core.mjs';
import {smartMask,smartGroup} from '../desktop/main/smart-job.mjs';
import {resizeDocument} from '../packages/document/advanced.mjs';
const file=fileURLToPath(new URL('../assets/starter/mesh/two-udim.obj',import.meta.url));
const mesh=(await importMesh(file)).mesh;
const meta={name:'4K PBR',resolution:4096,normalConvention:'opengl'};
const mk=(res=4096)=>{const h=new History(createDocument({...meta,resolution:res}));h.importMesh(mesh);h.layer({op:'add',slot:0,type:'fill',name:'Surface',parent:null,index:0});return h;};
async function temp(t){const dir=await mkdtemp(join(tmpdir(),'patina132-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}
function source(w,h,fn){const pixels=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;pixels.set(fn(x,y),i);}return {width:w,height:h,pixels};}
const src=source(4,4,(x,y)=>[x*40+20,y*50+10,140,255]);
function imageFrom(src){const png=encodePNG(src.width,src.height,4,src.pixels);return {image:{mime:'image/png',data:png.toString('base64')},hash:contentHash(png)};}
const small=imageFrom(src);
const mapFor=(hash,space='linear',extra={})=>({kind:'texture',image:hash,colorSpace:space,projection:'uv',filter:'nearest',scale:[1,1],offset:[0,0],rotation:0,...extra});
const map=mapFor(small.hash,'srgb');
function pixel(tiles,slot,c,x,y){const res=tiles.res,key=Math.floor(y/64)*(res/64)+Math.floor(x/64),i=((y%64)*64+x%64)*4;return [...tiles.composite(slot,key,c).slice(i,i+4)];}
test('native IPC preferences DTO accepts dock changes and rejects malformed/unknown nested keys',async t=>{const dir=await temp(t);const dock=dockAction(defaultDock(),'move','texture','properties');const p={dock,left:300};assert.equal(validatePreferencesPatch(p),p);const store=createSettings(join(dir,'prefs.json'));await store.set(validatePreferencesPatch(p));assert.deepEqual((await createSettings(join(dir,'prefs.json')).load()).dock,dock);assert.throws(()=>validatePreferencesPatch({dock:{groups:[{tabs:['bad'],active:'bad',weight:1}],closed:[]}}),/Invalid preferences DTO/);assert.throws(()=>validatePreferencesPatch({dock:{...dock,unknown:1}}),/Invalid preferences DTO/);assert.throws(()=>validatePreferencesPatch({unknown:true}),/Invalid preferences DTO/);});
test('tile codec exact roundtrip, scalar storage and bounded invalid streams',()=>{const a=Buffer.alloc(4096,81);assert.deepEqual(Buffer.from(inflateTile(deflateSync(a).toString('base64'),1)),a);assert.throws(()=>inflateTile(deflateSync(Buffer.alloc(4097)).toString('base64'),1),/INVALID_FILL_MAP/);const zipped=deflateSync(a);assert.throws(()=>inflateTile(zipped.subarray(0,zipped.length-2).toString('base64'),1),/INVALID_FILL_MAP/);assert.throws(()=>inflateTile(deflateSync(Buffer.alloc(4096)).toString('base64'),3),/INVALID_FILL_MAP/);const raw=new Uint8Array(256*256*3).fill(90);const packed=packFillTiles(raw,256,'roughness');assert.equal(packed.components,1);assert.equal(packed.tiles.length,16);assert.ok(inflateTile(packed.tiles[0],1).every(v=>v===90));});
test('optimized UV raster preserves reference sample, filter, offset, rotation and colorspace',async()=>{for(const channel of ['baseColor','roughness','normal']){const m=mapFor(small.hash,channel==='baseColor'?'srgb':'linear',{filter:'linear',scale:[-1.3,.8],offset:[.13,-.24],rotation:.72});const rgb=await rasterFill(mesh,0,256,channel,m,src);for(const [x,y] of [[0,0],[128,50],[255,255],[63,64]]){const expected=sampleChannelMap(channel,m,src,{uv:[(x+.5)/256,(y+.5)/256]}).map(v=>Math.round(v*255));assert.deepEqual([...rgb.slice((y*256+x)*3,(y*256+x)*3+3)],expected);}}});
test('4K worker retains adjacent native source pixels; three map PBR, V10 persistence, undo and export',async t=>{
 const dir=await temp(t),h=mk(),id=h.doc.layerStacks[0][0].id,res=4096;
 const native=source(res,res,(x,y)=>[x%2?255:0,y%2?255:0,80,255]),nativeImage=imageFrom(native);
 const base=await prepareDecodedFill(mesh,0,res,'baseColor',mapFor(nativeImage.hash,'srgb'),nativeImage.image,native);
 const roughness=await prepareDecodedFill(mesh,0,res,'roughness',mapFor(small.hash),small.image,src);
 const normal=await prepareDecodedFill(mesh,0,res,'normal',mapFor(small.hash),small.image,src);
 h.layer({op:'material-textures',slot:0,id,values:{metallic:[.75,.75,.75]},maps:{baseColor:base,roughness,normal}});
 const doc=h.doc;assert.equal(doc.version,10);assert.equal(base.tiles.length,4096);assert.equal(roughness.components,1);assert.equal(normal.components,3);
 const tiles=new SpatialTiles(doc.layerStacks,res);assert.equal(pixel(tiles,0,0,1,0)[0],255);assert.equal(pixel(tiles,0,0,2,0)[0],0);assert.notDeepEqual(pixel(tiles,0,0,1,0),pixel(tiles,0,0,1,1));
 assert.ok(h.undo());assert.ok(h.redo());assert.deepEqual(h.doc,doc);
 const dest=join(dir,'native.patina');const saved=await saveProject(dest,doc);assert.equal((await readFile(dest)).subarray(0,9).toString(),'PATINA10\0');assert.deepEqual((await loadProject(dest)).doc,doc);
 await saveProject(dest,doc,saved.hash);assert.deepEqual((await readFile(dest+'.bak')),(await readFile(dest))); // exact backup for unchanged deterministic save
 const plan=exportPlan(doc,{preset:'separate',slots:[0],outputs:['BaseColor','Roughness','Normal'],resolution:4096,padding:0});const raster=createRaster(doc);
 const output=await raster.image(plan.files.find(f=>f.name.includes('BaseColor')),plan);assert.equal(output.pixels.length,res*res*3);assert.deepEqual([...output.pixels.subarray(0,6)],[0,0,79,255,0,79]);
 const corrupted=structuredClone(doc);corrupted.layerStacks[0][0].fillMaps.baseColor.tiles[0]='AAAA';assert.throws(()=>verifyTextureTiles(decode(encode(corrupted))),/INVALID_FILL_MAP/);
 const old=structuredClone(doc);old.version=9;assert.throws(()=>encode(old),/INVALID_DOCUMENT/);
});
test('4K triplanar worker rasterizes actual surface at target size, not 1K upscale',async()=>{const res=4096;const m=mapFor(small.hash,'linear',{projection:'triplanar',filter:'linear',scale:[.7,.7]});const f=await prepareDecodedFill(mesh,0,res,'roughness',m,small.image,src);assert.equal(f.tiles.length,4096);const bytes=inflateTile(f.tiles[0],1);assert.equal(bytes.length,4096);assert.ok(new Set(f.tiles).size>2);});
test('4K smart group uses packed PBR fills, native 4K generator bitmap, and bounded compositing queue',async()=>{const h=mk(),material={format:'gudex.patmat',version:1,name:'Fixture',tags:['PBR'],provenance:{author:'test',license:'CC0',source:'test fixture'},channels:{baseColor:map,roughness:mapFor(small.hash),normal:mapFor(small.hash)},images:{[small.hash]:small.image}};const recipe={format:'gudex.patsmart',version:2,name:'Fixture',category:'Test',tags:['PBR'],provenance:material.provenance,material};const g=await smartGroup(h.doc,0,recipe,{prepare:(mesh,slot,res,c,m,image,n,s)=>prepareDecodedFill(mesh,slot,res,c,m,image,src,n,s)});h.layer({op:'smart-insert',slot:0,node:g});const id=g.children.at(-1).id;const mask=await smartMask(h.doc,0,generator('noise',{scale:8,blur:2}));assert.equal(mask.bitmap.tiles.length,4096);h.layer({op:'mask-paste',slot:0,id,mask});const tiles=new SpatialTiles(h.doc.layerStacks,4096);assert.ok(tiles.maskTile(id,0).length===4096);const first=tiles.refresh(null,24);assert.equal(first.get(0).size,24);assert.equal(tiles.pending.get(0).size,4096-24);assert.ok(bitmapBytes(mask.bitmap).some(v=>v!==0));});
test('2K/4K resize re-rasterizes source, preserves and resizes painted mask, binary recovery',async t=>{const dir=await temp(t),h=mk(256),id=h.doc.layerStacks[0][0].id;const prepare=(mesh,slot,res,c,m,image,n)=>prepareDecodedFill(mesh,slot,res,c,m,image,src,n);const f=await prepare(mesh,0,256,'baseColor',map,small.image,'opengl');h.layer({op:'material-textures',slot:0,id,values:{},maps:{baseColor:f}});h.layer({op:'mask-add',slot:0,id,base:1});const old=h.doc,next=await resizeDocument(old,{...meta,resolution:2048},prepare);assert.equal(next.layerStacks[0][0].fillMaps.baseColor.resolution,2048);h.commitAdvanced(next,h.revision);assert.equal(h.doc.version,10);assert.ok(h.undo());assert.deepEqual(h.doc,old);assert.ok(h.redo());const p=createProjects(dir);await p.init();await p.restore({document:h.doc});const recovery=await p.recovery();assert.deepEqual(recovery.document,h.doc);});
test('native PNG/JPEG decoder and prepareFill at 4K when installed',async t=>{try{await import('pngjs');await import('jpeg-js');}catch{t.skip('PNG/JPEG dependencies not installed');return;}const f=await prepareFill(mesh,0,4096,'baseColor',map,small.image);assert.equal(f.tiles.length,4096);});
