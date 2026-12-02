// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {bakeMesh} from '../packages/baking/base.mjs';
import {rasterBakeSurface, sampleBakeSurface} from '../packages/baking/surface.mjs';
import {builder} from '../packages/mesh/geometry.mjs';
import {importMesh} from '../packages/mesh/import.mjs';

const resolution = 32;
const pixel = (image, x, y) => [...image.slice((y * resolution + x) * 4, (y * resolution + x) * 4 + 4)];

function addPlane(mesh, z, key, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
  const vertices = [[0, 0, z], [1, 0, z], [1, 1, z], [0, 1, z]];
  for (const indices of [[0, 1, 2], [0, 2, 3]]) {
    mesh.triangle(indices.map(i => vertices[i]), indices.map(i => uv[i]), null, key, key);
  }
}

function plane(occluder = false) {
  const mesh = builder('Plane', 'obj');
  addPlane(mesh, 0, 'Floor');
  if (occluder) addPlane(mesh, .12, 'Ceiling');
  return mesh.finish();
}

function wedge(height) {
  const mesh = builder('Wedge', 'obj');
  mesh.triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[.1, .1], [.45, .1], [.1, .45]], null, 0, 'Top');
  mesh.triangle([[1, 0, 0], [0, 0, 0], [0, 0, height]], [[.55, .55], [.9, .55], [.55, .9]], null, 1, 'Side');
  return mesh.finish();
}

test('half-open UV raster fills a plane without shared-edge overlaps and interpolates world coordinates', async () => {
  const mesh = plane(), surface = rasterBakeSurface(mesh, 0, resolution);
  assert.equal(surface.coveredTexels, resolution ** 2);
  assert.equal(surface.overlapTexels, 0);
  const idx = 5 * resolution + 9;
  const {position, normal} = sampleBakeSurface(mesh, surface.triangleIds[idx], ...surface.weights.slice(idx * 2, idx * 2 + 2));
  assert.deepEqual(position, [9.5 / resolution, 5.5 / resolution, 0]);
  assert.deepEqual(normal, [0, 0, 1]);

  const result = await bakeMesh({mesh, resolution, padding: 0, ao: {rays: 8, maxDistance: 1}});
  const {worldNormal, position: positionMap, ao, curvature} = result.sets[0].maps;
  assert.deepEqual(pixel(worldNormal, 9, 5), [128, 128, 255, 255]);
  assert.deepEqual(pixel(positionMap, 9, 5), [76, 44, 128, 255]);
  assert.deepEqual(pixel(ao, 9, 5), [255, 255, 255, 255]);
  assert.deepEqual(pixel(curvature, 9, 5), [128, 128, 128, 255]);
  assert.equal(result.diagnostics.rayQueries, 8 * resolution ** 2);
});

test('AO rays hit geometry in unselected texture sets and honor actual world ray distance', async () => {
  const mesh = plane(true);
  const common = {mesh, resolution, slots: [0], maps: ['ao'], padding: 0};
  const near = await bakeMesh({...common, ao: {rays: 32, maxDistance: .1, seed: 42}});
  const far = await bakeMesh({...common, ao: {rays: 32, maxDistance: .75, seed: 42}});
  const repeat = await bakeMesh({...common, ao: {rays: 32, maxDistance: .75, seed: 42}});
  assert.equal(pixel(near.sets[0].maps.ao, 16, 16)[0], 255);
  assert.ok(pixel(far.sets[0].maps.ao, 16, 16)[0] < 70);
  assert.deepEqual(far.sets[0].maps.ao, repeat.sets[0].maps.ao);
  assert.equal(far.meshHash, near.meshHash);
  assert.equal(far.bakeHash, repeat.bakeHash);
  assert.notEqual(far.bakeHash, near.bakeHash);
});

test('curvature uses signed geometric dihedral bends across split UV islands and texture sets', async () => {
  const options = {resolution, maps: ['curvature'], slots: [0], padding: 0, curvature: {width: 4}};
  const convex = await bakeMesh({...options, mesh: wedge(-1)});
  const concave = await bakeMesh({...options, mesh: wedge(1)});
  assert.ok(pixel(convex.sets[0].maps.curvature, 6, 3)[0] > 210);
  assert.ok(pixel(concave.sets[0].maps.curvature, 6, 3)[0] < 50);
  assert.equal(pixel(convex.sets[0].maps.curvature, 4, 9)[0], 128);
  assert.equal(pixel(concave.sets[0].maps.curvature, 4, 9)[0], 128);
});

