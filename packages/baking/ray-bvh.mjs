// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

const LEAF_FACES = 8;
const ALL = 'allow';
const FRONT = 'cull';
const BACK = 'only';
const abort = signal => {
  if (signal?.aborted) throw signal.reason ?? Error('BAKE_CANCELLED');
};

function slabNear(bounds, origin, inverseDirection, near, far) {
  for (let axis = 0; axis < 3; axis++) {
    const inverse = inverseDirection[axis];
    if (!Number.isFinite(inverse)) {
      if (origin[axis] < bounds[axis] || origin[axis] > bounds[axis + 3]) return Infinity;
      continue;
    }
    const a = (bounds[axis] - origin[axis]) * inverse;
    const b = (bounds[axis + 3] - origin[axis]) * inverse;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

function triangleHit(mesh, triangle, origin, direction, near, far, faces, tolerance) {
  const positions = mesh.positions;
  const p = triangle * 9;
  const ax = positions[p], ay = positions[p + 1], az = positions[p + 2];
  const e1x = positions[p + 3] - ax, e1y = positions[p + 4] - ay, e1z = positions[p + 5] - az;
  const e2x = positions[p + 6] - ax, e2y = positions[p + 7] - ay, e2z = positions[p + 8] - az;
  const px = direction[1] * e2z - direction[2] * e2y;
  const py = direction[2] * e2x - direction[0] * e2z;
  const pz = direction[0] * e2y - direction[1] * e2x;
  const determinant = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(determinant) <= tolerance ||
      (faces === FRONT && determinant < 0) || (faces === BACK && determinant > 0)) return null;
  const inverse = 1 / determinant;
  const tx = origin[0] - ax, ty = origin[1] - ay, tz = origin[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inverse;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (direction[0] * qx + direction[1] * qy + direction[2] * qz) * inverse;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const distance = (e2x * qx + e2y * qy + e2z * qz) * inverse;
  if (distance < near || distance > far) return null;
  return {distance, triangle, u, v};
}

/**
 * CPU BVH for canonical triangle soup. Backface options refer to source
 * triangle winding, regardless of per-vertex shading normals.
 */
export function buildRayBvh(mesh, {triangleIds, signal} = {}) {
  const count = mesh.positions.length / 9;
  if (!Number.isSafeInteger(count) || !count) throw Error('INVALID_BAKE_MESH');
  abort(signal);
  const faces = triangleIds === undefined ? null : Uint32Array.from(triangleIds, triangle => {
    if (!Number.isInteger(triangle) || triangle < 0 || triangle >= count) throw Error('INVALID_BAKE_MESH');
    return triangle;
  });
  const size = faces?.length ?? count;
  const faceId = index => faces ? faces[index] : index;
  const order = Uint32Array.from({length: size}, (_, index) => index);
  const nodes = [];
  const centroids = new Float64Array(size * 3);
  const triangleTolerance = new Float64Array(size);
  for (let index = 0; index < size; index++) {
    if ((index & 255) === 0) abort(signal);
    const p = faceId(index) * 9;
    let edge1 = 0, edge2 = 0;
    for (let axis = 0; axis < 3; axis++) {
      const a = mesh.positions[p + axis], b = mesh.positions[p + 3 + axis], c = mesh.positions[p + 6 + axis];
      centroids[index * 3 + axis] = (a + b + c) / 3;
      edge1 += (b - a) ** 2;
      edge2 += (c - a) ** 2;
    }
    triangleTolerance[index] = 1e-12 * Math.sqrt(edge1 * edge2);
  }

  function subdivide(from, to) {
    if ((nodes.length & 255) === 0) abort(signal);
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const centerBounds = bounds.slice();
    for (let i = from; i < to; i++) {
      const index = order[i], p = faceId(index) * 9;
      for (let axis = 0; axis < 3; axis++) {
        const a = mesh.positions[p + axis], b = mesh.positions[p + axis + 3], c = mesh.positions[p + axis + 6];
        bounds[axis] = Math.min(bounds[axis], a, b, c);
        bounds[axis + 3] = Math.max(bounds[axis + 3], a, b, c);
        centerBounds[axis] = Math.min(centerBounds[axis], centroids[index * 3 + axis]);
        centerBounds[axis + 3] = Math.max(centerBounds[axis + 3], centroids[index * 3 + axis]);
      }
    }
    const id = nodes.length;
    const node = {bounds, from, to, childA: -1, childB: -1};
    nodes.push(node);
    if (to - from <= LEAF_FACES) return id;
    const widths = [0, 1, 2].map(axis => centerBounds[axis + 3] - centerBounds[axis]);
    const axis = widths.indexOf(Math.max(...widths));
    if (widths[axis] === 0) return id;
    order.subarray(from, to).sort((a, b) => centroids[a * 3 + axis] - centroids[b * 3 + axis] || a - b);
    const middle = from + Math.floor((to - from) / 2);
    node.childA = subdivide(from, middle);
    node.childB = subdivide(middle, to);
    return id;
  }

  if (order.length) subdivide(0, order.length);
  abort(signal);
  // Balanced subdivision visits at most one deferred sibling per tree level.
  const pending = new Int32Array(64);

  function trace(origin, direction, {minDistance = 0, maxDistance = Infinity, ignoreFace = -1, backface = ALL, budget} = {}) {
    if (origin?.length !== 3 || direction?.length !== 3 || !origin.every(Number.isFinite) ||
        !Number.isFinite(minDistance) || minDistance < 0 || !(maxDistance >= minDistance) ||
        (backface !== ALL && backface !== FRONT && backface !== BACK)) throw Error('INVALID_BAKE_RAY');
    const length = Math.hypot(...direction);
    if (!Number.isFinite(length) || !length) throw Error('INVALID_BAKE_RAY');
    if (!nodes.length) return null;
    const axis = Math.abs(length - 1) > 1e-12 ? direction.map(value => value / length) : direction;
    const inverse = axis.map(value => 1 / value);
    let top = 1, nearest = maxDistance, best = null;
    pending[0] = 0;
    while (top) {
      const node = nodes[pending[--top]];
      const allowance = best ? 1e-12 * Math.max(1, Math.abs(nearest)) : 0;
      const far = Math.min(maxDistance, nearest + allowance);
      if (slabNear(node.bounds, origin, inverse, minDistance, far) === Infinity) continue;
      if (node.childA < 0) {
        for (let i = node.from; i < node.to; i++) {
          const index = order[i], face = faceId(index);
          if (face === ignoreFace) continue;
          if (budget && --budget.remaining < 0) throw Error('BAKE_WORK_LIMIT');
          const edgeTolerance = best ? 1e-12 * Math.max(1, Math.abs(nearest)) : 0;
          const limit = Math.min(maxDistance, nearest + edgeTolerance);
          const hit = triangleHit(mesh, face, origin, axis, minDistance, limit, backface, triangleTolerance[index]);
          if (hit) {
            if (!best || hit.distance < best.distance - edgeTolerance || face < best.triangle) best = hit;
            nearest = Math.min(nearest, hit.distance);
          }
        }
        continue;
      }
      const a = slabNear(nodes[node.childA].bounds, origin, inverse, minDistance, far);
      const b = slabNear(nodes[node.childB].bounds, origin, inverse, minDistance, far);
      if (a <= b) {
        if (b !== Infinity) pending[top++] = node.childB;
        if (a !== Infinity) pending[top++] = node.childA;
      } else {
        if (a !== Infinity) pending[top++] = node.childA;
        pending[top++] = node.childB;
      }
    }
    return best;
  }

  return {trace};
}
