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
   page.locator('.welcome [data-action="new"]').click();page.locator('#project-name').fill('Material Study');page.locator('#project-form button[type=submit]').click();title('Material Study *')
   menu('file','save');title('Material Study');file=Path(d)/'test.patina'
   rpc('testOpenPath','cube.obj');page.locator('.canvas [data-action="importMesh"]').click();title('Material Study *');page.locator('.mesh-set').first.wait_for();assert page.locator('.mesh-set').count()==2
   page.locator('.mesh-set').nth(1).click();assert page.locator('.mesh-set').nth(1).get_attribute('aria-pressed')=='true';assert 'Coating' in page.locator('.project-properties').inner_text();assert page.locator('canvas[data-mesh]').count()==2
   assert page.locator('canvas[data-mesh="uv"]').evaluate("c=>new Set(c.getContext('2d').getImageData(0,0,c.width,c.height).data).size>10")
   page.wait_for_function("document.querySelector('.gpu-error')||document.querySelector('canvas[data-mesh=\"3d\"]').dataset.backend==='webgl2'")
   has_gpu=page.locator('.gpu-error').count()==0
   if has_gpu:
    canvas=page.locator('canvas[data-mesh="3d"]');page.wait_for_function("document.querySelector('canvas[data-mesh=\"3d\"]').dataset.backend==='webgl2'",timeout=10000)
    assert page.locator('.gpu-error').count()==0
    def shot():
     page.wait_for_timeout(120);return canvas.screenshot()
    initial=shot();assert len(Image.open(BytesIO(initial)).getcolors(10000000))>20
    adapter=canvas.evaluate("c=>{const gl=c.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)}")
    print('WebGL renderer:',adapter,flush=True)
    page.screenshot(path=str(output/'04-gpu-workspace.png'))
    page.locator('[data-vp=channel]').select_option('checker');checker=shot();assert initial!=checker
    page.screenshot(path=str(output/'04-uv-checker.png'))
    page.locator('[data-vp=channel]').select_option('roughness');rough=shot();assert rough!=checker
    page.locator('[data-vp=channel]').select_option('material');before=shot();box=canvas.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
    page.mouse.move(x,y);page.keyboard.down('Alt');page.mouse.down();page.mouse.move(x+55,y+25,steps=6);page.mouse.up();page.keyboard.up('Alt');assert shot()!=before
    before=shot();page.mouse.wheel(0,-120);assert shot()!=before
    page.keyboard.press('f');page.wait_for_timeout(120)
    uv=page.locator('canvas[data-mesh=uv]');before=uv.screenshot();uv.hover();page.mouse.wheel(0,-120);page.wait_for_timeout(120);assert before!=uv.screenshot()
    page.locator('[data-action=display-settings]').click();page.locator('#vp-metal').evaluate("e=>{e.value=1;e.dispatchEvent(new Event('input',{bubbles:true}))}");page.locator('#vp-rough').evaluate("e=>{e.value=.15;e.dispatchEvent(new Event('input',{bubbles:true}))}");page.locator('#vp-wire').check();page.locator('#vp-ortho').check();page.locator('#vp-isolate').check();page.locator('[data-action="camera:front"]').click();page.screenshot(path=str(output/'04-display-settings.png'));page.locator('.dialogfoot [data-action=close-dialog]').click();assert shot()!=initial
    page.locator('[data-action=display-settings]').click();page.locator('#vp-wire').uncheck();page.locator('#vp-ortho').uncheck();page.locator('#vp-isolate').uncheck();page.locator('[data-action="camera:perspective"]').click();page.locator('.dialogfoot [data-action=close-dialog]').click();page.wait_for_timeout(150)
    canvas.evaluate("c=>{const g=c.getContext('webgl2');window.testLose=g.getExtension('WEBGL_lose_context');window.testLose.loseContext()}");page.locator('.gpu-error').wait_for();page.wait_for_timeout(100);page.evaluate('window.testLose.restoreContext()');page.wait_for_function("!document.querySelector('.gpu-error')",timeout=15000);assert len(Image.open(BytesIO(shot())).getcolors(10000000))>20
    page.set_viewport_size({'width':1280,'height':720});page.wait_for_timeout(150);page.screenshot(path=str(output/'04-gpu-1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720
    print('CPU submit ms (last draw only, not GPU elapsed):',canvas.get_attribute('data-submit-ms'),flush=True)
   else:
    assert 'WEBGL2_UNAVAILABLE' in page.locator('.gpu-error').inner_text(),page.locator('.gpu-error').inner_text()
    print('SKIP WebGL pixel/context restoration and 3D camera tests: browser cannot create WebGL2 context.',flush=True)
    page.screenshot(path=str(output/'04-webgl-unavailable.png'))
    page.locator('[data-vp=channel]').select_option('checker');assert page.locator('[data-vp=channel]').input_value()=='checker'
    page.locator('[data-action=display-settings]').click();page.locator('#vp-metal').evaluate("e=>{e.value=1;e.dispatchEvent(new Event('input',{bubbles:true}))}");page.locator('#vp-wire').check();page.locator('#vp-ortho').check();page.locator('#vp-isolate').check();page.locator('[data-action="camera:front"]').click();page.screenshot(path=str(output/'04-display-settings.png'));page.locator('.dialogfoot [data-action=close-dialog]').click()
    page.locator('[data-action=display-settings]').click();assert page.locator('#vp-metal').input_value()=='1';assert page.locator('#vp-wire').is_checked();assert page.locator('#vp-ortho').is_checked();assert page.locator('#vp-isolate').is_checked();page.locator('.dialogfoot [data-action=close-dialog]').click()
    uv=page.locator('canvas[data-mesh=uv]');before=uv.screenshot();uv.hover();page.mouse.wheel(0,-120);page.wait_for_timeout(120);assert before!=uv.screenshot();before=uv.screenshot();box=uv.bounding_box();page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.down();page.mouse.move(box['x']+box['width']/2+25,box['y']+box['height']/2+15,steps=4);page.mouse.up();page.wait_for_timeout(120);assert before!=uv.screenshot()
    page.keyboard.press('f');page.set_viewport_size({'width':1280,'height':720});page.wait_for_timeout(150);page.screenshot(path=str(output/'04-webgl-unavailable-1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720
   page.keyboard.press('Control+z');title('Material Study');assert page.locator('.mesh-set').count()==0;page.keyboard.press('Control+Shift+z');title('Material Study *');assert page.locator('.mesh-set').count()==2;page.keyboard.press('Control+s');title('Material Study');doc=json.loads(file.read_text());assert len(doc['mesh']['triangleSlots'])==12;assert len(doc['textureSets'])==2
   (Path(d)/'cube.obj').unlink();menu('file','closeProject');title('Нет открытого проекта');rpc('testOpenPath','test.patina');menu('file','open');title('Material Study');assert page.locator('.mesh-set').count()==2;assert not errors,errors;b.close()
   print('PASS: new project, native-picker simulation, actual OBJ worker import, 2 material sets, selection and UV canvas, undo/redo, save, reopen after source deletion, 1440/1280 layout. Display controls, UV navigation, layout. WebGL checks reported separately. Actual Node backend via test bridge; not Electron E2E.')
 finally:
  proc.stdin.close();proc.wait(timeout=5)
