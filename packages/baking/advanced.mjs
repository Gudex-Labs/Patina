// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createHash} from 'node:crypto';
import {setImmediate as breathe} from 'node:timers/promises';
import {MAX_SLOTS, MAX_TRIANGLES, finite, validateMesh} from '../mesh/geometry.mjs';
import {add, clamp, cross, mul, sub, unit} from '../render/math.mjs';
import {MAX_HIGH_TRIANGLES} from './advanced-import.mjs';
import {makeAdvancedProjection, vertex} from './advanced-projection.mjs';
import {ambientOcclusion, bakeMapKinds, curvatureAt, curvatureField, hashBakeMesh, hemisphereSamples, meshMaterialColor} from './base.mjs';
import {padBakeMaps} from './padding.mjs';
import {buildRayBvh} from './ray-bvh.mjs';
import {checkBakeAbort, facetNormal, rasterBakeSurface, sampleBakeSurface, validateBakeResolution} from './surface.mjs';
import {makeTangentBasis, toTangentNormal} from './tangents.mjs';

export const advancedBakeMapKinds = Object.freeze(['tangentNormal', 'thickness', ...bakeMapKinds]);
export const ADVANCED_MAP_BUDGET = 64 * 1024 * 1024;
const MAX_RASTER_PIXELS = 16 * 1024 * 1024;
const MAX_RAYS = 24 * 1024 * 1024;
const MAX_TRIANGLE_TESTS = 192 * 1024 * 1024;
const MAX_OBJECT_NAMES = 1024;
const normals = new Set(['tangentNormal', 'worldNormal']);
const scalar = new Set(['ao', 'curvature', 'thickness']);
const overlayColors = [
  null,
  [240, 36, 40, 255],    // projection miss
  [252, 147, 24, 255],   // inward or collapsed cage at the sample
  [229, 44, 196, 255],   // no high-poly object matches
  [52, 108, 255, 255],   // unusable low-poly tangent frame
  [255, 235, 54, 255],   // thickness found no exiting surface
];
const errorCode = {miss: 1, insideCage: 2, unmatched: 3, tangent: 4, thickness: 5};
const normalizedByte = value => Math.round(clamp(value, 0, 1) * 255);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const number = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const title = (value, max) => typeof value === 'string' && value.length <= max && !/[\x00-\x1f]/.test(value);
const sampleScratch = () => ({position: [0, 0, 0], normal: [0, 0, 0]});

function strictOptions(value, allowed) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).some(key => !allowed.includes(key))) throw Error('INVALID_BAKE');
}

function assertBakeModel(value, role) {
  const model = value?.mesh ? value : {mesh: value};
  const {mesh, objectNames, triangleObjects} = model;
  if (!mesh || !title(mesh.name, 255) || !mesh.name || !Array.isArray(mesh.triangleSlots) ||
      !Array.isArray(mesh.slots) || !integer(mesh.slots.length, 1, MAX_SLOTS)) throw Error('INVALID_BAKE_MESH');
  const count = mesh.triangleSlots.length;
  if (!integer(count, 1, role === 'high' ? MAX_HIGH_TRIANGLES : MAX_TRIANGLES)) throw Error('BAKE_BUDGET');
  if (role === 'low') validateMesh(mesh);
  if (role !== 'low') {
    for (const [field, components] of [['positions', 9], ['normals', 9], ['uvs', 6]]) {
      if (!Array.isArray(mesh[field]) || mesh[field].length !== count * components || !mesh[field].every(finite)) {
        throw Error('INVALID_BAKE_MESH');
      }
    }
    if (mesh.triangleSlots.some(slot => !integer(slot, 0, mesh.slots.length - 1)) ||
        mesh.slots.some(slot => !title(slot, 120) || !slot)) throw Error('INVALID_BAKE_MESH');
  }
  if (objectNames !== undefined || triangleObjects !== undefined) {
    if (!Array.isArray(objectNames) || !integer(objectNames.length, 1, MAX_OBJECT_NAMES) ||
        objectNames.some(name => !title(name, 255) || !name) || !Array.isArray(triangleObjects) ||
        triangleObjects.length !== count || triangleObjects.some(index => !integer(index, 0, objectNames.length - 1))) {
      throw Error('INVALID_BAKE_MESH');
    }
  }
  return model;
}

