// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createHash} from 'node:crypto';
import {deflateRawSync, inflateRaw} from 'node:zlib';
import {promisify} from 'node:util';
import {validateBakeResolution} from './surface.mjs';
import {hashBakeMesh} from './base.mjs';

export const bakedMapKinds = Object.freeze([
  'worldNormal', 'position', 'id', 'ao', 'curvature', 'tangentNormal', 'thickness', 'projectionErrors'
]);
export const MAX_BAKED_RAW_BYTES = 64 * 1024 * 1024;
export const MAX_BAKED_COMPRESSED_BYTES = 16 * 1024 * 1024;
const maxEncodedBytes = Math.ceil(MAX_BAKED_COMPRESSED_BYTES / 3) * 4 + 1024;
const encoding = 'deflate-rgba8';
const validHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const plain = value => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => plain(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const inflate = promisify(inflateRaw);

function invalid() {
  throw Error('INVALID_BAKED_MAPS');
}

function validateMetadata(value, budget, depth = 0) {
  if (--budget.nodes < 0 || depth > 8) invalid();
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) invalid();
  } else if (typeof value === 'string') {
    if (value.length > 1024) invalid();
  } else if (Array.isArray(value)) {
    if (value.length > 512) invalid();
    for (const child of value) validateMetadata(child, budget, depth + 1);
  } else if (plain(value)) {
    const entries = Object.entries(value);
    if (entries.length > 128) invalid();
    for (const [key, child] of entries) {
      if (key.length > 128 || ['__proto__', 'constructor', 'prototype'].includes(key)) invalid();
      validateMetadata(child, budget, depth + 1);
    }
  } else invalid();
}

function validateBounds(bounds) {
  if (!exact(bounds, ['min', 'max']) || !Array.isArray(bounds.min) || !Array.isArray(bounds.max) ||
      bounds.min.length !== 3 || bounds.max.length !== 3 || bounds.min.some((minimum, axis) => {
        const maximum = bounds.max[axis];
        return !Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum > maximum;
      })) invalid();
}

// Structural validation does not inflate map streams. Call verifyBakedMaps
// when loading an untrusted project and decodeBakedMap before using pixels.
export function validateBakedMaps(record, {slotCount = 128} = {}) {
  if (!exact(record, ['version', 'resolution', 'bounds', 'settings', 'meshHash', 'bakeHash', 'diagnostics', 'sets']) ||
      record.version !== 1 || !validHash(record.meshHash) || !validHash(record.bakeHash) ||
      !Array.isArray(record.sets) || !record.sets.length || record.sets.length > slotCount) invalid();
  validateBakeResolution(record.resolution);
  validateBounds(record.bounds);
  const metadataBudget = {nodes: 16384};
  if (!plain(record.diagnostics) || !plain(record.settings)) invalid();
  validateMetadata(record.diagnostics, metadataBudget);
  validateMetadata(record.settings, metadataBudget);
  const rawLength = record.resolution * record.resolution * 4;
  const slots = new Set();
  let rawBytes = 0, encodedBytes = 0, compressedBytes = 0;
  for (const set of record.sets) {
    if (!exact(set, ['slot', 'maps', 'diagnostics']) || !Number.isInteger(set.slot) || set.slot < 0 ||
        set.slot >= slotCount || slots.has(set.slot) || !plain(set.maps) || !plain(set.diagnostics)) invalid();
    slots.add(set.slot);
    validateMetadata(set.diagnostics, metadataBudget);
    const maps = Object.entries(set.maps);
    if (!maps.length || maps.length > bakedMapKinds.length) invalid();
    for (const [kind, image] of maps) {
      if (!bakedMapKinds.includes(kind) || !exact(image, ['encoding', 'byteLength', 'sha256', 'data']) ||
          image.encoding !== encoding || image.byteLength !== rawLength || !validHash(image.sha256) ||
          typeof image.data !== 'string' || !image.data.length || image.data.length % 4 !== 0) invalid();
      rawBytes += image.byteLength;
      encodedBytes += image.data.length;
      compressedBytes += image.data.length / 4 * 3;
      if (image.data.endsWith('==')) compressedBytes -= 2;
      else if (image.data.endsWith('=')) compressedBytes--;
      if (rawBytes > MAX_BAKED_RAW_BYTES || encodedBytes > maxEncodedBytes || compressedBytes > MAX_BAKED_COMPRESSED_BYTES) {
        throw Error('BAKE_BUDGET');
      }
    }
  }
  return record;
}

export function encodeBakedMaps(result, {onProgress} = {}) {
  validateBakeResolution(result.resolution);
  const rawLength = result.resolution * result.resolution * 4;
  const count = result.sets.reduce((n, set) => n + Object.keys(set.maps).length, 0);
  if (count * rawLength > MAX_BAKED_RAW_BYTES) throw Error('BAKE_BUDGET');
  let total = 0, finished = 0;
  const sets = result.sets.map(set => {
    const maps = {};
    for (const [kind, image] of Object.entries(set.maps)) {
      if (!bakedMapKinds.includes(kind) || !(image instanceof Uint8Array) || image.byteLength !== rawLength) invalid();
      const bytes = Buffer.from(image.buffer, image.byteOffset, image.byteLength);
      const compressed = deflateRawSync(bytes, {level: 6});
      total += compressed.length;
      if (total > MAX_BAKED_COMPRESSED_BYTES) throw Error('BAKE_BUDGET');
      maps[kind] = {encoding, byteLength: rawLength, sha256: sha256(bytes), data: compressed.toString('base64')};
      onProgress?.({phase: 'encode', slot: set.slot, finished: ++finished, total: count});
    }
    return {slot: set.slot, maps, diagnostics: set.diagnostics};
  });
  const {resolution, bounds, settings, meshHash, bakeHash, diagnostics} = result;
  return validateBakedMaps({version: 1, resolution, bounds, settings, meshHash, bakeHash, diagnostics, sets});
}

async function decodeImage(image) {
  try {
    const compressed = Buffer.from(image.data, 'base64');
    if (compressed.toString('base64') !== image.data) invalid();
    const data = await inflate(compressed, {maxOutputLength: image.byteLength, info: true});
    if (data.engine.bytesWritten !== compressed.byteLength || data.buffer.byteLength !== image.byteLength ||
        sha256(data.buffer) !== image.sha256) invalid();
    return new Uint8Array(data.buffer);
  } catch {
    invalid();
  }
}

export async function verifyBakedMaps(record, options) {
  validateBakedMaps(record, options);
  for (const set of record.sets) for (const image of Object.values(set.maps)) await decodeImage(image);
  return record;
}

export async function verifyProjectBaking(document) {
  const record = document.bakedMaps;
  if (!record) return document;
  if (record.meshHash !== await hashBakeMesh(document.mesh)) invalid();
  await verifyBakedMaps(record, {slotCount: document.textureSets.length});
  return document;
}

export async function decodeBakedMap(record, slot, kind) {
  validateBakedMaps(record);
  if (!bakedMapKinds.includes(kind)) throw Error('BAKE_UNKNOWN_MAP');
  const image = record.sets.find(set => set.slot === slot)?.maps[kind];
  if (!image) throw Error('BAKE_UNKNOWN_MAP');
  return decodeImage(image);
}

export function describeBakedMaps(record) {
  if (!record) return null;
  const {version, resolution, bounds, settings, meshHash, bakeHash, diagnostics, sets} = record;
  return {version, resolution, bounds, settings, meshHash, bakeHash, diagnostics,
    sets: sets.map(({slot, maps, diagnostics}) => ({slot, maps: Object.keys(maps), diagnostics}))};
}
