// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {app, BrowserWindow, dialog} from 'electron';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createDocument, encode, History} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';

async function until(name, probe) {
  const deadline = performance.now() + 15000;
  while (performance.now() < deadline) {
    const value = await probe();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  throw Error('Timed out: ' + name);
}

const fixture = role => fileURLToPath(new URL('../assets/starter/baking/advanced-panel_' + role + '.obj', import.meta.url));

async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'patina-advanced-bake-'));
  app.setPath('userData', profile);
  const file = join(profile, 'Advanced.patina');
  const history = new History(createDocument({name: 'Advanced baking acceptance', resolution: 256, normalConvention: 'directx'}));
  history.importMesh((await importMesh(fixture('low'))).mesh);
  await writeFile(file, encode(history.doc));
  let selection = file;
  dialog.showOpenDialog = async () => ({filePaths: [selection], canceled: false});
  dialog.showMessageBox = async () => ({response: 1});
  await import('../desktop/main/main.mjs');
  const window = await until('Electron window', () => BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')));
  const wc = window.webContents;
  const js = text => wc.executeJavaScript(text);
  const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const state = () => js('window.patina.projectGet()');
  const menu = async action => {
    await click('[data-menu="file"]');
    await click(`.menu [data-action="${action}"]`);
  };
  function status() {
    return js(`(() => {
      const output = document.querySelector('dialog.bake-dialog output');
      return {error:!!output?.classList.contains('error'), text:output?.textContent}
    })()`);
  }

  await until('welcome', () => js('!!document.querySelector(".welcome")'));
  await menu('open');
  await until('project open', () => js('!!document.querySelector("[data-mesh=uv]")'));
  await click('.toolbar [data-action=layout-baking]');
  await until('bake dialog open', () => js('!!document.querySelector("dialog.bake-dialog[open]")'));
  await click('[data-advanced-mode]');
  for (const role of ['high', 'cage']) {
    selection = fixture(role);
    await click(`[data-bake-source="${role}"]`);
    await until(role + ' mesh selected', async () => {
      const view = await status();
      if (view.error) throw Error(view.text);
      return js(`document.querySelector('[data-bake-source-label="${role}"]').textContent.includes(${JSON.stringify('_' + role + '.obj')})`);
    });
  }
  await click('.bake-source-preview summary');
  const wire = () => js('document.querySelector("[data-bake-geometry]").toDataURL()');
  const allSources = await wire();
  await click('[data-source-visible="high"]');
  assert.notEqual(await wire(), allSources);
  await click('[data-source-visible="high"]');
  await js(`(() => {
    const form = document.querySelector('#bake-settings');
    form.elements.resolution.value = '128';
    for (const input of form.querySelectorAll('input[name=map]')) input.checked = input.value === 'tangentNormal';
  })()`);
  await click('dialog.bake-dialog button[type=submit]');
  const document = await until('advanced output committed', async () => {
    const feedback = await status();
    if (feedback.error) throw Error(feedback.text);
    const doc = (await state()).document;
    return doc.bakedMaps?.sets[0].maps.includes('tangentNormal') && doc;
  });
  assert.equal(document.bakedMaps.settings.normalConvention, 'directx');
  assert.deepEqual(document.bakedMaps.sets[0].maps, ['tangentNormal', 'projectionErrors']);
  assert.ok(document.bakedMaps.diagnostics.sources.high);
  assert.ok(document.bakedMaps.diagnostics.sources.cage);
  const options = {documentId: document.id, bakeHash: document.bakedMaps.bakeHash, slot: 0, map: 'tangentNormal'};
  const data = await js(`window.patina.bake.preview(${JSON.stringify(options)})`);
  const pixel = 4 * (16 * 128 + 64);
  const normal = Array.from(data.pixels.slice(pixel, pixel + 4));
  assert.deepEqual(normal, [128, 185, 242, 255]);
  await until('actual UV canvas displays DirectX bevel', () => js(`(() => {
    const c=document.querySelector('[data-preview="uv"]');
    return c.width===128 && Array.from(c.getContext('2d').getImageData(64,111,1,1).data).join()===${JSON.stringify(normal.join())};
  })()`));
  await writeFile(new URL('../screenshots/10-advanced-bake.png', import.meta.url), (await wc.capturePage()).toPNG());
  await click('[data-bake-close]');
  await menu('save');
  await until('saved project', async () =>
    !(await state()).dirty && await js('document.querySelector(".center-title").textContent === "Advanced baking acceptance"'));
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(saved.bakedMaps.sets[0].maps.tangentNormal.data.length > 0);
  await menu('closeProject');
  await until('closed project', async () => !(await state()).document);
  selection = file;
  await menu('open');
  await until('reopened project', async () => (await state()).document?.bakedMaps?.bakeHash === options.bakeHash);
  const reopened = await js(`window.patina.bake.preview(${JSON.stringify(options)})`);
  assert.deepEqual(reopened.pixels, data.pixels);
  const gpu = (await app.getGPUInfo('complete')).auxAttributes?.glRenderer;
  console.log(JSON.stringify({electron:process.versions.electron,gpu,version:saved.version,normal,checks:'high/cage selection, source visibility, real UV pixels, exact save/reopen'}));
  app.exit(0);
}

void run().catch(error => {console.error(error); app.exit(1);});