export function resolveAdvancedSettings(input, diagonal) {
  strictOptions(input, ['maps', 'mapSettings', 'matchByName', 'lowSuffix', 'highSuffix', 'normalConvention',
    'frontDistance', 'backDistance', 'epsilon', 'backface', 'supersampling', 'padding']);
  const {
    maps = ['tangentNormal', 'thickness'], mapSettings = {}, normalConvention = 'opengl', matchByName = false,
    lowSuffix = '_low', highSuffix = '_high',
    frontDistance = diagonal * .1, backDistance = diagonal * .1, epsilon = Math.max(1e-10, diagonal * 1e-6),
    backface = 'cull', supersampling = 1, padding = 4,
  } = input;
  if (!Array.isArray(maps) || !maps.length || new Set(maps).size !== maps.length ||
      maps.some(kind => !advancedBakeMapKinds.includes(kind)) || !['opengl', 'directx'].includes(normalConvention) ||
      typeof matchByName !== 'boolean' || !title(lowSuffix, 64) || !title(highSuffix, 64)) throw Error('INVALID_BAKE');
  strictOptions(mapSettings, maps);
  const kernels = {};
  for (const kind of maps) {
    const override = Object.hasOwn(mapSettings, kind) ? mapSettings[kind] : {};
    const keys = ['frontDistance', 'backDistance', 'epsilon', 'backface', 'supersampling', 'padding'];
    if (kind === 'ao') keys.push('rays', 'rayDistance', 'seed');
    if (kind === 'thickness') keys.push('rays', 'rayDistance', 'coneDegrees');
    if (kind === 'curvature') keys.push('width');
    strictOptions(override, keys);
    const kernel = {
      frontDistance, backDistance, epsilon, backface, supersampling, padding,
      ...(kind === 'ao' ? {rays: 16, rayDistance: diagonal * .15, seed: 42351} : {}),
      ...(kind === 'thickness' ? {rays: 1, rayDistance: diagonal, coneDegrees: 25} : {}),
      ...(kind === 'curvature' ? {width: 8} : {}),
      ...override,
    };
    if (!number(kernel.frontDistance, 0, 1e10) || !number(kernel.backDistance, 0, 1e10) ||
        !number(kernel.epsilon, 1e-12, 1e6) || !['allow', 'cull', 'only'].includes(kernel.backface) ||
        ![1, 2, 4].includes(kernel.supersampling) || !integer(kernel.padding, 0, 64)) throw Error('INVALID_BAKE');
    if (kind === 'ao' || kind === 'thickness') {
      if (!integer(kernel.rays, 1, 64) || !number(kernel.rayDistance, kernel.epsilon * 2, 1e10)) throw Error('INVALID_BAKE');
    }
    if (kind === 'ao' && !integer(kernel.seed, 0, 0xffffffff)) throw Error('INVALID_BAKE');
    if (kind === 'thickness' && !number(kernel.coneDegrees, 0, 75)) throw Error('INVALID_BAKE');
    if (kind === 'curvature' && !number(kernel.width, .5, 64)) throw Error('INVALID_BAKE');
    kernels[kind] = kernel;
  }
  return {maps: maps.slice(), mapSettings: kernels, matchByName, lowSuffix, highSuffix, normalConvention};
}

function projectionGroups(settings) {
  const groups = new Map();
  for (const map of settings.maps) {
    const projection = settings.mapSettings[map];
    const key = [projection.supersampling, projection.frontDistance, projection.backDistance, projection.epsilon, projection.backface].join('/');
    if (!groups.has(key)) groups.set(key, {projection, maps: []});
    groups.get(key).maps.push(map);
  }
  return [...groups.values()];
}

function coordinateBounds(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis], positions[i]);
    max[axis] = Math.max(max[axis], positions[i]);
  }
  return {min, max};
}

function makeCurvature(mesh, resolution, footprint) {
  const field = curvatureField(mesh, resolution);
  // Geometry-only high meshes do not have a UV metric for the edge falloff.
  // Estimate one pixel as one resolution-scaled source bounding-box diagonal.
  for (let face = 0; face < mesh.triangleSlots.length; face++) {
    const a = vertex(mesh.positions, face, 0), b = vertex(mesh.positions, face, 1), c = vertex(mesh.positions, face, 2);
    const doubledArea = Math.hypot(...cross(sub(b, a), sub(c, a)));
    const vertices = [a, b, c];
    for (let edge = 0; edge < 3; edge++) {
      const index = face * 3 + edge;
      if (field.heights[index]) continue;
      const length = Math.hypot(...sub(vertices[edge], vertices[(edge + 1) % 3]));
      if (length) field.heights[index] = doubledArea / length / footprint;
    }
  }
  return field;
}

