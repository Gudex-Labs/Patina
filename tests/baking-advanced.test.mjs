// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {bakeAdvanced} from '../packages/baking/advanced.mjs';
import {importBakeMesh} from '../packages/baking/advanced-import.mjs';
import {buildRayBvh} from '../packages/baking/ray-bvh.mjs';
import {makeTangentBasis, toTangentNormal} from '../packages/baking/tangents.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {parseOBJ} from '../packages/mesh/obj.mjs';

const asset = name => fileURLToPath(new URL('../assets/starter/baking/advanced-panel_' + name + '.obj', import.meta.url));
const low = await importBakeMesh(asset('low'), 'low');
const high = await importBakeMesh(asset('high'));
const cage = await importBakeMesh(asset('cage'), 'cage');
const res = 32;
const baseSettings = {maps: ['tangentNormal'], frontDistance: .4, backDistance: .1, padding: 0};
const input = {low, high, resolution: res};
const pixel = (image, x, y, size = res) => Array.from(image.subarray((y * size + x) * 4, (y * size + x) * 4 + 4));
const bake = (options = {}, more = {}, job) => bakeAdvanced({...input, ...options, settings: {...baseSettings, ...more}}, job);

function approximate(actual, expected, tolerance = 1) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, JSON.stringify({actual, expected, tolerance}));
  }
}

const planeScript = (z, first = 1, invert = false) => [
  'v -1 -1 ' + z, 'v 1 -1 ' + z, 'v 1 1 ' + z, 'v -1 1 ' + z,
  'f ' + (invert ? [first, first + 3, first + 2, first + 1] : [first, first + 1, first + 2, first + 3]).join(' '),
].join('\n');
const sourceMesh = source => {
  const {objectNames, triangleObjects, missingUvTriangles, ...mesh} = parseOBJ(source, 'source_high.obj',
    {allowMissingUV: true, captureObjectNames: true});
  return {mesh, objectNames, triangleObjects, missingUvTriangles};
};

test('geometry-only baking importer preserves object names and ordinary mesh import keeps its UV requirement', async () => {
  assert.deepEqual(high.objectNames, ['Panel_high']);
  assert.equal(high.missingUvTriangles, 10);
  assert.equal(high.mesh.triangleSlots.length, 10);
  assert.equal(cage.missingUvTriangles, 2);
  assert.deepEqual(low.objectNames, ['Panel_low']);
  assert.equal(low.missingUvTriangles, 0);
  await assert.rejects(importMesh(asset('high')), /MISSING_UV/);
  assert.deepEqual((await importMesh(asset('low'))).mesh, low.mesh);
});

test('advanced normal bake projects actual bevel detail and flips only tangent Y for DirectX', async () => {
  const openGL = await bake({}, {maps: ['tangentNormal', 'worldNormal', 'position', 'id', 'curvature']});
  const directX = await bake({}, {normalConvention: 'directx'});
  const set = openGL.sets[0];
  approximate(pixel(set.maps.tangentNormal, 16, 4), [128, 70, 242, 255]);
  approximate(pixel(directX.sets[0].maps.tangentNormal, 16, 4), [128, 185, 242, 255]);
  approximate(pixel(set.maps.worldNormal, 16, 4), [128, 70, 242, 255]);
  assert.deepEqual(pixel(set.maps.tangentNormal, 16, 16), [128, 128, 255, 255]);
  assert.equal(pixel(set.maps.position, 16, 16)[2], 255);
  assert.notDeepEqual(pixel(set.maps.id, 16, 4), pixel(set.maps.id, 16, 16));
  assert.ok(set.maps.curvature.some((value, index) => index % 4 === 0 && value !== 128));
  assert.equal(set.diagnostics.missingRaySamples, 0);
  assert.equal(openGL.backend, 'cpu-bvh');
  assert.ok(openGL.diagnostics.rayQueries >= res ** 2);
  assert.notEqual(openGL.bakeHash, directX.bakeHash);
});

test('mirrored valid charts flip their tangent handedness', async () => {
  const mirroredMesh = {...low.mesh, uvs: low.mesh.uvs.map((value, index) => index % 2 ? 1 - value : value)};
  const mirrored = await bake({low: {...low, mesh: mirroredMesh}});
  approximate(pixel(mirrored.sets[0].maps.tangentNormal, 16, res - 5), [128, 185, 242, 255]);
  const basis = makeTangentBasis(mirroredMesh).at(0, .2, .3, [0, 0, 1]);
  assert.deepEqual(basis.tangent, [1, 0, 0]);
  approximate(toTangentNormal([0, 1, 0], basis, 'opengl'), [0, -1, 0], 1e-8);
});

