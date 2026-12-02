// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32,deflateSync} from 'node:zlib';
import {PNG} from 'pngjs';
import jpeg from 'jpeg-js';
import {decodeImage,imageThumbnail} from '../packages/asset-library/image-codec.mjs';
import {inspectImage} from '../packages/asset-library/image-header.mjs';
import {createAssetLibrary} from '../packages/asset-library/library.mjs';
import {contentHash,decodeMaterial,encodeMaterial,MATERIAL_FORMAT} from '../packages/materials/schema.mjs';
import {sampleChannelMap} from '../packages/materials/sample.mjs';
import {srgbToLinear} from '../packages/render/math.mjs';
import {starterResources} from '../packages/asset-library/starter.mjs';
import {decodePreset} from '../packages/asset-library/presets.mjs';
import {createAssetController} from '../desktop/main/asset-controller.mjs';
import {createProjectController} from '../desktop/main/project-controller.mjs';
import {createProjects} from '../desktop/main/projects.mjs';
import {compositeCPU} from '../packages/paint-engine/compositor.mjs';

const pixels=Buffer.from([240,40,20,255,240,40,20,255,20,80,230,255,20,80,230,255]);
const image={width:2,height:2,data:pixels};
const png=PNG.sync.write(image);
const provenance={author:'Patina tests',source:'Original generated test pixels',license:'Local test fixture'};

const chunk=(tag,data)=>{
  const header=Buffer.alloc(8),crc=Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  header.write(tag,4,'ascii');
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4),data])));
  return Buffer.concat([header,data,crc]);
};

function materialFor(bytes=png) {
  const id=contentHash(bytes);
  return {format:MATERIAL_FORMAT,version:1,name:'Stripe paint',tags:['Paint'],provenance,
    channels:{baseColor:{kind:'texture',image:id,colorSpace:'srgb',projection:'uv',filter:'nearest',scale:[1,1],offset:[0,0],rotation:0},
      roughness:{kind:'constant',value:[.4,.4,.4]}},
    images:{[id]:{mime:'image/png',data:bytes.toString('base64')}}};
}

test('bounded image worker decodes PNG and JPEG into top-origin straight RGBA8',async()=>{
  const exact=await decodeImage(png);
  assert.equal(exact.mime,'image/png');
  assert.equal(exact.width,2);
  assert.deepEqual(Buffer.from(exact.pixels),pixels);
  const compressed=jpeg.encode(image,100).data;
  const decoded=await decodeImage(compressed);
  assert.equal(decoded.mime,'image/jpeg');
  assert.equal(decoded.height,2);
  assert.ok(decoded.pixels[0]>200&&decoded.pixels[10]>190);
  const {thumbnail}=await imageThumbnail(compressed,{size:1});
  const preview=PNG.sync.read(Buffer.from(thumbnail));
  assert.equal(preview.width,1);
  assert.ok(preview.data[0]>100&&preview.data[2]>100);
});

test('image dimensional and decode limits, pre-cancellation, in-flight cancellation',async()=>{
  const oversized=Buffer.from(png);
  oversized.writeUInt32BE(4097,16);
  assert.throws(()=>inspectImage(oversized),/ASSET_IMAGE_LIMIT/);
  await assert.rejects(decodeImage(png,{maxPixels:3}),/ASSET_IMAGE_LIMIT/);
  const corrupt=Buffer.from(png);
  corrupt[40]^=1;
  await assert.rejects(decodeImage(corrupt),/ASSET_DECODE_FAILED/);
  await assert.rejects(decodeImage(png.subarray(0,-1)),/ASSET_DECODE_FAILED/);
  await assert.rejects(decodeImage(png,{signal:AbortSignal.abort()}),/ASSET_CANCELLED/);
  const abort=new AbortController();
  const pending=imageThumbnail(png,{signal:abort.signal});
  abort.abort();
  await assert.rejects(pending,/ASSET_CANCELLED/);
  const forged=Buffer.concat([png.subarray(0,33),chunk('IDAT',deflateSync(Buffer.alloc(100*1024))),png.subarray(-12)]);
  await assert.rejects(decodeImage(forged),/ASSET_DECODE_FAILED/);
});

