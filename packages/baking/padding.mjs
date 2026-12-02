// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {checkBakeAbort, validateBakeResolution} from './surface.mjs';

const pause = () => new Promise(resolve => setTimeout(resolve, 0));

// Multi-source breadth-first dilation. Equal-distance ties use source order
// and a fixed neighbor order so mirrored/nearby islands resolve deterministically.
export async function padBakeMaps(maps, triangleIds, resolution, padding, {signal, onProgress, sourceMask} = {}) {
  validateBakeResolution(resolution);
  const count = resolution * resolution;
  const images = Object.values(maps);
  if (!Number.isInteger(padding) || padding < 0 || padding > 64 ||
      !(triangleIds instanceof Int32Array) || triangleIds.length !== count ||
      (sourceMask !== undefined && (!(sourceMask instanceof Uint8Array) || sourceMask.length !== count)) ||
      images.some(image => !(image instanceof Uint8Array) || image.length !== count * 4)) throw Error('INVALID_BAKE');
  checkBakeAbort(signal);
  if (!padding || !images.length) return 0;
  const seen = new Uint8Array(count);
  const queue = new Uint32Array(count);
  let end = 0;
  for (let i = 0; i < count; i++) {
    if (triangleIds[i] < 0) continue;
    seen[i] = 1;
    if (sourceMask === undefined || sourceMask[i]) queue[end++] = i;
  }
  const originals = end;
  let start = 0;
  function propagate(from, to) {
    if (seen[to]) return;
    seen[to] = 1;
    queue[end++] = to;
    for (const image of images) image.copyWithin(to * 4, from * 4, from * 4 + 4);
  }
  for (let pass = 0; pass < padding && start < end; pass++) {
    const frontier = end;
    while (start < frontier) {
      const pixel = queue[start++];
      const x = pixel % resolution, y = Math.floor(pixel / resolution);
      if (x > 0) propagate(pixel, pixel - 1);
      if (x < resolution - 1) propagate(pixel, pixel + 1);
      if (y > 0) propagate(pixel, pixel - resolution);
      if (y < resolution - 1) propagate(pixel, pixel + resolution);
      if (!(start % 65536)) {
        await pause();
        checkBakeAbort(signal);
      }
    }
    onProgress?.({pass: pass + 1, passes: padding, paddedTexels: end - originals});
    checkBakeAbort(signal);
  }
  return end - originals;
}
