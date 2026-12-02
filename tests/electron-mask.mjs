// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {app,BrowserWindow,dialog} from 'electron';
import {PNG} from 'pngjs';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {History,createDocument,encode,decode} from '../packages/document/document.mjs';
import {importMesh} from '../packages/mesh/import.mjs';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,description) {
  const deadline=performance.now()+15000;
  while(performance.now()<deadline) {
    const result=await fn();
    if(result) return result;
    await pause(15);
  }
  throw Error('Timed out: '+description);
}

async function run() {
  const directory=await mkdtemp(join(tmpdir(),'patina-mask-e2e-'));
  app.setPath('userData',directory);
  const h=new History(createDocument({name:'Mask acceptance',resolution:256,normalConvention:'opengl'}));
  const fixture=fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url));
  h.importMesh((await importMesh(fixture)).mesh);
  for(const [name,value] of [['Blue',[0,0,1]],['Red',[1,0,0]]]) {
    h.layer({op:'add',slot:0,parent:null,index:0,type:'fill',name});
    h.layer({op:'channel',slot:0,id:h.doc.layerStacks[0][0].id,channel:'baseColor',field:'value',value});
  }
  const file=join(directory,'masks.patina'),image=join(directory,'mask.png');
  await writeFile(file,encode(h.doc));
  const png=new PNG({width:2,height:2});
  png.data.set([255,255,255,255,255,255,255,255,0,0,0,255,0,0,0,255]);
  await writeFile(image,PNG.sync.write(png));
  dialog.showOpenDialog=async(_window,{filters})=>({filePaths:[filters[0].extensions.includes('png')?image:file],canceled:false});
  dialog.showMessageBox=async()=>({response:1});
  await import('../desktop/main/main.mjs');
  const win=await until(()=>BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.isVisible()&&w.webContents.getURL().endsWith('/renderer/index.html')),'native window');
  const wc=win.webContents,js=code=>wc.executeJavaScript(code);
  wc.on('console-message',event=>{if(event.level==='error')console.error('Renderer:',event.message);});
  const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const menu=async(name,action)=>{
    await click('[data-menu='+name+']');
    await click('.menu [data-action='+action+']');
  };
  const ready=()=>until(async()=>{
    const state=await js('({ready:!!document.querySelector(".layer-tools button:not(:disabled)"),error:document.querySelector("dialog[open] .notice")?.textContent})');
    if(state.error) throw Error(state.error);
    return state.ready;
  },'layer controls');
  const rowMenu=action=>js(`document.querySelector('.layer-row').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:1000,clientY:400}));document.querySelector('[data-action="layer:${action}"]').click()`);
  const documentState=()=>js('window.patina.projectGet().then(state=>state.document)');
  await until(()=>js('!!document.querySelector(".welcome")'),'welcome');
  await menu('file','open');
  try {await ready();} catch(error) {
    console.error(await js('({title:document.querySelector(".center-title")?.textContent,modal:document.querySelector("dialog[open]")?.textContent,status:document.querySelector(".status")?.textContent})'));
    throw error;
  }
  await wc.insertCSS('.brush-cursor{display:none!important}');
  await until(()=>js(`document.querySelector('[data-mesh="3d"]').dataset.backend==='webgl2'`),'native WebGL2');
  const box=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  const box3d=await js(`document.querySelector('[data-mesh="3d"]').getBoundingClientRect().toJSON()`);
  const clip={x:Math.ceil(box3d.x),y:Math.ceil(box3d.y),width:Math.floor(box3d.width)-2,height:Math.floor(box3d.height)-2};
  const uvPixel=(x=.48,y=.52)=>js(`(()=>{const c=document.querySelector('[data-mesh="uv"]');return [...c.getContext('2d').getImageData(Math.floor(c.width*${x}),Math.floor(c.height*${y}),1,1).data]})()`);
  const match=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<3);
  const expectPixel=(color,label,x,y)=>until(async()=>match(await uvPixel(x,y),color),label);
  const blue=[0,0,255,255],red=[255,0,0,255],gray=[255,255,255,255];
  await expectPixel(red,'red fill');
  const red3d=(await wc.capturePage(clip)).toPNG();
  await rowMenu('mask-black');
  await ready();
  await expectPixel(blue,'black mask hides red');
  const blue3d=(await wc.capturePage(clip)).toPNG();
  assert.ok(!red3d.equals(blue3d),'black mask must change 3D framebuffer');
  await click('[data-mask-field=inverted]');
  await ready();
  await expectPixel(red,'invert reveals red');
  await click('[data-mask-field=inverted]');
  await ready();
  await click('[data-mask-field=enabled]');
  await ready();
  await expectPixel(red,'disable reveals red');
  await click('[data-mask-field=enabled]');
  await ready();
  await expectPixel(blue,'enabled hides red again');

  const x=Math.round(box.x+box.width*.48),y=Math.round(box.y+box.height*.52);
  const press=type=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1});
  await js(`document.querySelector('[data-brush=flow]').value='1';document.querySelector('[data-brush=flow]').dispatchEvent(new Event('change',{bubbles:true}));`);
  win.focus();
  press('mouseDown');
  await expectPixel(red,'live mask painting before pointerup');
  assert.equal((await documentState()).layerStacks[0][0].mask.strokes.length,0);
  assert.ok(!blue3d.equals((await wc.capturePage(clip)).toPNG()),'live mask must change 3D');
  await writeFile(new URL('../screenshots/07-live-mask.png',import.meta.url),(await wc.capturePage()).toPNG());
  press('mouseUp');
  await until(async()=>(await documentState()).layerStacks[0][0].mask.strokes.length===1,'mask stroke commit');
  await ready();
  await click('[data-action="layer:mask-solo"]');
  await expectPixel(gray,'solo shows linear white mask');
  await writeFile(new URL('../screenshots/07-mask-solo.png',import.meta.url),(await wc.capturePage()).toPNG());
  await click('[data-action="layer:mask-solo"]');

  await menu('edit','undo');
  await ready();
  await expectPixel(blue,'undo restores mask');
  await menu('edit','redo');
  await ready();
  await expectPixel(red,'redo restores stroke');
  await menu('file','save');
  await until(()=>js('document.querySelector(".center-title").textContent==="Mask acceptance"'),'manual save');
  const saved=decode(await readFile(file,'utf8'));
  assert.equal(saved.version,5);
  assert.equal(saved.layerStacks[0][0].mask.strokes.length,1);
  await menu('file','closeProject');
  await until(()=>js('!!document.querySelector(".welcome")'),'close');
  await menu('file','open');
  await ready();
  assert.deepEqual(await documentState(),saved);
  await click('[data-action^="layer:select-mask:"]');
  await expectPixel(red,'reopened mask');

  await rowMenu('mask-remove');
  await ready();
  await rowMenu('mask-import');
  await ready();
  const bitmap=(await documentState()).layerStacks[0][0].mask.bitmap;
  assert.equal(bitmap.resolution,256);
  const rgba=Buffer.from(bitmap.data,'base64');
  assert.equal(rgba[0],0);
  assert.equal(rgba[rgba.length-1],255);
  await expectPixel(red,'imported white half',.48,.38);
  await expectPixel(blue,'imported black half',.48,.62);
  await click('[data-action=tool-polygon]');
  const bounds=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  const size=Math.min(bounds.width,bounds.height)*.82;
  const islandX=Math.round(bounds.x+(bounds.width-size)/2+size*.16);
  const islandY=Math.round(bounds.y+(bounds.height-size)/2+size*.68);
  for(const type of ['mouseDown','mouseUp']) wc.sendInputEvent({type,x:islandX,y:islandY,button:'left',clickCount:1});
  await until(async()=>(await documentState()).layerStacks[0][0].mask.strokes.length===1,'polygon fill commit');
  await click('[data-action=tool-picker]');
  const pickBox=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  const pick=(rect,fy,type)=>wc.sendInputEvent({type,x:Math.round(rect.x+rect.width*.48),
    y:Math.round(rect.y+rect.height*fy),button:'left',clickCount:1});
  pick(pickBox,.62,'mouseDown');
  pick(pickBox,.62,'mouseUp');
  await until(()=>js('document.querySelector("[data-mask-value]")?.value==="0"'),'picker samples linear black mask');
  await click('[data-action=tool-projection]');
  await click('[data-action=stencil-import]');
  await until(()=>js('!!document.querySelector(".stencil-overlay")'),'projected alpha guide');
  const stencilBox=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  pick(stencilBox,.38,'mouseDown');
  pick(stencilBox,.38,'mouseUp');
  await until(async()=>(await documentState()).layerStacks[0][0].mask.strokes.length===2,'stencil mask stroke');
  await expectPixel(blue,'projected alpha changes the actual mask',.48,.38);
  await click('[data-action="layer:add:paint"]');
  await ready();
  await click('[data-action=tool-clone]');
  const cloneBox=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  const at=(rect,fx,fy,type,modifiers=[])=>wc.sendInputEvent({type,x:Math.round(rect.x+rect.width*fx),
    y:Math.round(rect.y+rect.height*fy),button:'left',clickCount:1,modifiers});
  await expectPixel(red,'clone source red',.61,.38);
  await expectPixel(blue,'clone destination blue',.52,.63);
  for(const type of ['mouseDown','mouseUp']) at(cloneBox,.61,.38,type,['control']);
  for(const type of ['mouseDown','mouseUp']) at(cloneBox,.52,.63,type);
  await until(async()=>(await documentState()).layerStacks[0][0].strokes?.[0]?.samples,'captured clone samples');
  await expectPixel(red,'cloned red texture pixels',.52,.63);
  await click('[data-action=tool-smudge]');
  const smudgeBox=await js(`document.querySelector('[data-mesh="uv"]').getBoundingClientRect().toJSON()`);
  at(smudgeBox,.52,.63,'mouseDown');
  for(const x of [.54,.56,.58,.6,.62,.64]) at(smudgeBox,x,.63,'mouseMove',['leftButtonDown']);
  at(smudgeBox,.64,.63,'mouseUp');
  await until(async()=>(await documentState()).layerStacks[0][0].strokes?.[1]?.samples,'captured smudge samples');
  console.log('PASS: Electron WebGL2 and UV pixels, mask invert/disable, live mask and solo, undo/redo, v5 save/reopen, PNG mask, triangle fill, picker, stencil, clone and smudge.');
  win.destroy();
  await rm(directory,{recursive:true,force:true,maxRetries:2}).catch(()=>{});
  app.exit(0);
}
void run().catch(error=>{console.error(error);app.exit(1);});