function thicknessDirections(rays, degrees) {
  if (rays === 1) return [[0, 0, 1]];
  const cone = degrees * Math.PI / 180;
  return Array.from({length: rays}, (_, ray) => {
    const phase = ray * Math.PI * (3 - Math.sqrt(5));
    const theta = Math.sqrt((ray + .5) / rays) * cone;
    return [Math.cos(phase) * Math.sin(theta), Math.sin(phase) * Math.sin(theta), Math.cos(theta)];
  });
}

function thicknessAt(index, samples, settings, cast, point, geometric, face) {
  const inward = mul(geometric, -1);
  const tangent = unit(cross(Math.abs(inward[2]) > .9 ? [0, 1, 0] : [0, 0, 1], inward));
  const bitangent = cross(inward, tangent);
  const origin = add(point, mul(inward, settings.epsilon));
  const limits = {minDistance: settings.epsilon, maxDistance: settings.rayDistance - settings.epsilon, ignoreFace: face, backface: 'only'};
  let length = 0, hits = 0;
  for (const [x, y, z] of samples) {
    const direction = inward.map((value, axis) => x * tangent[axis] + y * bitangent[axis] + z * value);
    const hit = cast(index, origin, direction, limits);
    if (!hit) continue;
    length += hit.distance + settings.epsilon;
    hits++;
  }
  return hits ? clamp(length / hits / settings.rayDistance, 0, 1) : null;
}

function mapValue(kind, sample, context) {
  const {source, settings, sourceBounds, tangents, ao, thickness, curvature, index, cast} = context;
  const {face, u, v, hit, lowNormal, highPoint, geometric, pixel, slot} = sample;
  const {position, normal} = highPoint;
  const kernel = settings.mapSettings[kind];
  switch (kind) {
    case 'tangentNormal': {
      const frame = tangents.at(face, u, v, lowNormal);
      return frame ? toTangentNormal(normal, frame, settings.normalConvention) : 'tangent';
    }
    case 'worldNormal':
      return normal;
    case 'position':
      return position.map((value, axis) => {
        const extent = sourceBounds.max[axis] - sourceBounds.min[axis];
        return extent ? (value - sourceBounds.min[axis]) / extent : .5;
      });
    case 'id': {
      const material = source.triangleSlots[hit.triangle];
      return meshMaterialColor(source,material).map(value => value / 255);
    }
    case 'curvature':
      return curvatureAt(curvature, hit.triangle, hit.u, hit.v, kernel.width) / 255;
    case 'ao':
      return ambientOcclusion(ao.index, ao.samples,
        ao.settings, position, normal, geometric, hit.triangle, pixel, slot, ao.scratch) / 255;
    case 'thickness':
      return thicknessAt(index, thickness, kernel, cast, position, geometric, hit.triangle) ?? 'thickness';
  }
}

function storeSamples(map, pixel, value) {
  map.counts[pixel]++;
  if (map.channels === 1) map.sums[pixel] += value;
  else {
    const p = pixel * 3;
    for (let axis = 0; axis < 3; axis++) map.sums[p + axis] += value[axis];
  }
}

function finishMap(kind, map) {
  const mapBytes = new Uint8Array(map.counts.length * 4);
  for (let pixel = 0; pixel < map.counts.length; pixel++) {
    const count = map.counts[pixel];
    if (!count) continue;
    const p = pixel * 4;
    if (map.channels === 1) {
      const shade = normalizedByte(map.sums[pixel] / count);
      mapBytes.fill(shade, p, p + 3);
    } else if (normals.has(kind)) {
      const raw = map.sums.subarray(pixel * 3, pixel * 3 + 3);
      const normal = Math.hypot(...raw) > 1e-12 ? unit(raw) : [0, 0, 1];
      for (let axis = 0; axis < 3; axis++) mapBytes[p + axis] = normalizedByte(normal[axis] * .5 + .5);
    } else {
      for (let axis = 0; axis < 3; axis++) mapBytes[p + axis] = normalizedByte(map.sums[pixel * 3 + axis] / count);
    }
    mapBytes[p + 3] = 255;
  }
  return mapBytes;
}

