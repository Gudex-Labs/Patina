# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Real document service + Chromium UI; native pickers and confirmation simulated."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import json, os, subprocess, tempfile, shutil
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as d:
    directory=Path(d)
    shutil.copyfile(root/'assets/starter/mesh/two-udim.obj',directory/'tile.obj')
    (directory/'replacement.obj').write_text((directory/'tile.obj').read_text().replace('v -1 -1 0','v -2 -1 0'))
    proc=subprocess.Popen(['node',str(root/'tests/project-ui-bridge.mjs'),d],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def rpc(command,payload=None):
        proc.stdin.write(json.dumps({'command':command,'payload':payload})+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
    try:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1280,'height':720});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('testRpc',rpc)
            page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(root/'desktop/renderer/styles.css').read_text());page.evaluate('''()=>{let settings={locale:'ru'};window.patina={get:async()=>({settings,sdk:'offline',maximized:false}),save:async p=>settings={...settings,...p},projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{},onRecovery:()=>{}}}''')
            page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace').wait_for()
            def menu(action):
                page.locator('[data-menu="file"]').click();page.locator(f'.menu [data-action="{action}"]').click()
            def wait_slots(): page.locator('[data-action="texture-slot:1"]').wait_for()
            menu('new');page.locator('#project-name').fill('UDIM demo');page.locator('#project-resolution').select_option('256');page.locator('#project-form button[type=submit]').click();page.wait_for_function('document.querySelector(".center-title").textContent==="UDIM demo *"')
            rpc('testOpenPath','tile.obj');menu('importUDIM');wait_slots();assert '1001' in page.locator('[data-action="texture-slot:0"]').inner_text();assert '1002' in page.locator('[data-action="texture-slot:1"]').inner_text()
            page.locator('[data-action="texture-slot:1"]').click();assert page.locator('[data-action="texture-slot:1"]').get_attribute('aria-pressed')=='true'
            rpc('testResponse',0);rpc('testOpenPath','replacement.obj');menu('replaceMesh');page.wait_for_function('document.querySelector(".mesh-filename").textContent==="replacement.obj"');assert min(rpc('get')['document']['mesh']['positions'][::3])==-2
            page.keyboard.press('Control+z');page.wait_for_function('document.querySelector(".mesh-filename").textContent==="tile.obj"');assert rpc('get')['document']['mesh']['udimTiles'][1]['tile']==1002
            assert not errors,errors;b.close();print('PASS: UDIM menu, tile selection, replacement, geometry change, undo, 1280x720; simulated native pickers.')
    finally:
        proc.stdin.close();proc.wait(timeout=5)
