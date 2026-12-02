// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {encodeSmart,decodeSmart,smartResources,smartThumbnail} from '../packages/materials/smart-catalog.mjs';
import {contentHash} from '../packages/materials/schema.mjs';
import {createAssetLibrary} from '../packages/asset-library/library.mjs';
import {installRealPack} from '../packages/asset-library/real-pack.mjs';
import {texturedSmartGroup} from '../desktop/main/smart-job.mjs';
import {createDocument,History,encode,decode} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {SpatialTiles} from '../packages/paint-engine/tiles.mjs';
// TEST fixture only; not shipped in the starter asset catalog.
function fixture(){
 const bytes=smartThumbnail(smartResources().find(r=>r.entry.type==='smart-mask').value,16),id=contentHash(bytes);
 const provenance={author:'Test',license:'Fixture only',source:'Local test image'};
 const channels=Object.fromEntries(['baseColor','roughness','normal'].map(c=>[c,{kind:'texture',image:id,colorSpace:c==='baseColor'?'srgb':'linear',projection:'uv',filter:'linear',scale:[1,1],offset:[0,0],rotation:0}]));
 return {format:'gudex.patsmart',version:2,name:'Test only',category:'Test',tags:['Test'],provenance,material:{format:'gudex.patmat',version:1,name:'Test only',tags:['Test'],provenance,channels,images:{[id]:{mime:'image/png',data:bytes.toString('base64')}}}};
}
test('textured smart recipe validates channel hashes, preserves source maps and rejects missing normal',()=>{const v=fixture();assert.deepEqual(decodeSmart(encodeSmart(v)),v);assert.throws(()=>smartThumbnail(v),/TEXTURED_PREVIEW_REQUIRED/);const bad=structuredClone(v);delete bad.material.channels.normal;assert.throws(()=>encodeSmart(bad),/INVALID_SMART_MATERIAL/);const corrupt=structuredClone(v);corrupt.material.images[Object.keys(corrupt.material.images)[0]].data='AAAA';assert.throws(()=>encodeSmart(corrupt),/INVALID_MATERIAL/);});
test('production library hides only legacy starter materials, retains smart mask generators',async t=>{const dir=await mkdtemp(join(tmpdir(),'patina-real-'));t.after(()=>rm(dir,{recursive:true,force:true}));const lib=createAssetLibrary(dir,{includeSmart:true,realOnly:true});assert.equal((await lib.list({type:'smart-material'})).length,0);assert.equal((await lib.list({type:'smart-mask'})).length,13);});
test('offline installer reads validated v2 recipes, counts duplicates, rejects procedural pack',async t=>{const dir=await mkdtemp(join(tmpdir(),'patina-pack-'));t.after(()=>rm(dir,{recursive:true,force:true}));const lib={importBytes:async(bytes,name,options)=>{assert.equal(decodeSmart(bytes).version,2);assert.equal(options.type,'smart-material');return {duplicate:name==='b.patsmart'};}};await assert.rejects(installRealPack(lib,{dir}),/PBR_PACK_MISSING/);for(const n of ['a','b'])await writeFile(join(dir,n+'.patsmart'),encodeSmart(fixture()));assert.deepEqual(await installRealPack(lib,{dir}),{installed:1,duplicates:1});await writeFile(join(dir,'z.patsmart'),smartResources()[0].bytes);await assert.rejects(installRealPack(lib,{dir}),/INVALID_SMART_MATERIAL/);});
test('textured group inserts original PBR maps and neutral disabled adjustments; document roundtrip and undo',async()=>{const {mesh}=await importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)));const h=new History(createDocument({name:'Real test',resolution:256,normalConvention:'opengl'}));h.importMesh(mesh);const before=h.doc;const v=fixture();const prepared=[];const group=await texturedSmartGroup(h.doc,0,v,{prepare:async(_mesh,slot,res,channel,map,image,convention)=>{prepared.push(channel);assert.equal(slot,0);assert.equal(convention,'opengl');const pixels=Buffer.alloc(res*res*3,channel==='baseColor'?60:128);return {resolution:res,data:pixels.toString('base64'),map,image};}});assert.deepEqual(prepared,['baseColor','roughness','normal']);assert.deepEqual(group.children.map(x=>x.visible),[false,false,true]);h.layer({op:'smart-insert',slot:0,node:group});const after=h.doc;assert.deepEqual(decode(encode(after)),after);assert.ok(new SpatialTiles(after.layerStacks,256).composite(0,0,0).includes(60));h.undo();assert.deepEqual(h.doc,before);h.redo();assert.deepEqual(h.doc,after);});
test('real image codec, PBR preview, offline application and source preservation',async t=>{
 try{await import('pngjs');await import('jpeg-js');}catch{t.skip('Image decoder packages not installed');return;}
 const dir=await mkdtemp(join(tmpdir(),'patina-real-codec-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const lib=createAssetLibrary(dir,{includeSmart:true,realOnly:true});const recipe=fixture();
 const imported=await lib.importBytes(encodeSmart(recipe),'test.patsmart',{type:'smart-material',mode:'library',category:'Test'});
 assert.equal((await lib.list({type:'smart-material'})).length,1);assert.equal((await lib.thumbnail(imported.entry.id)).subarray(1,4).toString(),'PNG');
 const {mesh}=await importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)));const h=new History(createDocument({name:'Codec test',resolution:256,normalConvention:'opengl'}));h.importMesh(mesh);
 const group=await texturedSmartGroup(h.doc,0,decodeSmart((await lib.resolve(imported.entry.id)).bytes));h.layer({op:'smart-insert',slot:0,node:group});const d=h.doc;
 assert.equal(Object.keys(d.layerStacks[0][0].children[2].fillMaps).length,3);assert.deepEqual(decode(encode(d)),d);
});
