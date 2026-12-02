# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,json,os,subprocess,tempfile,re,hashlib,time
from PIL import Image
from io import BytesIO
root=Path(__file__).resolve().parents[1]; renderer=root/'desktop/renderer'; output=root/'screenshots';output.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as d:
 proc=subprocess.Popen(['node',str(root/'tests/project-ui-bridge.mjs'),d],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
 def rpc(command,payload=None):
  proc.stdin.write(json.dumps({'command':command,'payload':payload})+'\n');proc.stdin.flush();line=proc.stdout.readline();assert line;return json.loads(line)
 try:
  with sync_playwright() as p:
   b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']);page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.expose_function('testRpc',rpc)
   page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text());page.evaluate('''()=>{let settings={locale:'ru'};window.patina={get:async()=>({settings,sdk:'offline',maximized:false}),save:async p=>settings={...settings,...p},projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{}}}''')
   from ui_bundle import bundle;page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace').wait_for()
   def menu(menu,action):
    page.locator(f'[data-menu="{menu}"]').click();page.locator(f'.menu [data-action="{action}"]').click()
   def title(expected):page.wait_for_function('(s)=>document.querySelector(".center-title").textContent===s',arg=expected)
   import shutil
   shutil.copy(root/'assets/starter/mesh/two-material-cube.obj',Path(d)/'cube.obj')
   page.locator('.welcome [data-action="new"]').click();page.locator('#project-name').fill('Material Study');page.locator('#project-resolution').select_option('256');page.locator('#project-form button[type=submit]').click();title('Material Study *')
   menu('file','save');title('Material Study');file=Path(d)/'test.patina'
   rpc('testOpenPath','cube.obj');page.locator('.canvas [data-action="importMesh"]').click();title('Material Study *');page.locator('.mesh-set').first.wait_for();assert page.locator('.mesh-set').count()==2
   def wait_rows(n):page.wait_for_function('(n)=>document.querySelectorAll(".layer-row").length===n && !document.querySelector(".layer-tools button").disabled',arg=n)
   def click(a):page.locator(f'[data-action="layer:{a}"]').click()
   def edit(field,value):
    page.locator(f'[data-layer-field="{field}"]').evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}))}',value)
    page.wait_for_function('!document.querySelector(".layer-tools button").disabled')
   uv=page.locator('canvas[data-mesh=uv]');click('add:fill');wait_rows(1);edit('value','#313b52');click('add:paint');wait_rows(2);edit('value','#c76c42');page.locator('[data-brush=size]').fill('60');page.locator('[data-brush=size]').press('Tab');page.locator('[data-brush=flow]').fill('1');page.locator('[data-brush=flow]').press('Tab');page.wait_for_timeout(200)
   before=uv.screenshot();box=uv.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
   page.mouse.move(x-40,y-30);page.mouse.down();page.mouse.move(x+45,y+45,steps=12);page.mouse.up();page.wait_for_function('!document.querySelector(".layer-tools button").disabled');page.mouse.move(10,10);page.wait_for_timeout(350);after=uv.screenshot();assert after!=before
   doc=rpc('get')['document'];assert doc['version']==4 and len(doc['layerStacks'][0][0]['strokes'])==1
   page.screenshot(path=str(output/'06-brush-workspace.png'));page.set_viewport_size({'width':1280,'height':720});page.wait_for_timeout(200);page.screenshot(path=str(output/'06-brush-1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720
   page.keyboard.press('Control+z');page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert rpc('get')['document']['version']==3;page.keyboard.press('Control+Shift+z');page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert rpc('get')['document']['version']==4
   box=uv.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2;page.locator('[data-action=tool-eraser]').click();page.mouse.move(x,y);page.mouse.down();page.mouse.up();page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert rpc('get')['document']['layerStacks'][0][0]['strokes'][-1]['tool']=='eraser';menu('file','save');title('Material Study');doc=json.loads(file.read_text());assert doc['version']==4;menu('file','closeProject');title('Нет открытого проекта');rpc('testOpenPath','test.patina');menu('file','open');title('Material Study');wait_rows(2);assert rpc('get')['document']==doc;assert not errors,errors;b.close();print('PASS: actual backend, UV brush, changed pixels, erase, undo/redo, save/reopen, 1440/1280 layout. Chromium harness; 3D GPU context unavailable in this sandbox.')
 finally:
  proc.stdin.close();proc.wait(timeout=5)
