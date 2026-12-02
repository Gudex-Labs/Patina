// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {app, BrowserWindow, contentTracing, dialog} from 'electron';
import {mkdtemp, readFile, stat, writeFile} from 'node:fs/promises';
import {cpus, release, tmpdir, totalmem} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {History, createDocument, encode} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {strokeMask} from '../packages/paint-engine/brush.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const now = () => performance.now();
const projectName = 'Brush acceptance';
const layers = 5;
const uvSelector = '[data-mesh="uv"]';
const meshSelector = '[data-mesh="3d"]';

async function until(message, probe, timeout = 15000) {
  const start = now();
  while (now() - start < timeout) {
    const result = await probe();
    if (result !== null && result !== false && result !== undefined) return result;
    await pause(5);
  }
  throw Error('Timed out waiting for ' + message);
}

function option(key, fallback, allowed) {
  const value = process.argv.find(arg => arg.startsWith(key + '='))?.split('=')[1];
  if (value === undefined) return fallback;
  assert.ok(allowed.includes(value), key + ' must be one of ' + allowed.join(', '));
  return value;
}

function runOptions() {
  return {
    baseline: process.argv.includes('--baseline'),
    historyCount: process.argv.includes('--history') ? 112 : 0,
    res: Number(option('--resolution', '1024', ['512', '1024'])),
    samples: Number(option('--samples', '1', Array.from({length: 40}, (_, i) => String(i + 1)))),
    drag: option('--drag', 'short', ['short', 'long']),
    trace: process.argv.includes('--trace'),
  };
}

async function fixture(file, res, historyCount) {
  const history = new History(createDocument({name: projectName, resolution: res, normalConvention: 'opengl'}));
  const source = new URL('../assets/starter/mesh/two-material-cube.obj', import.meta.url);
  history.importMesh((await importMesh(fileURLToPath(source))).mesh);
  for (let i = 0; i < layers; i++) {
    history.layer({op: 'add', slot: 0, parent: null, index: 0, type: i === layers - 1 ? 'paint' : 'fill', name: 'Layer ' + i});
  }
  const id = history.doc.layerStacks[0][0].id;
  history.layer({op: 'channel', slot: 0, id, channel: 'baseColor', field: 'value', value: [.93, .12, .04]});
  for (let i = 0; i < historyCount; i++) {
    const scale = res / 1024;
    const x = (92 + (i % 14) * 56) * scale;
    const y = (34 + Math.floor(i / 14) * 28) * scale;
    const runs = strokeMask({
      slot: 0, res, width: res, height: res, view: 'uv', uvRect: {x: 0, y: 0, s: res},
      points: [{x, y, pressure: 1}],
      settings: {size: 30 * scale, flow: 1, hardness: .7, spacing: .18, opacity: .85},
    });
    history.layer({op: 'stroke', slot: 0, id, stroke: {tool: 'brush', runs, values: [[.04, .18, .6], null, null, null, null, null, null, null]}});
  }
  await writeFile(file, encode(history.doc));
}

// This instrumentation lives only in the temporary test window. The live UV
// pixel probe below also runs on the original stage 06 renderer.
function installProbe() {
  const scratch = document.createElement('canvas');
  scratch.width = scratch.height = 128;
  const context = scratch.getContext('2d', {willReadFrequently: true});
  const title = () => document.querySelector('.center-title')?.textContent.trim() ?? '';
  const canvas = () => document.querySelector('[data-mesh="uv"]');
  const sampleUV = () => {
    context.drawImage(canvas(), 0, 0, 128, 128);
    const p = context.getImageData(0, 0, 128, 128).data;
    let red = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i] > 160 && p[i + 1] < 100 && p[i + 2] < 100) red++;
    }
    return red;
  };
  let stroke;
  let frame;
  function sampleFrame(time) {
    if (!stroke?.active) return;
    // Match RAF timestamps to the interval after pointerdown. A frame already
    // in progress can have a timestamp earlier than the event we dispatched.
    if (time >= stroke.downAt) {
      if (stroke.lastFrame !== null) stroke.frameMs.push(time - stroke.lastFrame);
      stroke.lastFrame = time;
    }
    frame = requestAnimationFrame(sampleFrame);
  }
  document.addEventListener('pointerdown', event => {
    if (!event.target.matches('[data-mesh]')) return;
    stroke = {downAt: performance.now(), upAt: null, ackMs: null, active: true, frameMs: [], lastFrame: null};
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(sampleFrame);
  }, true);
  document.addEventListener('pointerup', () => {
    if (!stroke?.active) return;
    stroke.active = false;
    stroke.upAt = performance.now();
    cancelAnimationFrame(frame);
  }, true);
  new MutationObserver(() => {
    if (stroke?.upAt !== null && stroke?.ackMs === null && title().endsWith('*')) {
      stroke.ackMs = performance.now() - stroke.upAt;
    }
  }).observe(document.querySelector('#app'), {subtree: true, childList: true, characterData: true});
  window.patinaBrushProbe = {
    sampleUV, title,
    ackMs: () => stroke?.ackMs ?? null,
    frameMs: () => stroke?.frameMs ?? [],
    stopFrames: () => {
      // Stop frame sampling as soon as the long movement ends so an
      // optional screenshot or a baseline waiting for feedback is excluded.
      cancelAnimationFrame(frame);
    },
  };
}

