// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {clamp, cross, dot, sub, unit} from '../render/math.mjs';

const EPS = 1e-12;
const vertex = (array, face, corner) => array.slice(face * 9 + corner * 3, face * 9 + corner * 3 + 3);

function tangentOnPlane(vector, normal) {
  const projection = dot(vector, normal);
  return vector.map((value, component) => value - normal[component] * projection);
}

function angle(origin, next, last, normal) {
  const a = unit(tangentOnPlane(sub(next, origin), normal));
  const b = unit(tangentOnPlane(sub(last, origin), normal));
  return Math.acos(clamp(dot(a, b), -1, 1));
}

// Angle-weighted tangent groups split at positions, loop normals, UV seams and orientation changes.
export function makeTangentBasis(mesh) {
  const faces = mesh.triangleSlots.length;
  const groups = new Map();
  const corners = new Array(faces * 3);
  const sign = new Int8Array(faces);
  for (let face = 0; face < faces; face++) {
    const uv = mesh.uvs.slice(face * 6, face * 6 + 6);
    const du1 = uv[2] - uv[0], dv1 = uv[3] - uv[1], du2 = uv[4] - uv[0], dv2 = uv[5] - uv[1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < EPS) continue;
    sign[face] = Math.sign(det);
    const positions = [0, 1, 2].map(corner => vertex(mesh.positions, face, corner));
    const e1 = sub(positions[1], positions[0]), e2 = sub(positions[2], positions[0]);
    const derivative = unit(e1.map((value, axis) => (value * dv2 - e2[axis] * dv1) / det));
    for (let corner = 0; corner < 3; corner++) {
      const normal = vertex(mesh.normals, face, corner);
      const key = JSON.stringify([positions[corner], normal, uv.slice(corner * 2, corner * 2 + 2), sign[face]]);
      let group = groups.get(key);
      if (!group) {
        group = [0, 0, 0];
        groups.set(key, group);
      }
      const weight = angle(positions[corner], positions[(corner + 1) % 3], positions[(corner + 2) % 3], normal);
      const tangent = unit(tangentOnPlane(derivative, normal));
      for (let axis = 0; axis < 3; axis++) group[axis] += tangent[axis] * weight;
      corners[face * 3 + corner] = group;
    }
  }
  for (const group of groups.values()) {
    const length = Math.hypot(...group);
    if (length < EPS) continue;
    for (let axis = 0; axis < 3; axis++) group[axis] /= length;
  }

  return {
    at(face, u, v, normal) {
      if (!sign[face]) return null;
      const [t0, t1, t2] = corners.slice(face * 3, face * 3 + 3);
      const tangent = tangentOnPlane(t0.map((value, axis) => value * (1 - u - v) + t1[axis] * u + t2[axis] * v), normal);
      if (Math.hypot(...tangent) < EPS || Math.hypot(...normal) < EPS) return null;
      const t = unit(tangent);
      const b = cross(normal, t).map(value => value * sign[face]);
      return {normal, tangent: t, bitangent: b};
    },
  };
}

export function toTangentNormal(worldNormal, {normal, tangent, bitangent}, convention) {
  return unit([
    dot(worldNormal, tangent),
    dot(worldNormal, bitangent) * (convention === 'directx' ? -1 : 1),
    dot(worldNormal, normal),
  ]);
}
