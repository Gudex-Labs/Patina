// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {Worker} from 'node:worker_threads';
import {checkBakeAbort} from './surface.mjs';

// One worker job at a time per service. Only a successful, complete result
// resolves start(), so the caller can keep its prior baked maps on failure.
export function createBakeJobs({timeoutMs = 120000} = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 300000) throw Error('INVALID_BAKE');
  let current = null;

  async function start(request, {signal, onProgress, encoding = 'raw', kind = 'base'} = {}) {
    if (!['raw', 'project'].includes(encoding) || !['base', 'advanced', 'source'].includes(kind) ||
        (kind === 'source' && encoding !== 'raw')) throw Error('INVALID_BAKE');
    checkBakeAbort(signal);
    if (current) throw Error('BAKE_BUSY');
    const worker = new Worker(new URL('./bake-worker.mjs', import.meta.url), {
      workerData: {request, encoding, kind},
      execArgv: [],
      resourceLimits: {maxOldGenerationSizeMb: 192}
    });
    return new Promise((resolve, reject) => {
      let settled = false;
      const abort = () => finish(Error('BAKE_CANCELLED'));
      const timeout = setTimeout(() => finish(Error('BAKE_TIMEOUT')), timeoutMs);
      current = {abort};

      function finish(error, result) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        worker.terminate().catch(() => {}).finally(() => {
          current = null;
          if (error) reject(error);
          else resolve(result);
        });
      }

      worker.on('message', message => {
        if (settled) return;
        if (message.progress) {
          try {
            onProgress?.(message.progress);
          } catch (error) {
            finish(error);
          }
        } else if (message.result) finish(null, message.result);
        else finish(Error(message.error ?? 'BAKE_FAILED'));
      });
      worker.once('error', () => finish(Error('BAKE_FAILED')));
      worker.once('exit', () => finish(Error('BAKE_FAILED')));
      signal?.addEventListener('abort', abort, {once: true});
      if (signal?.aborted) abort();
    });
  }

  function cancel() {
    if (!current) return false;
    current.abort();
    return true;
  }

  return {start, cancel, get running() {return current !== null;}};
}
