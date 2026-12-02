// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Standalone native smoke. Real Electron main/preload/renderer/WebGL and project services;
// file picker responses are controlled test fixtures, not a test of native dialog interaction.
import {app,BrowserWindow,dialog} from 'electron';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,probe,ms=90000){const end=Date.now()+ms;while(Date.now()<end){const value=await probe();if(value)return value;await delay(50);}throw Error('Timeout: '+label);}
let profile;
async function run(){
 profile=await mkdtemp(join(tmpdir(),'patina-release-smoke-'));app.setPath('userData',profile);
 const saved=join(profile,'release-test.patina'),fixture=join(root,'assets','starter','mesh','patina-fbx-panel.fbx');
 dialog.showOpenDialog=async(_window,options)=>({canceled:false,filePaths:[options.properties.includes('openDirectory')?profile:options.filters?.some(f=>f.extensions.includes('patina'))?saved:fixture]});
 dialog.showSaveDialog=async()=>({canceled:false,filePath:saved});
 dialog.showMessageBox=async()=>({response:2});
 await import('../desktop/main/main.mjs');
 const win=await until('visible editor (not splash)',()=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')));
 const js=code=>win.webContents.executeJavaScript(code);await until('workspace',()=>js('!!document.querySelector(".workspace")'));
 assert.equal(await js('window.patina.get().then(x=>x.sdk)'),'offline');
 const get=()=>js('window.patina.projectGet()');
 const command=async(name,payload)=>{const result=await js(`window.patina.project(${JSON.stringify(name)},${payload===undefined?'undefined':JSON.stringify(payload)})`);assert.equal(result.ok,true,result.error);return result.state;};
 // Real UI new project and actual IPC import; the UI applies returned state itself.
 await js(`document.querySelector('[data-menu=file]').click();document.querySelector('.menu [data-action=new]').click()`);
 await until('new project dialog',()=>js('!!document.querySelector("#project-form")'));
 await js(`(()=>{document.querySelector('#project-name').value='Release QA';document.querySelector('#project-resolution').value='256';document.querySelector('#project-form').requestSubmit()})()`);
 await until('new project',async()=>(await get()).document?.metadata?.name==='Release QA');
 await until('editor rendered the new project',()=>js("document.querySelector('.center-title')?.textContent.startsWith('Release QA')"));
 await js(`document.querySelector('[data-menu=file]').click();document.querySelector('.menu [data-action=importMesh]').click()`);
 const imported=await until('FBX imported',async()=>{
  const mesh=(await get()).document?.mesh;
  if(mesh)return mesh;
  const error=await js("document.querySelector('dialog[open]')?.innerText");
  if(error)throw Error('Native import dialog reported: '+error);
  return false;
 });
 assert.equal(imported.format,'fbx');
 await until('native WebGL2 renderer',()=>js('document.querySelector(\'canvas[data-mesh="3d"]\')?.dataset.backend==="webgl2"'));
 let s=await command('layer',{op:'add',slot:0,type:'fill',name:'QA finish',parent:null,index:0});const layer=s.document.layerStacks[0][0];
 await command('layer',{op:'channel',slot:0,id:layer.id,channel:'baseColor',field:'value',value:[1,0,0]});
 s=await command('save');assert.equal(s.dirty,false);const before=s.document;
 await command('close');s=await command('open');assert.deepEqual(s.document,before);
 const identity={documentId:s.document.id,revision:s.revision};const output=await js(`window.patina.exportTextures.start(${JSON.stringify(identity)},{preset:'separate',slots:[0],outputs:['BaseColor'],folder:'QA export'})`);assert.equal(output.count,1);const png=await readFile(join(output.directory,output.files[0]));assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);assert.equal(png.readUInt32BE(16),256);
 const gpu=await app.getGPUInfo('complete');console.log(JSON.stringify({status:'PASS',electron:process.versions.electron,platform:process.platform,gpu:gpu.gpuDevice,renderer:gpu.auxAttributes?.glRenderer,checks:['standalone startup','new project UI','FBX picker fixture','native WebGL2','layer IPC','save/close/reopen','PNG export']},null,2));
 win.destroy();await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});app.exit(0);
}
void run().catch(error=>{console.error(error);app.exit(1);});
