// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createBakeJobs} from '../../packages/baking/jobs.mjs';
import {resolveAdvancedSettings} from '../../packages/baking/advanced.mjs';
import {validateBakeResolution} from '../../packages/baking/surface.mjs';

const roles = ['low', 'high', 'cage'];
const plain = value => value && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => plain(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function assertIdentity(document, documentId) {
  if (!document?.mesh) throw Error('NO_MESH');
  if (document.id !== documentId) throw Error('BAKE_STALE');
}

function diagonal(positions) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    low[axis] = Math.min(low[axis], positions[i]);
    high[axis] = Math.max(high[axis], positions[i]);
  }
  return Math.max(1e-6, Math.hypot(...high.map((value, axis) => value - low[axis])));
}

// Source location is trusted only when a native picker selected it. Source
// previews are ephemeral and carry neither file paths nor full high-poly meshes.
export function createAdvancedBakeSources({getProject, selectFile, timeoutMs = 30000, isBaking}) {
  const jobs = createBakeJobs({timeoutMs});
  let documentKey = null;
  let picked = {};
  let choosing = false;

  function forDocument(documentId) {
    if (documentId !== documentKey) {
      documentKey = documentId;
      picked = {};
    }
    return picked;
  }

  function validateSource(request) {
    if (!exact(request, ['documentId', 'role']) || typeof request.documentId !== 'string' || !roles.includes(request.role)) {
      throw Error('INVALID_BAKE');
    }
  }

  async function choose(request) {
    validateSource(request);
    if (choosing || isBaking?.()) throw Error('BAKE_BUSY');
    const {documentId, role} = request;
    choosing = true;
    try {
      const state = await getProject();
      assertIdentity(state.document, documentId);
      const file = await selectFile(role);
      if (!file) return null;
      const preview = await jobs.start({file, role}, {kind: 'source'});
      const latest = await getProject();
      assertIdentity(latest.document, documentId);
      forDocument(documentId)[role] = {path: file, hash: preview.hash, preview};
      return preview;
    } finally {
      choosing = false;
    }
  }

  async function clear(request) {
    validateSource(request);
    if (choosing || isBaking?.()) throw Error('BAKE_BUSY');
    const {document} = await getProject();
    assertIdentity(document, request.documentId);
    delete forDocument(request.documentId)[request.role];
    return true;
  }

  async function describe(documentId) {
    if (typeof documentId !== 'string') throw Error('INVALID_BAKE');
    const {document} = await getProject();
    assertIdentity(document, documentId);
    const selected = forDocument(documentId);
    return Object.fromEntries(Object.entries(selected).map(([role, source]) => [role, source.preview]));
  }

  function options(request, {document, revision}) {
    if (!exact(request, ['documentId', 'revision', 'mode', 'resolution', 'slots', 'settings']) ||
        request.mode !== 'advanced' || typeof request.documentId !== 'string' || typeof request.revision !== 'string') {
      throw Error('INVALID_BAKE');
    }
    assertIdentity(document, request.documentId);
    if (request.revision !== revision) throw Error('BAKE_STALE');
    if (choosing) throw Error('BAKE_BUSY');
    validateBakeResolution(request.resolution);
    if (!Array.isArray(request.slots) || !request.slots.length || request.slots.length > document.mesh.slots.length ||
        new Set(request.slots).size !== request.slots.length ||
        request.slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= document.mesh.slots.length)) throw Error('INVALID_BAKE');
    const selected = forDocument(document.id);
    if (selected.cage && !selected.high) throw Error('INVALID_BAKE_CAGE');
    const reference = role => selected[role] ? {path: selected[role].path, hash: selected[role].hash} : null;
    return {
      low: document.mesh,
      lowFile: reference('low'),
      highFile: reference('high'),
      cageFile: reference('cage'),
      resolution: request.resolution,
      slots: request.slots.slice(),
      settings: resolveAdvancedSettings(request.settings, diagonal(document.mesh.positions)),
    };
  }

  return {choose, clear, describe, options, get choosing() {return choosing;}};
}