test('UV overlaps preserve first draw ownership and padding leaves source texels intact', async () => {
  const draft = builder('Overlap', 'obj');
  const uv = [[.25, .25], [.75, .25], [.75, .75], [.25, .75]];
  addPlane(draft, 0, 'Merged', uv);
  addPlane(draft, 1, 'Merged', uv);
  const mesh = draft.finish();
  const source = await bakeMesh({mesh, maps: ['position', 'id'], resolution, padding: 0});
  const padded = await bakeMesh({mesh, maps: ['position', 'id'], resolution, padding: 2});
  const original = source.sets[0], dilated = padded.sets[0];
  assert.equal(original.diagnostics.coveredTexels, 256);
  assert.equal(original.diagnostics.overlapTexels, 256);
  assert.equal(original.diagnostics.paddedTexels, 0);
  assert.equal(pixel(original.maps.position, 11, 11)[2], 0);
  assert.ok(dilated.diagnostics.paddedTexels > 0);
  assert.deepEqual(pixel(original.maps.position, 11, 11), pixel(dilated.maps.position, 11, 11));
  assert.deepEqual(pixel(dilated.maps.position, 6, 11), pixel(original.maps.position, 8, 11));
  assert.equal(pixel(dilated.maps.position, 5, 11)[3], 0);
});

test('starter cube bakes actual signed world normals and stable distinct material IDs per texture set', async () => {
  const fixture = fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj', import.meta.url));
  const {mesh} = await importMesh(fixture);
  const result = await bakeMesh({mesh, maps: ['worldNormal', 'id'], resolution, padding: 0});
  const repeat = await bakeMesh({mesh, slots: [1], maps: ['id'], resolution, padding: 0});
  assert.equal(result.sets.length, 2);
  const getColors = map => {
    const colors = new Set();
    for (let i = 0; i < map.length; i += 4) if (map[i + 3]) colors.add(map.slice(i, i + 3).join(','));
    return [...colors];
  };
  const normals = result.sets.flatMap(set => getColors(set.maps.worldNormal));
  for (const expected of ['255,128,128', '0,128,128', '128,255,128', '128,0,128', '128,128,255', '128,128,0']) {
    assert.ok(normals.includes(expected), expected);
  }
  const [first, second] = result.sets.map(set => getColors(set.maps.id));
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.notDeepEqual(first, second);
  assert.deepEqual(repeat.sets[0].maps.id, result.sets[1].maps.id);
});

test('a UV sphere bakes smoothly interpolated outward direction with a closed seam', async () => {
  const mesh = builder('Sphere', 'obj');
  function vertex(u, v) {
    const phi = (u % 1) * 2 * Math.PI;
    const theta = v * Math.PI, circle = Math.sin(theta);
    return [Math.sin(phi) * circle, Math.cos(theta), Math.cos(phi) * circle];
  }
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 16; x++) {
      const uv = [[x / 16, y / 8], [x / 16, (y + 1) / 8], [(x + 1) / 16, (y + 1) / 8], [(x + 1) / 16, y / 8]];
      const normals = uv.map(([u, v]) => vertex(u, v));
      for (const indices of [[0, 1, 2], [0, 2, 3]]) {
        mesh.triangle(indices.map(i => normals[i]), indices.map(i => uv[i]), indices.map(i => normals[i]), 0, 'Sphere');
      }
    }
  }
  const result = await bakeMesh({mesh: mesh.finish(), maps: ['worldNormal'], resolution, padding: 0});
  const normal = result.sets[0].maps.worldNormal;
  const left = pixel(normal, 0, 15), right = pixel(normal, 31, 15);
  assert.ok(left[0] > 128 && right[0] < 128, {left, right});
  assert.ok(left[2] > 245 && right[2] > 245 && left[3] === 255 && right[3] === 255);
  assert.ok(pixel(normal, 16, 15)[2] < 10);
});

test('bake cancellation returns no partial result and memory budget rejects an oversized request', async () => {
  const controller = new AbortController();
  const phases = [];
  await assert.rejects(bakeMesh({
    mesh: plane(), resolution: 64, maps: ['ao'], signal: controller.signal,
    onProgress: ({phase}) => {
      phases.push(phase);
      if (phase === 'sample') controller.abort();
    }
  }), /BAKE_CANCELLED/);
  assert.deepEqual(phases, ['raster', 'sample']);
  await assert.rejects(bakeMesh({mesh: plane(true), resolution: 2048}), /BAKE_BUDGET/);
  await assert.rejects(bakeMesh({mesh: plane(), resolution: 300}), /BAKE_RESOLUTION/);
});

test('worker allows one job, cancels during real progress and transfers complete output after restart', async () => {
  const {createBakeJobs} = await import('../packages/baking/jobs.mjs');
  const jobs = createBakeJobs({timeoutMs: 10000});
  const request = {mesh: plane(), resolution: 64, maps: ['worldNormal', 'ao'], ao: {rays: 8}};
  const cancelled = jobs.start(request, {onProgress: ({phase}) => {
    if (phase === 'sample') assert.equal(jobs.cancel(), true);
  }});
  assert.equal(jobs.running, true);
  await assert.rejects(jobs.start(request), /BAKE_BUSY/);
  await assert.rejects(cancelled, /BAKE_CANCELLED/);
  assert.equal(jobs.running, false);
  assert.equal(jobs.cancel(), false);

  const result = await jobs.start({...request, resolution: 32});
  assert.equal(jobs.running, false);
  const image = result.sets[0].maps.worldNormal;
  assert.ok(image instanceof Uint8Array);
  assert.equal(image.byteLength, 32 ** 2 * 4);
  assert.deepEqual(pixel(image, 9, 5), [128, 128, 255, 255]);
});