function menuCommand(execute, group, action) {
  return execute(`
    (() => {
      document.querySelector('[data-menu="${group}"]').click();
      const button = document.querySelector('.menu [data-action="${action}"]');
      if (!button || button.disabled) throw Error('Unavailable command: ${action}');
      button.click();
    })()
  `);
}

function red3D(bitmap) {
  let count = 0;
  // NativeImage.toBitmap returns BGRA bytes.
  for (let i = 0; i < bitmap.length; i += 4) {
    if (bitmap[i + 2] > 45 && bitmap[i + 2] > Math.max(bitmap[i], bitmap[i + 1]) + 22) count++;
  }
  return count;
}

function strokeList(document) {
  return document.layerStacks[0][0].strokes ?? [];
}

function percentiles(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = quantile => sorted[Math.ceil(quantile * sorted.length) - 1];
  return {n: sorted.length, p50: at(.50), p95: at(.95), p99: at(.99)};
}

async function fileExists(path) {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

async function gesture(window, execute, view, clip, options, capture) {
  const wc = window.webContents;
  const box = await execute(`document.querySelector('[data-mesh="${view}"]').getBoundingClientRect().toJSON()`);
  const x = Math.round(box.x + box.width * .48);
  const y = Math.round(box.y + box.height * .52);
  const send = (type, dx = 0, dy = 0, down = false) => wc.sendInputEvent({
    type, x: x + dx, y: y + dy, button: 'left', clickCount: 1,
    ...(down ? {modifiers: ['leftButtonDown']} : {}),
  });
  const sample = () => execute('patinaBrushProbe.sampleUV()');
  const beforeUV = await sample();
  const before3D = red3D((await wc.capturePage(clip)).toBitmap());
  window.focus();
  send('mouseMove');
  const inputAt = now();
  send('mouseDown');

  let movementDone = false;
  const feedback = (async () => {
    while (now() - inputAt < 1200) {
      if (await sample() > beforeUV + 10) return now() - inputAt;
      await pause(5);
    }
    return null;
  })();
  const points = options.drag === 'long' ? 42 : 6;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < points; i++) {
    if (options.drag === 'long') {
      dx = -Math.round(i * 1.5);
      dy = Math.round(24 * Math.sin(Math.PI * i / (points - 1)));
      const remaining = inputAt + (i + 1) * 8 - now();
      if (remaining > 0) await pause(remaining);
    } else {
      dx = i * 4 + 1;
    }
    send('mouseMove', dx, dy, true);
  }
  if (options.drag === 'long') {
    await execute('patinaBrushProbe.stopFrames()');
    movementDone = true;
  }
  const observedMs = await feedback;
  const live3D = observedMs !== null && red3D((await wc.capturePage(clip)).toBitmap()) > before3D + 25;
  if (capture && live3D) {
    const file = new URL('../screenshots/06-1-live-' + view + '.png', import.meta.url);
    await writeFile(file, (await wc.capturePage()).toPNG());
  }
  const releasedAt = now();
  send('mouseUp', options.drag === 'short' ? 24 : dx, dy);
  return {releasedAt, observedMs, live3D, movementDone};
}

