# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
import re,base64,json,os,subprocess,tempfile
root=Path(__file__).resolve().parents[1]; renderer=root/'desktop/renderer'; output=root/'screenshots';output.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as d:
 proc=subprocess.Popen(['node',str(root/'tests/project-ui-bridge.mjs'),d],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
 def rpc(command,payload=None):
  proc.stdin.write(json.dumps({'command':command,'payload':payload})+'\n');proc.stdin.flush();line=proc.stdout.readline();assert line;return json.loads(line)
 try:
  with sync_playwright() as p:
   b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.expose_function('testRpc',rpc)
   page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text());page.evaluate('''()=>{let settings={locale:'ru'};window.patina={get:async()=>({settings,sdk:'offline',maximized:false}),save:async p=>settings={...settings,...p},projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{}}}''')
   from ui_bundle import bundle;page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace').wait_for()
   def menu(menu,action):
    page.locator(f'[data-menu="{menu}"]').click();page.locator(f'.menu [data-action="{action}"]').click()
   def title(expected):page.wait_for_function('(s)=>document.querySelector(".center-title").textContent===s',arg=expected)
   page.locator('.welcome [data-action="new"]').click();page.locator('#project-name').fill('Material Study');page.screenshot(path=str(output/'02-new-project.png'));page.locator('#project-form button[type=submit]').click();title('Material Study *');page.wait_for_function('document.querySelector(".project-properties")!==null');page.screenshot(path=str(output/'02-project-workspace.png'))
   menu('file','save');title('Material Study');file=Path(d)/'test.patina';assert json.loads(file.read_text())['metadata']['name']=='Material Study'
   page.locator('.project-properties [data-action="projectSettings"]').click();page.locator('#project-name').fill('Material Study II');page.locator('#project-resolution').select_option('1024');page.locator('#project-form button[type=submit]').click();title('Material Study II *');page.keyboard.press('Control+z');title('Material Study');page.keyboard.press('Control+Shift+z');title('Material Study II *');page.keyboard.press('Control+s');title('Material Study II');assert json.loads(file.read_text())['metadata']['resolution']==1024;assert json.loads((Path(d)/'test.patina.bak').read_text())['metadata']['name']=='Material Study'
   menu('file','closeProject');title('Нет открытого проекта');page.locator('.welcome [data-action="recent"]').click();page.screenshot(path=str(output/'02-recent-projects.png'));page.locator('.recent-list button').click();title('Material Study II');assert page.locator('.project-properties').is_visible()
   # Corrupt file error must keep current document intact.
   (Path(d)/'bad.patina').write_text('{');rpc('testOpenPath','bad.patina');menu('file','open');page.locator('dialog[open]').wait_for();assert 'повреждённый' in page.locator('dialog').inner_text();title('Material Study II');page.locator('dialog [data-action="close-dialog"]').last.click();assert (Path(d)/'bad.patina').read_text()=='{'
   # Save As separate file; save after name with markup is escaped by renderer.
   page.locator('.project-properties [data-action="projectSettings"]').click();page.locator('#project-name').fill('<b>Test</b>');page.locator('#project-form button[type=submit]').click();title('<b>Test</b> *');assert page.locator('.center-title b').count()==0;rpc('testSavePath','copy.patina');menu('file','saveAs');title('<b>Test</b>');assert json.loads((Path(d)/'copy.patina').read_text())['metadata']['name']=='<b>Test</b>';assert json.loads(file.read_text())['metadata']['name']=='Material Study II';
   page.set_viewport_size({'width':1280,'height':720});page.screenshot(path=str(output/'02-project-1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720;assert not errors,errors;b.close()
   print('PASS: new form, real filesystem save/backup, configuration, undo/redo hotkeys, recent reopen, corrupt file protection, escaped user name, Save As, 1440/1280 layout. Actual Node backend via test bridge; native dialogs simulated; not Electron E2E.')
 finally:
  proc.stdin.close();proc.wait(timeout=5)
