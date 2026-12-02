// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {PAINT_TILE,encodeMask, MAX_PAINT_RES, projectSurface} from './brush.mjs';

const modes = ['triangle', 'mesh', 'island', 'material'];
const projectionCache = new WeakMap();
const connectivityCache = new WeakMap();
const edgeEpsilon = 1e-8;
const maxRasterSamples = 40000000;

function uvTriangle(mesh, face, scale = 1) {
  const offset = face * 6;
  return [
    [mesh.uvs[offset] * scale, mesh.uvs[offset + 1] * scale],
    [mesh.uvs[offset + 2] * scale, mesh.uvs[offset + 3] * scale],
    [mesh.uvs[offset + 4] * scale, mesh.uvs[offset + 5] * scale]
  ];
}

function barycentric([[x, y], [bx, by], [cx, cy]]) {
  const abx = bx - x, aby = by - y, acx = cx - x, acy = cy - y;
  const area = abx * acy - aby * acx;
  if (Math.abs(area) < 1e-12) return null;
  return {x, y, du: acy / area, dv: -aby / area, eu: -acx / area, ev: abx / area};
}

function contains({x, y, du, dv, eu, ev}, px, py) {
  const u = (px - x) * du + (py - y) * eu, v = (px - x) * dv + (py - y) * ev;
  return u >= -edgeEpsilon && v >= -edgeEpsilon && u + v <= 1 + edgeEpsilon;
}

function uvHit(mesh, slot, x, y, rect) {
  if (!rect || ![rect.x, rect.y, rect.s].every(Number.isFinite) || rect.s <= 0) {
    throw Error('INVALID_STROKE');
  }
  const u = (x - rect.x) / rect.s, v = 1 - (y - rect.y) / rect.s;
  if (u < 0 || u >= 1 || v <= 0 || v > 1) return -1;
  for (let face = 0; face < mesh.triangleSlots.length; face++) {
    if (mesh.triangleSlots[face] !== slot) continue;
    const bounds = barycentric(uvTriangle(mesh, face));
    if (bounds && contains(bounds, u, v)) return face;
  }
  return -1;
}

function screenProjection(mesh, slot, state, width, height) {
  if (!state || ![state.yaw, state.pitch, state.distance, ...state.target ?? []].every(Number.isFinite) ||
      state.distance <= 0 || state.target?.length !== 3) throw Error('INVALID_STROKE');
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const key = JSON.stringify([slot, state, w, h, width / height]);
  let cached = projectionCache.get(mesh);
  if (cached?.key !== key) {
    // The picker consumes the screen depth owners. A one-texel UV map keeps
    // the shared projection helper bounded without duplicating its clipping.
    const surface = projectSurface(mesh, slot, state, w, h, 1, state.isolate, undefined, width / height);
    const visible = new Set();
    for (const owner of surface.owners) if (surface.front.has(owner)) visible.add(owner);
    cached = {key, surface, visible};
    projectionCache.set(mesh, cached);
  }
  return cached;
}

function componentIndex(mesh, mode) {
  let indexes = connectivityCache.get(mesh);
  if (!indexes) connectivityCache.set(mesh, indexes = new Map());
  if (indexes.has(mode)) return indexes.get(mode);
  const count = mesh.triangleSlots.length;
  const parents = Int32Array.from({length: count}, (_, i) => i);
  const edges = new Map();
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }

  for (let face = 0; face < count; face++) {
    const vertices = [];
    for (let vertex = 0; vertex < 3; vertex++) {
      const pos = face * 9 + vertex * 3, uv = face * 6 + vertex * 2;
      const xyz = mesh.positions.slice(pos, pos + 3).join(',');
      vertices.push(mode === 'island' ? xyz + ':' + mesh.uvs.slice(uv, uv + 2).join(',') : xyz);
    }
    const prefix = mode === 'island' ? mesh.triangleSlots[face] + ':' : '';
    for (let i = 0; i < 3; i++) {
      const a = vertices[i], b = vertices[(i + 1) % 3];
      const key = prefix + (a < b ? a + '|' + b : b + '|' + a);
      const neighbor = edges.get(key);
      if (neighbor === undefined) edges.set(key, face);
      else parents[root(face)] = root(neighbor);
    }
  }

  const index = Int32Array.from(parents, (_, i) => root(i));
  indexes.set(mode, index);
  return index;
}

function rasterFace(mask, uv, res, work) {
  const mapping = barycentric(uv);
  if (!mapping) return work;
  const [[ax, ay], [bx, by], [cx, cy]] = uv;
  const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5));
  const x1 = Math.min(res - 1, Math.floor(Math.max(ax, bx, cx) - .5));
  const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5));
  const y1 = Math.min(res - 1, Math.floor(Math.max(ay, by, cy) - .5));
  work += Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
  if (work > maxRasterSamples) throw Error('BRUSH_LIMIT');
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (contains(mapping, x + .5, y + .5)) mask[y * res + x] = 1;
    }
  }
  return work;
}

// Returns bottom-left-origin, single-channel UV runs accepted by brush strokes.
export function polygonFill({mesh, slot, mode, view, x, y, width, height, res, state, uvRect, visibility = 'all'}) {
  if (![256, 512, 1024, 2048, MAX_PAINT_RES].includes(res)) throw Error('BRUSH_RESOLUTION');
  if (!mesh || !Number.isInteger(slot) || slot < 0 || !modes.includes(mode) ||
      !['3d', 'uv'].includes(view) || !['all', 'visible'].includes(visibility) ||
      ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw Error('INVALID_STROKE');
  if (x < 0 || x >= width || y < 0 || y >= height) return [];

  let seed, visible = null;
  if (view === 'uv') {
    seed = uvHit(mesh, slot, x, y, uvRect);
  } else {
    const projection = screenProjection(mesh, slot, state, width, height);
    const {w, h, owners, front} = projection.surface;
    seed = owners[Math.floor(y * h / height) * w + Math.floor(x * w / width)];
    if (!front.has(seed)) return [];
    if (visibility === 'visible') visible = projection.visible;
  }
  if (seed < 0 || mesh.triangleSlots[seed] !== slot) return [];

  const components = mode === 'mesh' || mode === 'island' ? componentIndex(mesh, mode) : null;
  const mask = new Uint8Array(res * res);
  let work = 0;
  for (let face = 0; face < mesh.triangleSlots.length; face++) {
    if (mesh.triangleSlots[face] !== slot || (visible && !visible.has(face))) continue;
    if (mode === 'triangle' && face !== seed) continue;
    if (components && components[face] !== components[seed]) continue;
    work = rasterFace(mask, uvTriangle(mesh, face, res), res, work);
  }
  return encodeMask(mask);
}

export function polygonCoverage(runs,res) {
  const tiles=new Map(),size=PAINT_TILE,columns=res/size;
  for(let i=0;i<runs.length;i+=3) {
    let position=runs[i],remaining=runs[i+1];
    while(remaining) {
      const x=position%res,y=Math.floor(position/res);
      const key=Math.floor(y/size)*columns+Math.floor(x/size);
      let tile=tiles.get(key);
      if(!tile) tiles.set(key,tile=new Uint8Array(size*size));
      const offset=(y%size)*size+x%size,length=Math.min(remaining,size-x%size);
      tile.fill(runs[i+2],offset,offset+length);
      position+=length;
      remaining-=length;
    }
  }
  return {tiles,dirty:new Set(tiles.keys()),append(){},quantize:value=>value,runs:()=>runs};
}
