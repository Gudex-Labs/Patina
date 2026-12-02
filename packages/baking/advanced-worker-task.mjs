// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {splitUDIM} from '../mesh/udim.mjs';
import {createHash} from 'node:crypto';
import {importBakeMesh} from './advanced-import.mjs';
import {bakeAdvanced} from './advanced.mjs';
import {hashBakeMesh} from './base.mjs';

const PREVIEW_FACES = 1800;

async function sourceHash(model) {
  const geometry = await hashBakeMesh(model.mesh);
  return createHash('sha256').update(JSON.stringify([geometry, model.objectNames, model.triangleObjects])).digest('hex');
}

export async function describeAdvancedSource({file, role}) {
  const model = await importBakeMesh(file, role);
  const {mesh, missingUvTriangles} = model;
  const triangles = mesh.triangleSlots.length;
  const previewFaces = Math.min(triangles, PREVIEW_FACES);
  const positions = new Float32Array(previewFaces * 9);
  for (let i = 0; i < previewFaces; i++) {
    const src = Math.floor(i * triangles / previewFaces) * 9;
    positions.set(mesh.positions.slice(src, src + 9), i * 9);
  }
  return {
    role, label: mesh.name, hash: await sourceHash(model),
    triangles, previewFaces, positions, missingUvTriangles,
  };
}

async function loadSource(reference, role) {
  if (!reference) return null;
  const model = await importBakeMesh(reference.path, role);
  if (await sourceHash(model) !== reference.hash) throw Error('BAKE_SOURCE_CHANGED');
  return model;
}

export async function runAdvancedWorker({low, highFile, cageFile, lowFile, ...request}, onProgress) {
  onProgress?.({phase: 'prepare', done: 0, total: 1});
  const high = await loadSource(highFile, 'high');
  const cage = await loadSource(cageFile, 'cage');
  const namedLow = await loadSource(lowFile, 'low');
  if (namedLow) {
    // The optional low source only restores the importer object names.
    // Its geometry must correspond exactly to the mesh owned by the project.
    const expected = await hashBakeMesh({...low, name: namedLow.mesh.name});
    if (await hashBakeMesh(low.udimTiles?splitUDIM(namedLow.mesh):namedLow.mesh) !== expected) throw Error('BAKE_LOW_MISMATCH');
  }
  const result = await bakeAdvanced({...request, low: namedLow ? {...namedLow, mesh: low} : low, high, cage}, {onProgress});
  const sets = result.sets.map(({projectionErrors, ...set}) => ({
    ...set, maps: {...set.maps, projectionErrors},
  }));
  const diagnostics = {...result.diagnostics,
    // Keep the full hash over the exact geometry plus mesh/object naming.
    sources: {
      low: lowFile ? {label: namedLow.mesh.name, hash: lowFile.hash} : null,
      high: highFile ? {label: high.mesh.name, hash: highFile.hash} : null,
      cage: cageFile ? {label: cage.mesh.name, hash: cageFile.hash} : null,
    },
    backend: result.backend,
  };
  return {...result, sets, diagnostics};
}
