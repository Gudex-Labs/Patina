// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

const maxRasterSamples = 40000000;

export function checkBakeAbort(signal) {
  if (signal?.aborted) throw Error('BAKE_CANCELLED');
}

export function validateBakeResolution(resolution) {
  if (!Number.isInteger(resolution) || resolution < 8 || resolution > 4096 || (resolution & (resolution - 1))) {
    throw Error('BAKE_RESOLUTION');
  }
}

export function facetNormal(mesh, triangle, out = [0, 0, 0]) {
  const p = mesh.positions, i = triangle * 9;
  const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
  const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  const length = Math.hypot(x, y, z);
  if (length < 1e-20) return null;
  out[0] = x / length;
  out[1] = y / length;
  out[2] = z / length;
  return out;
}

function topLeft(dx, dy) {
  return dy > 0 || (dy === 0 && dx < 0);
}

function acceptsEdge(value, inclusive) {
  return value > 1e-9 || (value >= -1e-9 && inclusive);
}

// The first triangle wins a true UV overlap. Half-open edges prevent two
// adjacent triangles from claiming the same sample along a common edge.
export function rasterBakeSurface(mesh, slot, resolution, {offsetX = .5, offsetY = .5, signal} = {}) {
  validateBakeResolution(resolution);
  checkBakeAbort(signal);
  if (!Number.isInteger(slot) || slot < 0 || slot >= mesh.slots.length ||
      ![offsetX, offsetY].every(v => Number.isFinite(v) && v >= 0 && v < 1)) throw Error('INVALID_BAKE');
  const count = resolution * resolution;
  const triangleIds = new Int32Array(count).fill(-1);
  const weights = new Float32Array(count * 2);
  const normal = [0, 0, 0];
  let overlaps, coveredTexels = 0, overlapTexels = 0, degenerate = 0, outside = 0, work = 0;
  for (const [face, material] of mesh.triangleSlots.entries()) {
    if (material !== slot) continue;
    if (!(face % 64)) checkBakeAbort(signal);
    const i = face * 6, uv = mesh.uvs;
    const [ax, ay, bx, by, cx, cy] = uv.slice(i, i + 6).map(v => v * resolution);
    const abx = bx - ax, aby = by - ay, acx = cx - ax, acy = cy - ay;
    const determinant = abx * acy - aby * acx;
    if (Math.abs(determinant) < 1e-12 || !facetNormal(mesh, face, normal)) {
      degenerate++;
      continue;
    }
    if (Math.min(ax, ay, bx, by, cx, cy) < 0 || Math.max(ax, ay, bx, by, cx, cy) > resolution) outside++;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - offsetX));
    const x1 = Math.min(resolution - 1, Math.floor(Math.max(ax, bx, cx) - offsetX));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - offsetY));
    const y1 = Math.min(resolution - 1, Math.floor(Math.max(ay, by, cy) - offsetY));
    work += Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
    if (work > maxRasterSamples) throw Error('BAKE_BUDGET');
    const sign = Math.sign(determinant), area = determinant * sign;
    const ab = topLeft(sign * abx, sign * aby), bc = topLeft(sign * (cx - bx), sign * (cy - by));
    const ca = topLeft(-sign * acx, -sign * acy);
    for (let y = y0; y <= y1; y++) {
      if (!(y % 64)) checkBakeAbort(signal);
      const dy = y + offsetY - ay;
      for (let x = x0; x <= x1; x++) {
        const dx = x + offsetX - ax;
        const u = sign * (dx * acy - dy * acx), v = sign * (abx * dy - aby * dx);
        if (!acceptsEdge(u, ca) || !acceptsEdge(v, ab) || !acceptsEdge(area - u - v, bc)) continue;
        const texel = y * resolution + x;
        if (triangleIds[texel] >= 0) {
          overlaps ??= new Uint8Array(count);
          if (!overlaps[texel]) {
            overlaps[texel] = 1;
            overlapTexels++;
          }
          continue;
        }
        coveredTexels++;
        triangleIds[texel] = face;
        weights[texel * 2] = u / area;
        weights[texel * 2 + 1] = v / area;
      }
    }
  }
  return {triangleIds, weights, coveredTexels, overlapTexels, degenerate, outside};
}

export function sampleBakeSurface(mesh, triangle, u, v, output = {position: [0, 0, 0], normal: [0, 0, 0]}) {
  const {positions, normals} = mesh, {position, normal} = output, i = triangle * 9;
  const w = 1 - u - v;
  for (let axis = 0; axis < 3; axis++) {
    const k = i + axis;
    position[axis] = positions[k] * w + positions[k + 3] * u + positions[k + 6] * v;
    normal[axis] = normals[k] * w + normals[k + 3] * u + normals[k + 6] * v;
  }
  const length = Math.hypot(...normal);
  if (length >= 1e-12) {
    for (let axis = 0; axis < 3; axis++) normal[axis] /= length;
  } else if (!facetNormal(mesh, triangle, normal)) {
    normal[0] = 0;
    normal[1] = 0;
    normal[2] = 1;
  }
  return output;
}
