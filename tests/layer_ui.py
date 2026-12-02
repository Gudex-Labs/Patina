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
   b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']);page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.set_default_timeout(7000);page.on('pageerror',lambda e: errors.append(str(e)));page.expose_function('testRpc',rpc)
   page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text());page.evaluate('''()=>{let settings={locale:'ru'};window.patina={get:async()=>({settings,sdk:'offline',maximized:false}),save:async p=>settings={...settings,...p},projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{}}}''')
   from ui_bundle import bundle;page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace').wait_for()
   def menu(menu,action):
    page.locator(f'[data-menu="{menu}"]').click();page.locator(f'.menu [data-action="{action}"]').click()
   def title(expected):page.wait_for_function('(s)=>document.querySelector(".center-title").textContent===s',arg=expected)
   import shutil
   shutil.copy(root/'assets/starter/mesh/two-material-cube.obj',Path(d)/'cube.obj')
   page.locator('.welcome [data-action="new"]').click();page.locator('#project-name').fill('Material Study');page.locator('#project-form button[type=submit]').click();title('Material Study *')
   menu('file','save');title('Material Study');file=Path(d)/'test.patina'
   rpc('testOpenPath','cube.obj');page.locator('.canvas [data-action="importMesh"]').click();title('Material Study *');page.locator('.mesh-set').first.wait_for();assert page.locator('.mesh-set').count()==2
   def wait_rows(n):page.wait_for_function('(n)=>document.querySelectorAll(".layer-row").length===n && !document.querySelector(".layer-tools button").disabled',arg=n)
   def click(a):page.locator(f'[data-action="layer:{a}"]').click()
   def edit(field,value):
    page.locator(f'[data-layer-field="{field}"]').evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("change",{bubbles:true}))}',value)
    page.wait_for_function('!document.querySelector(".layer-tools button").disabled')
   uv=page.locator('canvas[data-mesh=uv]');before=uv.screenshot();click('add:fill');wait_rows(1);edit('name','Copper');edit('value','#bd6235');page.wait_for_timeout(150);assert before!=uv.screenshot();assert page.locator('.layer-select').first.inner_text().startswith('Copper')
   page.locator('[data-layer-channel]').select_option('metallic');edit('value','0.85');page.locator('[data-layer-channel]').select_option('roughness');edit('value','0.26');click('add:group');wait_rows(2);edit('name','Coating');click('add:fill');wait_rows(3);edit('name','Top finish');page.locator('[data-layer-channel]').select_option('baseColor');edit('value','#378e8b');edit('opacity','35');page.locator('[data-layer-field=blend]').select_option('multiply');page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert page.locator('.layer-row[data-type=fill]').first.get_attribute('data-parent')
   # Move child to root and back into group using actual drag and drop.
   page.locator('.layer-row[data-type=fill]').first.drag_to(page.locator('.layer-row[data-type=fill]').last);wait_rows(3);assert not page.locator('.layer-row[data-type=fill]').first.get_attribute('data-parent');page.locator('.layer-row[data-type=fill]').first.drag_to(page.locator('.layer-row[data-type=group]'));wait_rows(3);assert page.locator('.layer-row[data-type=fill]').first.get_attribute('data-parent');click('duplicate');wait_rows(4);click('remove');page.locator('[data-action^="layer:confirm-remove:"]').click();wait_rows(3);page.keyboard.press('Control+z');wait_rows(4);page.keyboard.press('Control+Shift+z');wait_rows(3)
   row=page.locator('.layer-row[data-type=fill]').first;row.locator('.layer-select').click();page.locator('.layer-row[data-type=fill]').first.locator('.layer-eye').click();page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert page.locator('.layer-row[data-type=fill]').first.locator('.layer-eye').get_attribute('aria-pressed')=='false';page.locator('.layer-row[data-type=fill]').first.locator('.layer-eye').click();page.wait_for_function('!document.querySelector(".layer-tools button").disabled')
   page.locator('.mesh-set').nth(1).click();wait_rows(0);click('add:paint');wait_rows(1);assert page.locator('[data-layer-field=value]').count()==1;page.locator('.mesh-set').first.click();wait_rows(3);page.locator('.layer-row[data-type=fill]').first.locator('.layer-select').click();page.wait_for_timeout(150);page.screenshot(path=str(output/'05-layer-workspace.png'));page.set_viewport_size({'width':1280,'height':720});page.wait_for_timeout(150);page.screenshot(path=str(output/'05-layer-1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720
   menu('file','save');title('Material Study');doc=json.loads(file.read_text());assert doc['version']==3 and len(doc['layerStacks'][0])==2 and doc['layerStacks'][1][0]['type']=='paint';assert doc['layerStacks'][0][0]['children'][0]['channels']['baseColor']['blend']=='multiply';menu('file','closeProject');title('Нет открытого проекта');rpc('testOpenPath','test.patina');menu('file','open');title('Material Study');wait_rows(3);assert not errors,errors;b.close();print('PASS: actual backend, layer create/edit/group/visibility/duplicate/delete/undo/redo, separate sets, UV pixels, save/reopen, 1440/1280 layout. Chromium harness, native WebGL not verified.')
 finally:
  proc.stdin.close();proc.wait(timeout=5)