async function verifyCancel(window, execute, projectState, expected) {
  const wc = window.webContents;
  const box = await execute(`document.querySelector(${JSON.stringify(uvSelector)}).getBoundingClientRect().toJSON()`);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const uv = () => execute('patinaBrushProbe.sampleUV()');
  const before = await uv();
  wc.sendInputEvent({type: 'mouseDown', x, y, button: 'left', clickCount: 1});
  await until('cancel candidate to paint', async () => await uv() > before + 10);
  wc.sendInputEvent({type: 'keyDown', keyCode: 'Escape'});
  wc.sendInputEvent({type: 'keyUp', keyCode: 'Escape'});
  wc.sendInputEvent({type: 'mouseUp', x, y, button: 'left', clickCount: 1});
  await until('cancelled pixels to disappear', async () => await uv() === before);
  assert.equal(strokeList((await projectState()).document).length, expected);
}

async function run() {
  const options = runOptions();
  const {baseline, res, historyCount, samples, drag, trace} = options;
  const directory = await mkdtemp(join(tmpdir(), 'patina-live-test-'));
  app.setPath('userData', directory);
  const file = join(directory, 'cube.patina');
  const recoveryFile = join(directory, 'project-recovery.json');
  await fixture(file, res, historyCount);
  dialog.showOpenDialog = async () => ({filePaths: [file], canceled: false});
  dialog.showMessageBox = async () => ({response: 1});
  await import('../desktop/main/main.mjs');

  const window = await until('the test window', () => BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')));
  const wc = window.webContents;
  const execute = code => wc.executeJavaScript(code);
  const projectState = () => execute('window.patina.projectGet()');
  const command = (menu, action) => menuCommand(execute, menu, action);
  const sampleUV = () => execute('patinaBrushProbe.sampleUV()');
  const title = () => execute('patinaBrushProbe.title()');
  await until('the welcome screen', () => execute('!!document.querySelector(".welcome")'));
  await command('file', 'open');
  await until('the UV viewport', () => execute(`!!document.querySelector(${JSON.stringify(uvSelector)})`));
  await until('hardware WebGL2', () => execute(`document.querySelector(${JSON.stringify(meshSelector)}).dataset.backend ?? false`));
  await wc.insertCSS('.brush-cursor{display:none!important}');
  await execute(`(${installProbe})()`);
  await pause(900);

  const gpu = await app.getGPUInfo('complete');
  const viewport = await execute(`(() => {
    const canvas = document.querySelector(${JSON.stringify(meshSelector)});
    return {
      bounds: canvas.getBoundingClientRect().toJSON(), dpr: devicePixelRatio,
      backend: canvas.dataset.backend, gpuTimerExtension: !!canvas.getContext('webgl2').getExtension('EXT_disjoint_timer_query_webgl2')
    };
  })()`);
  const {x, y, width, height} = viewport.bounds;
  const clip = {x: Math.ceil(x) + 2, y: Math.ceil(y) + 2, width: Math.floor(width) - 4, height: Math.floor(height) - 4};
  const suffix = (historyCount ? '-history' : '') + (res === 1024 ? '' : '-' + res) + (drag === 'short' ? '' : '-' + drag);
  const name = (baseline ? 'baseline' : 'live') + suffix;
  const output = new URL('../docs/performance/', import.meta.url);
  const tracePath = trace ? fileURLToPath(new URL(name + '-trace.json', output)) : null;
  const runMetrics = [];

  if (trace) {
    await contentTracing.startRecording({included_categories: ['gpu', 'cc', 'input', 'toplevel', 'blink', 'renderer.scheduler'], enable_argument_filter: true, recording_mode: 'record-until-full'});
  }
  try {
    for (const view of ['uv', '3d']) {
      for (let sample = 0; sample < samples; sample++) {
        assert.equal(await title(), projectName);
        assert.equal(await fileExists(recoveryFile), false);
        const capture = !baseline && !suffix && sample === 0;
        const beforeUV = await sampleUV();
        const {releasedAt, observedMs, live3D, movementDone} = await gesture(window, execute, view, clip, options, capture);
        const [ackMs, recoveryMs] = await Promise.all([
          until('the renderer acknowledgement', () => execute('patinaBrushProbe.ackMs()')),
          until('the installed recovery file', async () => await fileExists(recoveryFile) ? now() - releasedAt : false),
        ]);

        const state = await projectState();
        const strokes = strokeList(state.document);
        assert.equal(strokes.length, historyCount + 1);
        assert.ok(strokes.at(-1).runs.length > 0);
        assert.equal(state.dirty, true);
        const recovery = JSON.parse(await readFile(recoveryFile, 'utf8'));
        assert.equal(recovery.version, 1);
        assert.deepEqual(recovery.document, state.document);

        const live = observedMs !== null;
        assert.equal(live, !baseline, view + ' live UV feedback');
        assert.equal(live3D, !baseline, view + ' live 3D feedback');
        const paintedPixels = await until('final red UV pixels', async () => {
          const pixels = await sampleUV();
          return pixels > beforeUV + 10 ? pixels : false;
        });
        const frameMs = movementDone ? await execute('patinaBrushProbe.frameMs()') : [];
        runMetrics.push({view, sample: sample + 1, live, live3D, observedMs, ackMs, recoveryMs, paintedPixels, frameMs});

        await command('edit', 'undo');
        await until('the clean title after undo', async () => (await title()) === projectName);
        await until('initial UV pixels after undo', async () => (await sampleUV()) === beforeUV);
        const undone = await projectState();
        assert.equal(strokeList(undone.document).length, historyCount);
        assert.equal(await fileExists(recoveryFile), false);
        await pause(250);
      }
    }
  } catch (error) {
    const {warning,recoveryPending,dirty,document}=await projectState();
    const renderer=await execute(`({title:document.querySelector('.center-title')?.textContent,status:document.querySelector('.status')?.textContent,modal:document.querySelector('dialog[open]')?.textContent})`);
    console.error({warning,recoveryPending,dirty,strokeCount:strokeList(document).length,runMetrics,renderer});
    throw error;
  } finally {
    if (trace) await contentTracing.stopRecording(tracePath);
  }

  if (!baseline) await verifyCancel(window, execute, projectState, historyCount);

  await command('edit', 'redo');
  await until('the dirty title after redo', async () => (await title()).endsWith('*'));
  const expected = (await projectState()).document;
  assert.equal(strokeList(expected).length, historyCount + 1);
  const saveStart = now();
  await command('file', 'save');
  await until('the clean title after save', async () => (await title()) === projectName);
  const saveMs = now() - saveStart;
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), expected);
  assert.equal(await fileExists(recoveryFile), false);
  await command('file', 'closeProject');
  await until('project closure', () => execute('!!document.querySelector(".welcome")'));
  const reopenStart = now();
  await command('file', 'open');
  await until('the reopened title', async () => await title() === projectName);
  const reopenMs = now() - reopenStart;
  assert.deepEqual((await projectState()).document, expected);
  assert.ok(await sampleUV() > 10);
  const summary = Object.fromEntries(['uv', '3d'].map(view => {
    const results = runMetrics.filter(sample => sample.view === view);
    return [view, {
      observedMs: percentiles(results.map(sample => sample.observedMs).filter(Number.isFinite)),
      ackMs: percentiles(results.map(sample => sample.ackMs)),
      recoveryMs: percentiles(results.map(sample => sample.recoveryMs)),
      frameMs: percentiles(results.flatMap(sample => sample.frameMs)),
    }];
  }));
  const report = {
    schema: 2, date: new Date().toISOString(), electron: process.versions.electron, os: release(),
    cpu: cpus()[0].model.trim(), memoryBytes: totalmem(), gpu: gpu.gpuDevice, renderer: gpu.auxAttributes?.glRenderer,
    window: window.getContentSize(), viewport, fixture: 'two-material-cube.obj', layers,
    options, cancelledStrokeVerified: !baseline, saveReopenVerified: true, saveMs, reopenMs, summary, metrics: runMetrics,
  };
  await writeFile(new URL(name + '.json', output), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({name, summary, saveMs, reopenMs}));
  app.exit(0);
}

void run().catch(error => {
  console.error(error);
  app.exit(1);
});
