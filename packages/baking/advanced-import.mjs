// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {basename, dirname, extname, join} from 'node:path';
import {readBounded, safePath} from '../io/project-files.mjs';
import {MAX_SOURCE, MAX_TRIANGLES} from '../mesh/geometry.mjs';
import {parseFBX} from '../mesh/fbx.mjs';
import {parsePLY} from '../mesh/ply.mjs';
import {parseOBJ} from '../mesh/obj.mjs';
import {parseGLTF} from '../mesh/gltf.mjs';

export const MAX_HIGH_TRIANGLES = 120000;
export const MAX_HIGH_SOURCE_BYTES = 32 * 1024 * 1024;

// Objects opt in to baking metadata and a geometry-only high/cage path.
// The document mesh format and ordinary project imports keep their own limits.
export async function importBakeMesh(file, role = 'high') {
  if (!['low', 'high', 'cage'].includes(role)) throw Error('INVALID_BAKE_MESH');
  const path = await safePath(file, false);
  const name = basename(path);
  const format = extname(name).slice(1).toLowerCase();
  if (!['obj', 'gltf', 'glb', 'ply', 'fbx'].includes(format)) throw Error('UNSUPPORTED_MESH');
  const options = {
    allowMissingUV: role !== 'low',
    captureObjectNames: true,
    maxTriangles: role === 'high' ? MAX_HIGH_TRIANGLES : MAX_TRIANGLES,
    sourceLimit: role === 'high' ? MAX_HIGH_SOURCE_BYTES : MAX_SOURCE,
  };
  const bytes = await readBounded(path, options.sourceLimit);
  let parsed;
  if (format === 'fbx') {
    parsed = parseFBX(bytes, name, options);
  } else if (format === 'ply') {
    parsed = parsePLY(bytes, name, options);
  } else if (format === 'obj') {
    let source;
    try {
      source = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    } catch {
      throw Error('INVALID_MESH');
    }
    parsed = parseOBJ(source, name, options);
  } else {
    parsed = await parseGLTF(bytes, name, format, async (uri, limit) => {
      let decoded;
      try {
        decoded = decodeURIComponent(uri);
      } catch {
        throw Error('INVALID_GLTF');
      }
      const segments = decoded.split('/');
      if (!decoded || decoded.length > 1024 || /[\\:?#\x00-\x1f]/.test(decoded) ||
          segments.some(segment => !segment || segment === '.' || segment === '..')) throw Error('UNSAFE_PATH');
      return readBounded(join(dirname(path), ...segments), limit);
    }, options);
  }
  const {objectNames, triangleObjects, missingUvTriangles, ...mesh} = parsed;
  return {mesh, objectNames, triangleObjects, missingUvTriangles};
}
