// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {app, BrowserWindow, dialog} from 'electron';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createDocument, encode, History} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(description, probe) {
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline) {
    const value = await probe();
    if (value) return value;
    await pause(15);
  }
  throw Error('Timed out: ' + description);
}

async function run() {
  const directory = await mkdtemp(join(tmpdir(), 'patina-bake-e2e-'));
  app.setPath('userData', directory);
  const file = join(directory, 'Baking.patina');
  const history = new History(createDocument({name: 'Baking acceptance', resolution: 256, normalConvention: 'opengl'}));
  const fixture = fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj', import.meta.url));
  history.importMesh((await importMesh(fixture)).mesh);
  history.layer({slot: 0, op: 'add', type: 'fill', name: 'Original material', parent: null, index: 0});
  const layers = history.doc.layerStacks;
  await writeFile(file, encode(history.doc));
  dialog.showOpenDialog = async () => ({filePaths: [file], canceled: false});
  dialog.showMessageBox = async () => ({response: 1});
  await import('../desktop/main/main.mjs');

  const win = await until('native window', () => BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')));
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const state = () => js('window.patina.projectGet()');
  const menu = async (group, action) => {
    await click('[data-menu=' + group + ']');
    await click('.menu [data-action=' + action + ']');
  };
  const ready = () => until('document in renderer', () => js('!!document.querySelector("[data-mesh=uv]")'));
  const bakeOpen = async () => {
    await click('.toolbar [data-action=layout-baking]');
    await until('native bake workspace', () => js('!!document.querySelector("dialog.bake-dialog[open]")'));
  };

  await until('welcome', () => js('!!document.querySelector(".welcome")'));
  await menu('file', 'open');
  await ready();
  await bakeOpen();
  const clip = await js(`(() => {
    const rect = document.querySelector('[data-preview="3d"]').getBoundingClientRect();
    return {x: Math.ceil(rect.x), y: Math.ceil(rect.y), width: Math.floor(rect.width) - 2, height: Math.floor(rect.height) - 2};
  })()`);
  const beforePreview = (await wc.capturePage(clip)).toPNG();
  await js('document.querySelector("#bake-settings [name=resolution]").value = "128";');
  await click('dialog.bake-dialog button[type=submit]');
  const baked = await until('five baked output maps', async () => {
    const document = (await state()).document;
    const text = await js('document.querySelector("dialog.bake-dialog output")?.textContent');
    if (await js('!!document.querySelector("dialog.bake-dialog output.error")')) throw Error(text);
    return document.bakedMaps?.sets[0]?.maps.length === 5 && document;
  });
  assert.equal(baked.version, 6);
  assert.deepEqual(baked.layerStacks, layers);
  assert.ok(Array.isArray(baked.bakedMaps.sets[0].maps), 'ordinary renderer state only exposes map metadata');
  const options = {documentId: baked.id, bakeHash: baked.bakedMaps.bakeHash, slot: 0, map: 'worldNormal'};
  const worldMap = await js(`window.patina.bake.preview(${JSON.stringify(options)})`);
  assert.ok(worldMap.pixels instanceof Uint8Array);
  assert.ok(worldMap.pixels.some((v, i) => i % 4 === 3 && v === 255));
  await until('live 2D preview', () => js(`(() => {
    const c = document.querySelector('[data-preview="uv"]');
    return c.width === 128 && c.getContext('2d').getImageData(0,0,128,128).data.some((v,i) => i % 4 === 3 && v === 255);
  })()`));
  await until('live WebGL2 preview with world-space normal colors', async () => {
    const rendered = await wc.capturePage(clip);
    if (rendered.toPNG().equals(beforePreview)) return false;
    const bitmap = rendered.toBitmap();
    let matched = 0;
    for (let i = 0; i < bitmap.length; i += 4) {
      let middle = 0, extremes = 0;
      for (let j = 0; j < 3; j++) {
        const value = bitmap[i + j];
        if (Math.abs(value - 128) <= 3) middle++;
        if (value <= 2 || value >= 253) extremes++;
      }
      if (middle === 2 && extremes === 1 && ++matched > 200) return true;
    }
    return false;
  });
  const gpu = (await app.getGPUInfo('complete')).auxAttributes?.glRenderer;
  const screen = new URL('../screenshots/09-baking-workspace.png', import.meta.url);
  await writeFile(screen, (await wc.capturePage()).toPNG());

  await js('document.querySelector("#bake-settings [name=resolution]").value = "1024";');
  await click('dialog.bake-dialog button[type=submit]');
  await until('cancel control', () => js('!document.querySelector("[data-bake-cancel]").disabled'));
  await click('[data-bake-cancel]');
  await until('bake cancelled', () => js('/cancelled|отменено/i.test(document.querySelector("dialog.bake-dialog output").textContent)'));
  assert.equal((await state()).document.bakedMaps.bakeHash, baked.bakedMaps.bakeHash);

  await click('[data-bake-close]');
  await menu('file', 'save');
  await until('saved project', async () => !(await state()).dirty);
  const disk = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(disk.bakedMaps.sets[0].maps.worldNormal.data.length > 0);
  await menu('file', 'closeProject');
  await until('close project', async () => !(await state()).document);
  await menu('file', 'open');
  await ready();
  const reopened = await state();
  assert.equal(reopened.document.bakedMaps.bakeHash, baked.bakedMaps.bakeHash);
  assert.deepEqual(reopened.document.layerStacks, layers);
  const reopenedMap = await js(`window.patina.bake.preview(${JSON.stringify(options)})`);
  assert.deepEqual(reopenedMap.pixels, worldMap.pixels);
  console.log(JSON.stringify({tests: ['Bake dialog', 'native 3D and UV output', 'cancel', 'save/reopen'],
    gpu, electron: process.versions.electron, documentVersion: reopened.document.version, resolution: worldMap.resolution}));
  win.destroy();
  await rm(directory, {recursive: true, force: true, maxRetries: 4, retryDelay: 100}).catch(() => {});
  app.exit(0);
}
void run().catch(error => {console.error(error); app.exit(1);});