async function bakeSet(slot, low, resolution, groups, projection, context, job) {
  const size = resolution ** 2;
  const maps = {};
  const occupied = new Int32Array(size).fill(-1);
  const overlay = new Uint8Array(size);
  const diagnostics = {coveredTexels: 0, overlapTexels: 0, paddedTexels: 0, missingRaySamples: 0,
    insideCageSamples: 0, unmatchedSamples: 0, invalidTangentSamples: 0, openThicknessSamples: 0, degenerate: 0, outside: 0, samples: 0};
  const counters = {miss: 'missingRaySamples', insideCage: 'insideCageSamples', unmatched: 'unmatchedSamples',
    tangent: 'invalidTangentSamples', thickness: 'openThicknessSamples'};
  function report(pixel, error) {
    diagnostics[counters[error]]++;
    overlay[pixel] = Math.max(overlay[pixel], errorCode[error]);
  }
  const lowPoint = sampleScratch(), highPoint = sampleScratch(), facet = [0, 0, 0];
  let done = 0;
  const total = groups.reduce((sum, group) => sum + group.projection.supersampling ** 2 * size, 0);
  for (const group of groups) {
    const buffers = {};
    for (const kind of group.maps) {
      const channels = scalar.has(kind) ? 1 : 3;
      buffers[kind] = {channels, counts: new Uint8Array(size), sums: new Float32Array(size * channels)};
    }
    const n = group.projection.supersampling;
    for (let sy = 0; sy < n; sy++) {
      for (let sx = 0; sx < n; sx++) {
        await breathe();
        checkBakeAbort(job.signal);
        const uv = rasterBakeSurface(low, slot, resolution, {
          offsetX: (sx + .5) / n, offsetY: (sy + .5) / n, signal: job.signal,
        });
        diagnostics.overlapTexels = Math.max(diagnostics.overlapTexels, uv.overlapTexels);
        diagnostics.degenerate = Math.max(diagnostics.degenerate, uv.degenerate);
        diagnostics.outside = Math.max(diagnostics.outside, uv.outside);
        for (let pixel = 0; pixel < size; pixel++) {
          if ((pixel & 4095) === 0) {
            job.onProgress?.({phase: 'samples', slot, done: done + pixel, total});
            await breathe();
            checkBakeAbort(job.signal);
          }
          const face = uv.triangleIds[pixel];
          if (face < 0) continue;
          diagnostics.samples++;
          if (occupied[pixel] < 0) {
            diagnostics.coveredTexels++;
            occupied[pixel] = face;
          }
          const u = uv.weights[pixel * 2], v = uv.weights[pixel * 2 + 1];
          sampleBakeSurface(low, face, u, v, lowPoint);
          const hit = projection.trace(face, u, v, lowPoint.position, lowPoint.normal, group.projection);
          if (typeof hit === 'string') {
            report(pixel, hit);
            continue;
          }
          sampleBakeSurface(context.source, hit.triangle, hit.u, hit.v, highPoint);
          const geometric = facetNormal(context.source, hit.triangle, facet) ?? highPoint.normal;
          const sample = {face, u, v, hit, lowNormal: lowPoint.normal, highPoint, geometric, pixel, slot};
          for (const kind of group.maps) {
            const value = mapValue(kind, sample, context);
            if (typeof value === 'string') report(pixel, value);
            else storeSamples(buffers[kind], pixel, value);
          }
        }
        done += size;
      }
    }
    for (const [kind, map] of Object.entries(buffers)) {
      const image = finishMap(kind, map);
      maps[kind] = image;
      diagnostics.paddedTexels = Math.max(diagnostics.paddedTexels, await padBakeMaps({image}, occupied, resolution,
        context.settings.mapSettings[kind].padding, {
          signal: job.signal, sourceMask: map.counts,
          onProgress: detail => job.onProgress?.({phase: 'padding', slot, kind, ...detail}),
        }));
    }
  }
  job.onProgress?.({phase: 'samples', slot, done: total, total});
  const projectionErrors = new Uint8Array(size * 4);
  for (let pixel = 0; pixel < size; pixel++) {
    if (overlay[pixel]) projectionErrors.set(overlayColors[overlay[pixel]], pixel * 4);
  }
  return {slot, maps, projectionErrors, diagnostics};
}

/**
 * Bake optional high-poly detail to the low-poly UV layout. All maps are
 * unpremultiplied RGBA8, in bottom-to-top row order. Alpha distinguishes
 * valid surface samples/padding from misses and unoccupied texels.
 */
