// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {app,BrowserWindow,dialog} from 'electron';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createDocument,encode,History} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';
import {starterResources} from '../packages/asset-library/starter.mjs';

const directory=mkdtempSync(join(tmpdir(),'patina-assets-smoke-'));
app.setPath('userData',directory);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check) {
  for(let i=0;i<140;i++) {
    const value=await check();
    if(value) return value;
    await delay(40);
  }
  throw Error('Timed out: '+check);
}

async function run() {
  const history=new History(createDocument({name:'Assets smoke',resolution:256,normalConvention:'opengl'}));
  const fixture=fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url));
  history.importMesh((await importMesh(fixture)).mesh);
  history.layer({op:'add',slot:0,parent:null,index:0,type:'fill',name:'Base layer'});
  const projectFile=join(directory,'smoke.patina'),assetFile=join(directory,'copper.patmat');
  await writeFile(projectFile,encode(history.doc));
  await writeFile(assetFile,starterResources().find(entry=>entry.file==='copper.patmat').bytes);
  dialog.showOpenDialog=async(_window,options)=>({canceled:false,
    filePaths:[options.filters.some(filter=>filter.extensions.includes('patmat'))?assetFile:projectFile]});
  await import('../desktop/main/main.mjs');
  const win=await until(()=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')));
  const wc=win.webContents,js=code=>wc.executeJavaScript(code);
  await until(()=>js('!!document.querySelector(".asset-controls")'));
  await js(`document.querySelector('[data-menu=file]').click();document.querySelector('.menu [data-action=open]').click();`);
  await until(()=>js(`document.querySelector('.center-title')?.textContent==='Assets smoke'&&!!document.querySelector('[data-mesh="uv"]')`));
  await js(`Array.from(document.querySelectorAll('.asset-controls button')).find(b=>['Импорт','Import'].includes(b.textContent)).click();
    const type=document.querySelector('.asset-dialog select');type.value='material';type.dispatchEvent(new Event('change'));
    Array.from(document.querySelectorAll('.asset-dialog .dialogfoot button')).find(b=>['Импорт','Import'].includes(b.textContent)).click();`);
  await until(()=>js(`document.querySelector('.asset-preview img')?.naturalWidth>0`));
  await js(`const search=document.querySelector('.asset-controls input[type=search]');search.value='Copper';search.dispatchEvent(new Event('input'));`);
  await until(()=>js(`document.querySelector('.asset-preview span')?.textContent==='Copper'`));
  const readPixels=()=>js(`(()=>{const canvas=document.querySelector('[data-mesh="uv"]');const c=canvas.getContext('2d');
    return Array.from(c.getImageData(Math.floor(canvas.width*.55),Math.floor(canvas.height*.55),1,1).data);})()`);
  const before=await readPixels();
  await js(`(()=>{const dataTransfer=new DataTransfer();const asset=document.querySelector('.asset-preview');
    asset.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer}));
    document.querySelector('[data-layer-id]').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));})()`);
  await until(()=>js(`window.patina.projectGet().then(state=>state.document.layerStacks[0][0].channels.metallic.value[0]===1)`));
  const after=await until(async()=>{const sample=await readPixels();return sample[0]>sample[1]&&sample[1]>sample[2]?sample:false;});
  assert.notDeepEqual(before,after);
  assert.equal(await js(`document.querySelector('[data-mesh="3d"]').dataset.backend`),'webgl2');
  await writeFile(new URL('../screenshots/08-assets-copper.png',import.meta.url),(await wc.capturePage()).toPNG());
  console.log(JSON.stringify({passed:true,electron:process.versions.electron,before,after,backend:'webgl2'}));
  app.exit(0);
}

void run().catch(error=>{console.error(error);app.exit(1);});
