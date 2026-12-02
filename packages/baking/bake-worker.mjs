// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {parentPort, workerData} from 'node:worker_threads';
import {bakeMesh} from './base.mjs';
import {encodeBakedMaps} from './document-maps.mjs';
import {describeAdvancedSource, runAdvancedWorker} from './advanced-worker-task.mjs';

try {
  const {kind, request, encoding} = workerData;
  const notify = progress => parentPort.postMessage({progress});
  if (kind === 'source') {
    const result = await describeAdvancedSource(request);
    parentPort.postMessage({result}, [result.positions.buffer]);
  } else {
    const result = kind === 'advanced'
      ? await runAdvancedWorker(request, notify)
      : await bakeMesh({...request, onProgress: notify});
    if (encoding === 'project') {
      parentPort.postMessage({result: encodeBakedMaps(result, {onProgress: notify})});
    } else {
      const buffers = result.sets.flatMap(set => Object.values(set.maps).map(image => image.buffer));
      parentPort.postMessage({result}, buffers);
    }
  }
} catch (error) {
  const code = /^(?:BAKE_[A-Z_]+|INVALID_BAKE(?:_[A-Z_]+)?|INVALID_BAKED_MAPS|INVALID_DOCUMENT|MESH_LIMIT|MISSING_UV|INVALID_MESH|INVALID_GLTF|UNSUPPORTED_MESH|UNSAFE_PATH|FILE_TOO_LARGE|ENOENT)$/.test(error.message)
    ? error.message : 'BAKE_FAILED';
  parentPort.postMessage({error: code});
}