test('portable material validates hashes and samples UV, sRGB filtering and triplanar',async()=>{
  const material=materialFor(),bytes=encodeMaterial(material);
  assert.deepEqual(decodeMaterial(bytes),material);
  const invalid=structuredClone(material);
  invalid.images[material.channels.baseColor.image].data=Buffer.from([1,2,3]).toString('base64');
  assert.throws(()=>encodeMaterial(invalid),/INVALID_MATERIAL/);
  const map=material.channels.baseColor,decoded=await decodeImage(png);
  const top=sampleChannelMap('baseColor',map,decoded,{uv:[.25,.75]});
  const bottom=sampleChannelMap('baseColor',map,decoded,{uv:[.25,.25]});
  assert.ok(top[0]>top[2]&&bottom[2]>bottom[0]);
  const average=sampleChannelMap('baseColor',{...map,filter:'linear'},decoded,{uv:[.25,.5]});
  assert.ok(Math.abs(average[0]-(srgbToLinear(240/255)+srgbToLinear(20/255))/2)<1e-9);
  assert.deepEqual(sampleChannelMap('baseColor',{...map,projection:'triplanar'},decoded,{position:[.25,.75,0],normal:[0,0,1]}),top);
  assert.deepEqual(sampleChannelMap('baseColor',{...map,offset:[2,-2]},decoded,{uv:[.25,.75]}),top);
  assert.throws(()=>sampleChannelMap('baseColor',map,null,{uv:[.25,.5]}),/ASSET_MISSING/);
});

test('offline library persists copy and favorites, resolves linked assets and protects references',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'patina-assets-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const folder=join(temp,'library');
  const library=createAssetLibrary(folder);
  const origin=join(temp,'Map.PNG'),moved=join(temp,'moved.png');
  await writeFile(origin,png);
  const opts={type:'texture',mode:'library',category:'Surface',tags:['Test'],provenance};
  const {entry}=await library.importFile(origin,opts);
  assert.equal(entry.name,'Map');
  assert.equal(entry.id,contentHash(png));
  assert.equal((await library.importFile(origin,{...opts,mode:'linked'})).duplicate,true);
  await rename(origin,moved);
  assert.deepEqual((await library.resolve(entry.id)).bytes,png);
  await library.edit(entry.id,{favorite:true});
  assert.equal((await createAssetLibrary(folder).list({query:'map',tag:'Test',favorites:true}))[0].id,entry.id);
  assert.ok((await library.thumbnail(entry.id)).length>20);
  await assert.rejects(library.remove(entry.id,{referencedBy:()=>['Open project']}),/ASSET_IN_USE/);
  assert.equal(await library.status(entry.id),'ready');

  const external=join(temp,'linked.jpg'),replacement=join(temp,'replacement.jpg');
  await writeFile(external,jpeg.encode(image,100).data);
  const linked=(await library.importFile(external,{...opts,mode:'linked'})).entry;
  assert.equal(Object.hasOwn(linked,'linkedPath'),false);
  await rename(external,replacement);
  assert.equal(await library.status(linked.id),'missing');
  await library.relink(linked.id,replacement);
  assert.equal(await library.status(linked.id),'ready');
  await library.remove(linked.id,{referencedBy:()=>[]});
  assert.ok((await decodeImage(await readFile(replacement))).width);

  const packed=encodeMaterial(materialFor());
  const attached=await library.importBytes(packed,'stripe.patmat',{type:'material',mode:'embedded'});
  assert.deepEqual(attached.bytes,packed);
  assert.equal((await library.list({type:'material'})).length,0);
  const stored=(await library.importBytes(packed,'stripe.patmat',{type:'material',mode:'library'})).entry;
  const thumbnail=PNG.sync.read(await library.thumbnail(stored.id));
  assert.equal(thumbnail.width,96);
  assert.ok(thumbnail.data.some((value,index)=>index%4===3&&value===255));
  assert.deepEqual(stored.provenance,provenance);
  await library.remove(entry.id,{referencedBy:()=>[]});
  assert.equal((await library.list({type:'texture'})).length,0);
});

test('starter materials are deterministic and brush presets use validated settings',()=>{
  const initial=starterResources(),next=starterResources();
  assert.equal(initial.length,10);
  assert.deepEqual(initial.map(({bytes})=>contentHash(bytes)),next.map(({bytes})=>contentHash(bytes)));
  assert.equal(decodePreset(initial.find(entry=>entry.options.type==='brush').bytes,'brush').settings.size,48);
  assert.equal(decodeMaterial(initial.find(entry=>entry.file==='wood.patmat').bytes).channels.baseColor.kind,'texture');
});