export async function bakeAdvanced({low: lowInput, high: highInput, cage: cageInput, resolution, slots, settings: input = {}}, job = {}) {
  checkBakeAbort(job.signal);
  validateBakeResolution(resolution);
  const low = assertBakeModel(lowInput, 'low');
  const high = highInput ? assertBakeModel(highInput, 'high') : null;
  const cage = cageInput ? assertBakeModel(cageInput, 'cage') : null;
  if (cage && !high) throw Error('INVALID_BAKE_CAGE');
  const source = high?.mesh ?? low.mesh;
  const selected = slots ?? low.mesh.slots.map((_, slot) => slot);
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length ||
      selected.some(slot => !integer(slot, 0, low.mesh.slots.length - 1))) throw Error('INVALID_BAKE');
  const lowBounds = coordinateBounds(low.mesh.positions);
  const sourceBounds = coordinateBounds(source.positions);
  const diagonal = Math.max(1e-6, Math.hypot(...sub(lowBounds.max, lowBounds.min)));
  const settings = resolveAdvancedSettings(input, diagonal);
  const groups = projectionGroups(settings);
  const pixels = selected.length * resolution ** 2;
  const rasterBudget = pixels * groups.reduce((sum, {projection}) => sum + projection.supersampling ** 2, 0);
  const rayBudget = pixels * settings.maps.filter(kind => ['ao', 'thickness'].includes(kind))
    .reduce((sum, kind) => sum + settings.mapSettings[kind].rays * settings.mapSettings[kind].supersampling ** 2, 0) + (high ? rasterBudget : 0);
  if (pixels * (settings.maps.length + 1) * 4 > ADVANCED_MAP_BUDGET || rasterBudget > MAX_RASTER_PIXELS ||
      rayBudget > MAX_RAYS) throw Error('BAKE_BUDGET');
  job.onProgress?.({phase: 'prepare', done: 0, total: 1});
  await breathe();
  checkBakeAbort(job.signal);
  let rayQueries = 0;
  const triangleBudget = {remaining: MAX_TRIANGLE_TESTS};
  function cast(index, origin, direction, limits) {
    if (++rayQueries > rayBudget) throw Error('BAKE_WORK_LIMIT');
    return index.trace(origin, direction, {...limits, budget: triangleBudget});
  }
  const projection = makeAdvancedProjection({low, high, cage, settings, cast, signal: job.signal});
  const context = {source, sourceBounds, settings, cast};
  if (settings.maps.includes('tangentNormal')) context.tangents = makeTangentBasis(low.mesh);
  if (settings.maps.includes('curvature')) {
    const footprint = Math.max(Math.hypot(...sub(sourceBounds.max, sourceBounds.min)) / resolution, 1e-12);
    context.curvature = makeCurvature(source, resolution, footprint);
  }
  if (settings.maps.includes('thickness') || settings.maps.includes('ao')) context.index = buildRayBvh(source, {signal: job.signal});
  if (settings.maps.includes('thickness')) {
    const {rays, coneDegrees} = settings.mapSettings.thickness;
    context.thickness = thicknessDirections(rays, coneDegrees);
  }
  if (settings.maps.includes('ao')) {
    const kernel = settings.mapSettings.ao;
    context.ao = {
      samples: hemisphereSamples(kernel.rays), settings: {bias: kernel.epsilon, seed: kernel.seed},
      index: {trace: (origin, direction, options) => cast(context.index, origin, direction, options)},
      scratch: {origin: [0, 0, 0], direction: [0, 0, 0], options: {minDistance: kernel.epsilon, maxDistance: kernel.rayDistance, ignoreFace: -1}},
    };
  }
  job.onProgress?.({phase: 'prepare', done: 1, total: 1});
  const sets = [];
  for (const slot of selected) sets.push(await bakeSet(slot, low.mesh, resolution, groups, projection, context, job));
  checkBakeAbort(job.signal);
  const meshHash = await hashBakeMesh(low.mesh);
  const highHash = high ? await hashBakeMesh(high.mesh) : null;
  const cageHash = cage ? await hashBakeMesh(cage.mesh) : null;
  const bakeHash = hash([meshHash, highHash, cageHash, low.objectNames, low.triangleObjects,
    high?.objectNames, high?.triangleObjects, resolution, selected, settings]);
  checkBakeAbort(job.signal);
  return {
    version: 1, backend: 'cpu-bvh', resolution, bounds: sourceBounds, settings, meshHash, highHash, cageHash, bakeHash, sets,
    diagnostics: {rayQueries, triangleTests: MAX_TRIANGLE_TESTS - triangleBudget.remaining,
      unmatchedObjects: projection.unmatched, nonManifoldEdges: context.curvature?.nonManifoldEdges ?? 0},
  };
}
