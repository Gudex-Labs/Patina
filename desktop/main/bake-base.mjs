// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createBakeJobs} from '../../packages/baking/jobs.mjs';
import {bakeMapKinds} from '../../packages/baking/base.mjs';
import {bakedMapKinds, decodeBakedMap, describeBakedMaps, validateBakedMaps} from '../../packages/baking/document-maps.mjs';
import {checkBakeAbort, validateBakeResolution} from '../../packages/baking/surface.mjs';

const plain = value => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const bounded = (number, min, max) => Number.isFinite(number) && number >= min && number <= max;

function validateOptions(options, keys) {
  if (options !== undefined && (!plain(options) || Object.keys(options).some(key => !keys.includes(key)) ||
      !Object.values(options).every(Number.isFinite))) throw Error('INVALID_BAKE');
}

function validateRequest(request) {
  if (!plain(request) || Object.keys(request).some(key =>
    !['documentId', 'revision', 'resolution', 'slots', 'maps', 'ao', 'curvature', 'padding'].includes(key)) ||
    !uuid(request.documentId) || !uuid(request.revision) ||
    !Array.isArray(request.slots) || !request.slots.length || request.slots.length > 128 ||
    request.slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= 128) ||
    !Array.isArray(request.maps) || !request.maps.length || request.maps.length > bakeMapKinds.length ||
    request.maps.some(map => !bakeMapKinds.includes(map)) ||
    (request.padding !== undefined && (!Number.isInteger(request.padding) || !bounded(request.padding, 0, 64)))) {
    throw Error('INVALID_BAKE');
  }
  validateBakeResolution(request.resolution);
  validateOptions(request.ao, ['rays', 'maxDistance', 'bias', 'seed']);
  validateOptions(request.curvature, ['width']);
}

// The renderer supplies only settings and revision identity. The mesh and
// existing records come from the current project. Inject commitMaps with an
// atomic revision check inside the project service's transaction queue.
export function createBaseBakeController({getProject, commitMaps, onProgress, timeoutMs, advancedSources}) {
  const jobs = createBakeJobs({timeoutMs});
  let active = null;

  async function start(request) {
    const advanced = request?.mode === 'advanced';
    if (advanced) {
      if (!advancedSources || !plain(request) || !uuid(request.documentId) || !uuid(request.revision)) throw Error('INVALID_BAKE');
    } else validateRequest(request);
    if (active) throw Error('BAKE_BUSY');
    const controller = new AbortController();
    const token = {controller, committing: false};
    active = token;
    try {
      const {document, revision} = await getProject();
      if (!document?.mesh) throw Error('NO_MESH');
      if (request.documentId !== document.id || request.revision !== revision) throw Error('BAKE_STALE');
      checkBakeAbort(controller.signal);
      const {documentId, revision: expectedRevision, ...settings} = request;
      const notify = progress => onProgress?.({documentId, ...progress});
      const job = advanced ? await advancedSources.options(request, {document, revision}) : {mesh: document.mesh, ...settings};
      checkBakeAbort(controller.signal);
      const record = await jobs.start(job, {
        signal: controller.signal, onProgress: notify, encoding: 'project', ...(advanced ? {kind: 'advanced'} : {})
      });
      checkBakeAbort(controller.signal);
      validateBakedMaps(record, {slotCount: document.mesh.slots.length});
      token.committing = true;
      notify({phase: 'commit'});
      await commitMaps(record, {documentId, revision: expectedRevision, meshHash: record.meshHash});
      return describeBakedMaps(record);
    } finally {
      active = null;
    }
  }

  function cancel() {
    if (!active || active.committing) return false;
    active.controller.abort();
    return true;
  }

  async function getRecord(documentId) {
    if (!uuid(documentId)) throw Error('INVALID_BAKE');
    const {document} = await getProject();
    if (document?.id !== documentId) throw Error('BAKE_STALE');
    return document.bakedMaps ?? null;
  }

  async function describe(documentId) {
    return describeBakedMaps(await getRecord(documentId));
  }

  async function preview(request) {
    if (!plain(request) || Object.keys(request).length !== 4 || !uuid(request.documentId) || !hash(request.bakeHash) ||
        !bakedMapKinds.includes(request.map) || !Number.isInteger(request.slot) || !bounded(request.slot, 0, 127)) {
      throw Error('INVALID_BAKE');
    }
    const record = await getRecord(request.documentId);
    if (!record || request.bakeHash !== record.bakeHash) throw Error('BAKE_STALE');
    const pixels = await decodeBakedMap(record, request.slot, request.map);
    return {resolution: record.resolution, pixels, slot: request.slot, map: request.map};
  }

  return {start, cancel, describe, preview, get running() {return active !== null;}};
}