test('native asset adapter applies a constant material as one guarded project mutation',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'patina-asset-apply-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const source=join(temp,'Copper.patmat');
  const fixture=starterResources().find(entry=>entry.file==='copper.patmat');
  await writeFile(source,fixture.bytes);
  const assets=createAssetLibrary(join(temp,'assets'));
  const dialogs={showOpenDialog:async()=>({canceled:false,filePaths:[source]})};
  const projects=createProjects(join(temp,'project'));
  const controller=createProjectController(projects,dialogs);
  const ui=createAssetController(assets,dialogs,{applyMaterial:controller.applyMaterial});
  await controller.initialize();
  await projects.new({name:'Material test',resolution:256,normalConvention:'opengl'});
  await projects.importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)));
  await projects.layer({slot:0,op:'add',type:'fill',name:'Surface',parent:null,index:0});
  const layer=projects.snapshot().document.layerStacks[0][0];
  await projects.layer({slot:0,op:'mask-add',id:layer.id,base:1});
  const before=projects.snapshot();
  const {entry}=await ui.assetImport({mode:'library',type:'material'});
  assert.equal((await ui.assetStatus(entry.id)).canApply,true);
  assert.match(await ui.assetThumbnail(entry.id),/^data:image\/png;base64,/);
  const target={documentId:before.document.id,revision:before.revision,slot:0,id:layer.id};
  await assert.rejects(controller.command('layer',{op:'material-apply',slot:0,id:layer.id,values:{metallic:[1,1,1]}}),/INVALID_COMMAND/);
  const state=await ui.assetApply(entry.id,target);
  assert.equal(state.document.layerStacks[0][0].channels.metallic.value[0],1);
  assert.deepEqual(state.document.layerStacks[0][0].mask,before.document.layerStacks[0][0].mask);
  const color=compositeCPU(state.document.layerStacks);
  assert.ok(color[0]>color[1]&&color[1]>color[2]);
  await assert.rejects(ui.assetApply(entry.id,target),/ASSET_TARGET_CHANGED/);
  assert.deepEqual((await projects.undo()).document,before.document);
});

test('textured assets, mask and brush presets flow through native controllers and survive project reopen',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'patina-textured-assets-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const library=createAssetLibrary(join(temp,'assets'));
  const projects=createProjects(join(temp,'project'));
  const controller=createProjectController(projects,{showMessageBox:async()=>({response:0})});
  const ui=createAssetController(library,{}, {applyMaterial:controller.applyMaterial,applyTextureMaterial:controller.applyTextureMaterial,applyMask:controller.applyMask,applyBrush:controller.applyBrush});
  await controller.initialize();await projects.new({name:'Textured assets',resolution:256,normalConvention:'opengl'});
  await projects.importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)));
  await projects.layer({slot:0,op:'add',type:'fill',name:'Surface',parent:null,index:0});
  const target=()=>{const {document,revision}=projects.snapshot();return {documentId:document.id,revision,id:document.layerStacks[0][0].id,slot:0,channel:'baseColor'};};
  const resources=starterResources();
  async function add(name){const resource=resources.find(x=>x.file===name);return (await library.importBytes(resource.bytes,resource.file,resource.options)).entry;}
  const material=await add('wood.patmat');assert.equal((await ui.assetStatus(material.id)).canApply,true);
  await ui.assetApply(material.id,target());
  const filled=projects.snapshot().document;assert.equal(filled.version,7);assert.ok(filled.layerStacks[0][0].fillMaps.baseColor.data.length>100);
  await controller.command('fillMap',{target:target(),patch:{scale:[2,2],projection:'triplanar'}});
  assert.equal(projects.snapshot().document.layerStacks[0][0].fillMaps.baseColor.map.projection,'triplanar');
  const mask=await add('fine-noise.patmask');await ui.assetApply(mask.id,target());assert.ok(projects.snapshot().document.layerStacks[0][0].mask.bitmap);
  const brush=await add('grain.patbrush'),tip=await ui.assetApply(brush.id,{});assert.equal(tip.settings.size,64);assert.ok(tip.alpha.data.length>100);
  const alpha=await add('soft-round.png');assert.ok((await ui.assetApply(alpha.id,{})).alpha.data.length>100);
  await library.remove(material.id,{referencedBy:()=>[]});const saved=projects.snapshot().document,file=join(temp,'portable.patina');
  await projects.saveAs(file,()=>true);await projects.close();await projects.open(file);assert.deepEqual(projects.snapshot().document,saved);
});

test('HDR asset imports through library and computes real lighting data',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'patina-hdr-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const library=createAssetLibrary(folder),ui=createAssetController(library,{});
 const source=Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n'),Buffer.from([128,64,32,131,128,64,32,131])]);
 const {entry}=await library.importBytes(source,'studio.hdr',{type:'environment',mode:'library',provenance});
 assert.equal((await ui.assetStatus(entry.id)).canApply,true);assert.match(await ui.assetThumbnail(entry.id),/^data:image\/png;base64,/);
 const applied=await ui.assetApply(entry.id,{});assert.equal(applied.assetEnvironment,true);assert.equal(applied.lighting.levels[0].faces[0][0],4);
});
