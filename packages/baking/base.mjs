// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {validateMesh} from '../mesh/geometry.mjs';
import {buildRayBvh} from './ray-bvh.mjs';
import {checkBakeAbort, facetNormal, rasterBakeSurface, sampleBakeSurface, validateBakeResolution} from './surface.mjs';
import {padBakeMaps} from './padding.mjs';

export const bakeMapKinds = Object.freeze(['worldNormal', 'position', 'id', 'ao', 'curvature']);
const maxMapBytes = 64 * 1024 * 1024;
const maxRayQueries = 24 * 1024 * 1024;
const maxTriangleTests = 192 * 1024 * 1024;
const byte = value => Math.round(Math.max(0, Math.min(1, value)) * 255);
const pause = () => new Promise(resolve => typeof setImmediate === 'function' ? setImmediate(resolve) : setTimeout(resolve, 0));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function meshBounds(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis], positions[i]);
    max[axis] = Math.max(max[axis], positions[i]);
  }
  return {min, max};
}

function integerBetween(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validateSettings(mesh, resolution, slots, maps, ao, curvature, padding, extent) {
  validateBakeResolution(resolution);
  if (!Array.isArray(slots) || !slots.length || slots.some(slot => !integerBetween(slot, 0, mesh.slots.length - 1)) ||
      new Set(slots).size !== slots.length ||
      !Array.isArray(maps) || !maps.length || maps.some(map => !bakeMapKinds.includes(map)) ||
      new Set(maps).size !== maps.length || !integerBetween(padding, 0, 64)) throw Error('INVALID_BAKE');
  if (slots.length * maps.length * resolution * resolution * 4 > maxMapBytes) throw Error('BAKE_BUDGET');
  const aoSettings = ao === undefined ? {} : ao, curvatureSettings = curvature === undefined ? {} : curvature;
  if (!aoSettings || !curvatureSettings || typeof aoSettings !== 'object' || typeof curvatureSettings !== 'object' ||
      Array.isArray(aoSettings) || Array.isArray(curvatureSettings) ||
      Object.keys(aoSettings).some(key => !['rays', 'maxDistance', 'bias', 'seed'].includes(key)) ||
      Object.keys(curvatureSettings).some(key => key !== 'width')) throw Error('INVALID_BAKE');
  const {
    rays = 16, maxDistance = Math.max(1e-7, extent * .15),
    bias = Math.max(1e-10, extent * 1e-6), seed = 42351
  } = aoSettings;
  const {width = 8} = curvatureSettings;
  if (!integerBetween(rays, 1, 128) || !integerBetween(seed, 0, 0xffffffff) ||
      !Number.isFinite(maxDistance) || maxDistance <= 0 || maxDistance > 1e10 ||
      !Number.isFinite(bias) || bias <= 0 || bias >= maxDistance ||
      !Number.isFinite(width) || width < .5 || width > 64) throw Error('INVALID_BAKE');
  return {resolution, slots: slots.slice(), maps: maps.slice(), ao: {rays, maxDistance, bias, seed}, curvature: {width}, padding};
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}

export function hashBakeMesh(mesh) {
  return sha256(JSON.stringify([mesh.format, mesh.name, mesh.positions, mesh.normals, mesh.uvs, mesh.slots, mesh.triangleSlots,...(mesh.udimTiles?[mesh.udimTiles]:[])]));
}

export function meshMaterialColor(mesh,slot){return mesh.udimTiles?materialColor(mesh.udimTiles[slot].material,0):materialColor(mesh.slots[slot],slot);}
export function materialColor(name, slot) {
  let hash = 2166136261;
  for (const c of slot + ':' + name) hash = Math.imul(hash ^ c.codePointAt(0), 16777619);
  return [0, 8, 16].map(shift => 48 + ((hash >>> shift) & 159));
}

export function curvatureField(mesh, resolution) {
  const count = mesh.triangleSlots.length;
  const bends = new Float32Array(count * 3), heights = new Float32Array(count * 3);
  const normals = Array.from({length: count}, (_, face) => facetNormal(mesh, face));
  const byEdge = new Map();
  for (let face = 0; face < count; face++) {
    if (!normals[face]) continue;
    const uv = mesh.uvs.slice(face * 6, face * 6 + 6);
    const area = Math.abs((uv[2] - uv[0]) * (uv[5] - uv[1]) - (uv[3] - uv[1]) * (uv[4] - uv[0]));
    const world = Array.from({length: 3}, (_, v) => mesh.positions.slice(face * 9 + v * 3, face * 9 + v * 3 + 3));
    for (let edge = 0; edge < 3; edge++) {
      const next = (edge + 1) % 3;
      const length = Math.hypot(uv[next * 2] - uv[edge * 2], uv[next * 2 + 1] - uv[edge * 2 + 1]);
      if (length) heights[face * 3 + edge] = area * resolution / length;
      const a = world[edge], b = world[next], aKey = a.join(','), bKey = b.join(',');
      const key = aKey < bKey ? aKey + '|' + bKey : bKey + '|' + aKey;
      const record = {face, edge, a, b};
      const shared = byEdge.get(key);
      if (shared) shared.push(record);
      else byEdge.set(key, [record]);
    }
  }
  let nonManifoldEdges = 0;
  for (const shared of byEdge.values()) {
    if (shared.length > 2) nonManifoldEdges++;
    if (shared.length !== 2) continue;
    const [a, b] = shared;
    const direction = a.b.map((v, i) => v - a.a[i]);
    const length = Math.hypot(...direction);
    if (!length) continue;
    const [n1, n2] = [normals[a.face], normals[b.face]];
    const angle = Math.atan2(dot(direction, cross(n1, n2)) / length, dot(n1, n2));
    const normalized = Math.max(-1, Math.min(1, angle / (Math.PI * .5)));
    bends[a.face * 3 + a.edge] = normalized;
    bends[b.face * 3 + b.edge] = normalized;
  }
  return {bends, heights, nonManifoldEdges};
}

export function curvatureAt({bends, heights}, face, u, v, width) {
  const i = face * 3;
  const ab = bends[i] * Math.max(0, 1 - v * heights[i] / width);
  const bc = bends[i + 1] * Math.max(0, 1 - (1 - u - v) * heights[i + 1] / width);
  const ca = bends[i + 2] * Math.max(0, 1 - u * heights[i + 2] / width);
  return byte((1 + ab + bc + ca) * .5);
}

function radicalInverse(n) {
  let value = 0, scale = .5;
  while (n) {
    value += (n & 1) * scale;
    n >>>= 1;
    scale *= .5;
  }
  return value;
}

export function hemisphereSamples(rays) {
  return Array.from({length: rays}, (_, i) => {
    const r = (i + .5) / rays, angle = 2 * Math.PI * radicalInverse(i);
    return [Math.sqrt(r) * Math.cos(angle), Math.sqrt(r) * Math.sin(angle), Math.sqrt(1 - r)];
  });
}

export function ambientOcclusion(bvh, samples, settings, position, normal, geometricNormal, face, texel, slot, scratch) {
  const [nx, ny, nz] = normal;
  const tangentLength = Math.hypot(nx, ny);
  const tx = tangentLength > 1e-7 ? -ny / tangentLength : 1;
  const ty = tangentLength > 1e-7 ? nx / tangentLength : 0;
  const bx = -nz * ty, by = nz * tx, bz = nx * ty - ny * tx;
  const {origin, direction, options} = scratch;
  for (let i = 0; i < 3; i++) origin[i] = position[i] + geometricNormal[i] * settings.bias;
  options.ignoreFace = face;

  let hash = Math.imul(texel ^ settings.seed, 0x9e3779b1) ^ Math.imul(slot, 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const phi = ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000 * 2 * Math.PI;
  const cosine = Math.cos(phi), sine = Math.sin(phi);
  let misses = 0;
  for (const [sx, sy, sz] of samples) {
    const a = sx * cosine - sy * sine, b = sx * sine + sy * cosine;
    direction[0] = a * tx + b * bx + sz * nx;
    direction[1] = a * ty + b * by + sz * ny;
    direction[2] = b * bz + sz * nz;
    if (!bvh.trace(origin, direction, options)) misses++;
  }
  return byte(misses / samples.length);
}

function rgb(output, offset, red, green, blue) {
  output[offset] = red;
  output[offset + 1] = green;
  output[offset + 2] = blue;
  output[offset + 3] = 255;
}

export async function bakeMesh({
  mesh: input, resolution = 1024, slots,
  maps = bakeMapKinds, ao, curvature, padding = 8, signal, onProgress
}) {
  checkBakeAbort(signal);
  validateMesh(input);
  const mesh = structuredClone(input);
  const bounds = meshBounds(mesh.positions);
  const scale = bounds.max.map((v, i) => v - bounds.min[i]);
  const selectedSlots = slots === undefined ? mesh.slots.map((_, i) => i) : slots;
  const settings = validateSettings(mesh, resolution, selectedSlots, maps, ao, curvature, padding, Math.hypot(...scale));
  const meshHash = await hashBakeMesh(mesh);
  const bakeHash = await sha256(JSON.stringify([1, meshHash, settings]));
  checkBakeAbort(signal);

  const hasAO = settings.maps.includes('ao');
  const bvh = hasAO ? buildRayBvh(mesh, {signal}) : null;
  const samples = hasAO ? hemisphereSamples(settings.ao.rays) : null;
  const normals = hasAO ? Array.from({length: mesh.triangleSlots.length}, (_, face) => facetNormal(mesh, face)) : null;
  const field = settings.maps.includes('curvature') ? curvatureField(mesh, resolution) : null;
  const count = resolution * resolution, sets = [];
  const total = count * settings.slots.length;
  const sample = {position: [0, 0, 0], normal: [0, 0, 0]};
  const ray = {origin: [0, 0, 0], direction: [0, 0, 0], options: {
    minDistance: settings.ao.bias * .25, maxDistance: settings.ao.maxDistance, ignoreFace: -1,
    budget: {remaining: maxTriangleTests}
  }};
  let rays = 0;
  for (const [index, slot] of settings.slots.entries()) {
    const surface = rasterBakeSurface(mesh, slot, resolution, {signal});
    const {triangleIds, weights, coveredTexels, overlapTexels, degenerate, outside} = surface;
    onProgress?.({phase: 'raster', slot, coveredTexels, finished: index, total: settings.slots.length});
    checkBakeAbort(signal);
    if (hasAO && rays + coveredTexels * samples.length > maxRayQueries) throw Error('BAKE_BUDGET');
    const images = Object.fromEntries(settings.maps.map(map => [map, new Uint8Array(count * 4)]));
    const id = images.id ? meshMaterialColor(mesh,slot) : null;
    const needsSample = images.position || images.worldNormal || images.ao;
    const progressInterval = hasAO ? Math.max(256, Math.floor(16384 / samples.length)) : 16384;
    for (let i = 0; i < count; i++) {
      if (i && i % progressInterval === 0) {
        onProgress?.({phase: 'sample', slot, finished: index * count + i, total, rays});
        await pause();
        checkBakeAbort(signal);
      }
      const face = triangleIds[i];
      if (face < 0) continue;
      const u = weights[i * 2], v = weights[i * 2 + 1], pixel = i * 4;
      const {position, normal} = needsSample ? sampleBakeSurface(mesh, face, u, v, sample) : sample;
      if (images.worldNormal) rgb(images.worldNormal, pixel, byte((normal[0] + 1) * .5),
        byte((normal[1] + 1) * .5), byte((normal[2] + 1) * .5));
      if (images.position) {
        const positionByte = axis => byte(scale[axis] ? (position[axis] - bounds.min[axis]) / scale[axis] : .5);
        rgb(images.position, pixel, positionByte(0), positionByte(1), positionByte(2));
      }
      if (images.id) rgb(images.id, pixel, ...id);
      if (images.ao) {
        const occlusion = ambientOcclusion(bvh, samples, settings.ao, position, normal, normals[face], face, i, slot, ray);
        rgb(images.ao, pixel, occlusion, occlusion, occlusion);
        rays += samples.length;
      }
      if (images.curvature) {
        const curvature = curvatureAt(field, face, u, v, settings.curvature.width);
        rgb(images.curvature, pixel, curvature, curvature, curvature);
      }
    }
    onProgress?.({phase: 'sample', slot, finished: (index + 1) * count, total, rays});
    checkBakeAbort(signal);
    const paddedTexels = await padBakeMaps(images, triangleIds, resolution, settings.padding, {
      signal, onProgress: progress => onProgress?.({phase: 'padding', slot, ...progress})
    });
    sets.push({slot, maps: images, diagnostics: {coveredTexels, overlapTexels, degenerate, outside, paddedTexels}});
  }
  checkBakeAbort(signal);
  return {version: 1, resolution, bounds, settings, meshHash, bakeHash,
    diagnostics: {rayQueries: rays, nonManifoldEdges: field?.nonManifoldEdges ?? 0}, sets};
}