test('explicit outside cage agrees with simple ray projection and inward/corrupt cages are diagnosed', async () => {
  const [regular, projected] = await Promise.all([bake(), bake({cage})]);
  assert.deepEqual(projected.sets[0].maps.tangentNormal, regular.sets[0].maps.tangentNormal);
  const inward = {...cage.mesh, positions: cage.mesh.positions.map((value, i) => i % 3 === 2 ? -.1 : value)};
  const rejected = (await bake({cage: inward})).sets[0];
  assert.equal(rejected.diagnostics.insideCageSamples, res ** 2);
  assert.deepEqual(pixel(rejected.projectionErrors, 16, 16), [252, 147, 24, 255]);
  assert.equal(pixel(rejected.maps.tangentNormal, 16, 16)[3], 0);
  const bad = {...cage.mesh, positions: cage.mesh.positions.slice()};
  bad.positions.splice(3, 3, ...bad.positions.slice(0, 3));
  await assert.rejects(bake({cage: bad}), /INVALID_BAKE_CAGE/);
});

test('object suffix matching excludes a closer overlapping high object and reports unmatched source', async () => {
  const source = await readFile(asset('high'), 'utf8');
  const overlap = sourceMesh(source + '\no Distractor_high\n' + planeScript(.3, 9));
  const unfiltered = (await bake({high: overlap})).sets[0];
  const filtered = (await bake({high: overlap}, {matchByName: true})).sets[0];
  assert.deepEqual(pixel(unfiltered.maps.tangentNormal, 16, 4), [128, 128, 255, 255]);
  approximate(pixel(filtered.maps.tangentNormal, 16, 4), [128, 70, 242, 255]);
  const unmatched = await bake({high: sourceMesh('o Other_high\n' + planeScript(.2))}, {matchByName: true});
  assert.deepEqual(unmatched.diagnostics.unmatchedObjects, ['panel']);
  assert.equal(unmatched.sets[0].diagnostics.unmatchedSamples, res ** 2);
  assert.deepEqual(pixel(unmatched.sets[0].projectionErrors, 16, 16), [229, 44, 196, 255]);
});

test('supersampling and padding preserve covered misses while padding only outside UV islands', async () => {
  const shrunk = {...low.mesh, uvs: low.mesh.uvs.map(value => value * .5 + .25)};
  const padded = (await bake({low: shrunk}, {supersampling: 2, padding: 2})).sets[0];
  assert.equal(padded.diagnostics.samples, 16 * 16 * 4);
  assert.equal(pixel(padded.maps.tangentNormal, 6, 16)[3], 255);
  assert.equal(pixel(padded.maps.tangentNormal, 5, 16)[3], 0);
  const partial = (await bake({}, {frontDistance: .025, padding: 12})).sets[0];
  assert.ok(partial.diagnostics.missingRaySamples > 0);
  assert.deepEqual(pixel(partial.projectionErrors, 16, 16), [240, 36, 40, 255]);
  assert.equal(pixel(partial.maps.tangentNormal, 16, 16)[3], 0);
});

test('actual thickness measures the opposite surface and diagnoses an open mesh', async () => {
  const solid = sourceMesh('o Panel_high\n' + planeScript(0) + '\n' + planeScript(-.5, 5, true));
  const closed = (await bake({high: solid}, {maps: ['thickness', 'ao'], mapSettings: {thickness: {rayDistance: 1}, ao: {rays: 4}}})).sets[0];
  approximate(pixel(closed.maps.thickness, 16, 16), [128, 128, 128, 255]);
  assert.equal(closed.diagnostics.openThicknessSamples, 0);
  assert.deepEqual(pixel(closed.maps.ao, 16, 16), [255, 255, 255, 255]);
  const open = (await bake({high: sourceMesh(planeScript(0))}, {maps: ['thickness']})).sets[0];
  assert.equal(open.diagnostics.openThicknessSamples, res ** 2);
  assert.equal(pixel(open.maps.thickness, 16, 16)[3], 0);
  assert.deepEqual(pixel(open.projectionErrors, 16, 16), [255, 235, 54, 255]);
});

test('bake cancellation is transactional at the engine boundary and restart is deterministic', async () => {
  const abort = new AbortController();
  const stages = new Set();
  await assert.rejects(bake({}, {supersampling: 2}, {signal: abort.signal, onProgress(progress) {
    stages.add(progress.phase);
    if (progress.phase === 'samples') abort.abort();
  }}), /BAKE_CANCELLED/);
  assert.deepEqual(stages, new Set(['prepare', 'samples']));
  const first = await bake({}, {supersampling: 2});
  const second = await bake({}, {supersampling: 2});
  assert.deepEqual(first, second);
  await assert.rejects(bake({resolution: 2048}, {supersampling: 4}), /BAKE_BUDGET/);
});

