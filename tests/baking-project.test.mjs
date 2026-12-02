// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createProjects} from '../desktop/main/projects.mjs';
import {createBaseBakeController} from '../desktop/main/bake-base.mjs';
import {decodeBakedMap, verifyBakedMaps} from '../packages/baking/document-maps.mjs';
import {loadProject} from '../packages/io/project-files.mjs';
import {encode} from '../packages/document/document.mjs';

const fixture = fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj', import.meta.url));

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'patina-baking-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const projects = createProjects(directory);
  await projects.new({name: 'Baked model', resolution: 256, normalConvention: 'opengl'});
  await projects.importMesh(fixture);
  await projects.layer({slot: 0, op: 'add', type: 'fill', parent: null, index: 0, name: 'Material'});
  const layer = projects.snapshot().document.layerStacks[0][0];
  await projects.layer({slot: 0, op: 'mask-add', id: layer.id, base: 1});
  return {directory, projects};
}

function request(projects, extra) {
  const {document, revision} = projects.snapshot();
  return {documentId: document.id, revision, resolution: 32, padding: 2, slots: [0, 1],
    maps: ['worldNormal', 'id', 'position', 'ao', 'curvature'], ao: {rays: 8}, ...extra};
}

test('bake commits to v6 in one undo step, validates portable bytes, and preserves material layers after reopen', async t => {
  const {directory, projects} = await setup(t);
  const before = projects.snapshot();
  const progress = [];
  const controller = createBaseBakeController({
    getProject: projects.snapshot, commitMaps: projects.commitBakeMaps,
    onProgress: value => progress.push(value.phase)
  });
  const descriptor = await controller.start(request(projects));
  const after = projects.snapshot();
  assert.equal(before.document.version, 5);
  assert.equal(after.document.version, 6);
  assert.deepEqual(after.document.layerStacks, before.document.layerStacks);
  assert.deepEqual(descriptor.sets.map(set => set.maps), [request(projects).maps, request(projects).maps]);
  assert.ok(progress.includes('raster') && progress.includes('encode') && progress.at(-1) === 'commit');
  const lookup = {documentId: after.document.id, bakeHash: descriptor.bakeHash, slot: 0, map: 'worldNormal'};
  const preview = await controller.preview(lookup);
  assert.ok(preview.pixels instanceof Uint8Array);
  assert.equal(preview.pixels.length, 32 ** 2 * 4);
  assert.ok(preview.pixels.some((value, i) => i % 4 === 3 && value === 255));
  await assert.rejects(controller.preview({...lookup, bakeHash: '1'.repeat(64)}), /BAKE_STALE/);
  assert.deepEqual((await projects.recovery()).document, after.document);

  await projects.undo();
  assert.deepEqual(projects.snapshot().document, before.document);
  assert.equal(await controller.describe(before.document.id), null);
  await projects.redo();
  await projects.layer({slot: 0, op: 'mask-invert', id: before.document.layerStacks[0][0].id, value: true});
  assert.equal(projects.snapshot().document.version, 6);
  assert.deepEqual(projects.snapshot().document.bakedMaps, after.document.bakedMaps);

  const file = join(directory, 'portable.patina');
  await projects.saveAs(file, () => true);
  const saved = projects.snapshot().document;
  await projects.close();
  await projects.open(file);
  assert.deepEqual(projects.snapshot().document, saved);
  assert.deepEqual((await controller.preview(lookup)).pixels, preview.pixels);
});

test('stale and cancelled jobs retain the last complete bake', async t => {
  const {projects} = await setup(t);
  let stopOnRaster = false, editBeforeCommit = false;
  let controller;
  controller = createBaseBakeController({
    getProject: projects.snapshot,
    commitMaps: async (record, expected) => {
      if (editBeforeCommit) {
        await projects.edit({...projects.snapshot().document.metadata, name: 'Changed during bake'});
      }
      await projects.commitBakeMaps(record, expected);
    },
    onProgress: event => {
      if (stopOnRaster && event.phase === 'raster') assert.equal(controller.cancel(), true);
    }
  });
  await controller.start(request(projects));
  const bakedMaps = projects.snapshot().document.bakedMaps;
  stopOnRaster = true;
  await assert.rejects(controller.start(request(projects, {resolution: 64})), /BAKE_CANCELLED/);
  assert.deepEqual(projects.snapshot().document.bakedMaps, bakedMaps);
  stopOnRaster = false;
  editBeforeCommit = true;
  await assert.rejects(controller.start(request(projects, {resolution: 64})), /BAKE_STALE/);
  assert.deepEqual(projects.snapshot().document.bakedMaps, bakedMaps);
});

test('portable map verification rejects damaged bytes and maps from a different mesh', async t => {
  const {directory, projects} = await setup(t);
  const controller = createBaseBakeController({getProject: projects.snapshot, commitMaps: projects.commitBakeMaps});
  await controller.start(request(projects, {maps: ['worldNormal'], slots: [0]}));
  const document = projects.snapshot().document;
  const record = document.bakedMaps;
  assert.deepEqual(await verifyBakedMaps(record), record);
  const damaged = structuredClone(record);
  damaged.sets[0].maps.worldNormal.sha256 = '0'.repeat(64);
  await assert.rejects(decodeBakedMap(damaged, 0, 'worldNormal'), /INVALID_BAKED_MAPS/);
  const invalid = {...document, bakedMaps: {...record, meshHash: '0'.repeat(64)}};
  const file = join(directory, 'incorrect-mesh.patina');
  await writeFile(file, encode(invalid));
  await assert.rejects(loadProject(file), /INVALID_BAKED_MAPS/);
});

test('baking preserves v7 texture maps and v7 survives save/reopen',async t=>{
 const {directory,projects}=await setup(t);const id=projects.snapshot().document.layerStacks[0][0].id;
 const map={kind:'texture',image:'a'.repeat(64),colorSpace:'linear',projection:'uv',filter:'nearest',scale:[1,1],offset:[0,0],rotation:0};
 const embedded={map,image:{mime:'image/png',data:'AAAA'},resolution:256,data:Buffer.alloc(256**2*3,128).toString('base64')};
 const controller=createBaseBakeController({getProject:projects.snapshot,commitMaps:projects.commitBakeMaps});
 await controller.start(request(projects));const oldBake=projects.snapshot().document.bakedMaps;
 await projects.layer({slot:0,op:'material-textures',id,values:{},maps:{baseColor:embedded}});
 assert.equal(projects.snapshot().document.version,7);assert.deepEqual(projects.snapshot().document.bakedMaps,oldBake);
 await controller.start(request(projects));const saved=projects.snapshot().document;assert.equal(saved.version,7);assert.deepEqual(saved.layerStacks[0][0].fillMaps.baseColor,embedded);
 const file=join(directory,'v7.patina');await projects.saveAs(file,()=>true);await projects.close();await projects.open(file);assert.deepEqual(projects.snapshot().document,saved);
});
