// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {add, dot, mul, sub} from '../render/math.mjs';
import {buildRayBvh} from './ray-bvh.mjs';
import {facetNormal} from './surface.mjs';

export const vertex = (array, triangle, corner) => array.slice(triangle * 9 + corner * 3, triangle * 9 + corner * 3 + 3);

function interpolatePosition(mesh, triangle, u, v) {
  const offset = triangle * 9;
  const positions = mesh.positions;
  const w = 1 - u - v;
  return [0, 1, 2].map(axis => positions[offset + axis] * w + positions[offset + axis + 3] * u + positions[offset + axis + 6] * v);
}

function normalizeName(name) {
  return name.trim().normalize('NFKC').toLowerCase();
}

export function matchName(name, suffix) {
  const key = normalizeName(name);
  const tail = normalizeName(suffix);
  return tail && key.endsWith(tail) ? key.slice(0, -tail.length) : key;
}

function objectName(model, triangle) {
  if (model.triangleObjects) return model.objectNames[model.triangleObjects[triangle]];
  return model.mesh.name.replace(/\.[^.]+$/, '');
}

export function matchProjectionNames(low, high, settings, signal) {
  const lowNames = [];
  const highFaces = new Map();
  for (let face = 0; face < low.mesh.triangleSlots.length; face++) {
    lowNames.push(matchName(objectName(low, face), settings.lowSuffix));
  }
  for (let face = 0; face < high.mesh.triangleSlots.length; face++) {
    const key = matchName(objectName(high, face), settings.highSuffix);
    if (!highFaces.has(key)) highFaces.set(key, []);
    highFaces.get(key).push(face);
  }
  const unmatched = new Set(lowNames.filter(key => !highFaces.has(key)));
  const engines = new Map();
  // Construct trees only for high groups used by low surfaces.
  for (const key of new Set(lowNames)) {
    if (!unmatched.has(key)) engines.set(key, buildRayBvh(high.mesh, {triangleIds: highFaces.get(key), signal}));
  }
  return {lowNames, engines, unmatched: [...unmatched].sort()};
}

export function assertCageTopology(low, cage) {
  if (cage.triangleSlots.length !== low.triangleSlots.length) throw Error('INVALID_BAKE_CAGE');
  const forward = new Map();
  const reverse = new Map();
  for (let face = 0; face < low.triangleSlots.length; face++) {
    const lowNormal = facetNormal(low, face), cageNormal = facetNormal(cage, face);
    if (!lowNormal || !cageNormal || dot(lowNormal, cageNormal) <= 0) throw Error('INVALID_BAKE_CAGE');
    for (let corner = 0; corner < 3; corner++) {
      const lowKey = vertex(low.positions, face, corner).join(',');
      const cageKey = vertex(cage.positions, face, corner).join(',');
      if ((forward.has(lowKey) && forward.get(lowKey) !== cageKey) ||
          (reverse.has(cageKey) && reverse.get(cageKey) !== lowKey)) throw Error('INVALID_BAKE_CAGE');
      forward.set(lowKey, cageKey);
      reverse.set(cageKey, lowKey);
    }
  }
}

export function makeAdvancedProjection({low, high, cage, settings, cast, signal}) {
  if (cage) assertCageTopology(low.mesh, cage.mesh);
  if (!high) return {unmatched: [], trace: (face, u, v) => ({triangle: face, u, v, distance: 0})};
  const matched = settings.matchByName ? matchProjectionNames(low, high, settings, signal) : null;
  const full = matched ? null : buildRayBvh(high.mesh, {signal});
  return {
    unmatched: matched?.unmatched ?? [],
    trace(face, u, v, point, normal, {frontDistance, backDistance, epsilon, backface}) {
      const index = matched ? matched.engines.get(matched.lowNames[face]) : full;
      if (!index) return 'unmatched';
      let origin = add(point, mul(normal, frontDistance));
      let direction = mul(normal, -1);
      let maxDistance = frontDistance + backDistance;
      if (cage) {
        origin = interpolatePosition(cage.mesh, face, u, v);
        const fromLow = sub(origin, point);
        const front = Math.hypot(...fromLow);
        if (front < epsilon || dot(fromLow, normal) < epsilon) return 'insideCage';
        direction = mul(fromLow, -1 / front);
        maxDistance = front + backDistance;
      }
      if (maxDistance < epsilon) return 'miss';
      return cast(index, origin, direction, {minDistance: epsilon, maxDistance, backface}) ?? 'miss';
    },
  };
}