test('BVH honors ray limits, backfaces, nearest hits and primitive testing budget', () => {
  const mesh = sourceMesh(planeScript(0) + '\n' + planeScript(-.5, 5, true)).mesh;
  const tree = buildRayBvh(mesh);
  const origin = [0, 0, 1], direction = [0, 0, -2];
  assert.equal(tree.trace(origin, direction, {backface: 'cull'}).distance, 1);
  assert.equal(tree.trace(origin, direction, {backface: 'only'}).distance, 1.5);
  assert.equal(tree.trace(origin, direction, {maxDistance: .99}), null);
  assert.equal(tree.trace(origin, direction, {minDistance: 1.1}).distance, 1.5);
  assert.equal(buildRayBvh(mesh, {triangleIds: [2, 3]}).trace(origin, direction).distance, 1.5);
  assert.throws(() => tree.trace(origin, direction, {budget: {remaining: 0}}), /BAKE_WORK_LIMIT/);
  assert.throws(() => tree.trace(origin, [0, 0, 0]), /INVALID_BAKE_RAY/);
});

test('advanced worker validates native source assets and encodes reproducible maps including error overlay', async () => {
  const {createBakeJobs} = await import('../packages/baking/jobs.mjs');
  const {decodeBakedMap} = await import('../packages/baking/document-maps.mjs');
  const jobs = createBakeJobs();
  const highSource = await jobs.start({file: asset('high'), role: 'high'}, {kind: 'source'});
  const cageSource = await jobs.start({file: asset('cage'), role: 'cage'}, {kind: 'source'});
  assert.equal(highSource.label, 'advanced-panel_high.obj');
  assert.equal(highSource.positions.length, 90);
  assert.equal(Object.hasOwn(highSource, 'path'), false);
  const request = {
    low: low.mesh, resolution: res, slots: [0], settings: baseSettings,
    highFile: {path: asset('high'), hash: highSource.hash},
    cageFile: {path: asset('cage'), hash: cageSource.hash},
  };
  const record = await jobs.start(request, {kind: 'advanced', encoding: 'project'});
  assert.deepEqual(Object.keys(record.sets[0].maps), ['tangentNormal', 'projectionErrors']);
  assert.equal(record.diagnostics.sources.high.hash, highSource.hash);
  assert.equal(record.diagnostics.sources.cage.hash, cageSource.hash);
  approximate(pixel(await decodeBakedMap(record, 0, 'tangentNormal'), 16, 4), [128, 70, 242, 255]);
  await assert.rejects(jobs.start({...request, highFile: {...request.highFile, hash: '0'.repeat(64)}}, {kind: 'advanced'}), /BAKE_SOURCE_CHANGED/);
});

test('source picker returns a path-free bounded description and rejects stale revisions and injected file paths', async () => {
  const {createAdvancedBakeSources} = await import('../desktop/main/bake-advanced.mjs');
  let document = {id: 'doc-1', mesh: low.mesh};
  const getProject = () => ({document, revision: 'revision-1'});
  const pending = createAdvancedBakeSources({getProject, selectFile: role => asset(role)});
  const req = {documentId: 'doc-1', role: 'high'};
  const opened = pending.choose(req);
  await assert.rejects(pending.choose(req), /BAKE_BUSY/);
  assert.ok((await opened).positions instanceof Float32Array);
  const description = await pending.describe('doc-1');
  assert.equal(description.high.label, 'advanced-panel_high.obj');
  assert.equal(Object.hasOwn(description.high, 'path'), false);
  const bakeRequest = {documentId: 'doc-1', revision: 'revision-1', mode: 'advanced', resolution: res, slots: [0], settings: baseSettings};
  assert.equal(pending.options(bakeRequest, getProject()).highFile.path, asset('high'));
  assert.throws(() => pending.options({...bakeRequest, highFile: asset('high')}, getProject()), /INVALID_BAKE/);
  assert.throws(() => pending.options({...bakeRequest, revision: 'other'}, getProject()), /BAKE_STALE/);
  assert.equal(await pending.clear(req), true);
  assert.equal(pending.options(bakeRequest, getProject()).highFile, null);
  document = {...document, id: 'doc-2'};
  await assert.rejects(pending.describe('doc-1'), /BAKE_STALE/);
  assert.deepEqual(await pending.describe('doc-2'), {});
});
