# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Optional real service/Chromium interface test; no Electron, no hardware WebGL claim."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import subprocess,tempfile,os,json
root=Path(__file__).resolve().parents[1];renderer=root/'desktop/renderer'
with tempfile.TemporaryDirectory() as directory:
    proc=subprocess.Popen(['node',str(root/'tests/smart-ui-bridge.mjs'),directory],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def rpc(command,payload=None):
        proc.stdin.write(json.dumps({'command':command,'payload':payload})+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
            page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('testRpc',rpc)
            page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text())
            page.evaluate('''()=>{window.patina={get:async()=>({settings:{locale:'en'},sdk:'offline',maximized:false}),save:async p=>p,projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{},onRecovery:()=>{}};window.patinaAssets=Object.fromEntries(['assetsList','assetThumbnail','assetStatus','assetApply','assetEdit','assetExport','assetImport','assetRemove','assetSeed','assetCancel','assetSaveSmart'].map(k=>[k,(...a)=>testRpc(k,a)]));}''')
            page.evaluate('(async()=>{'+bundle(root)+'})()')
            page.locator('.asset-results .asset-card').first.wait_for();page.locator('.asset-controls select').first.select_option('smart-material');page.wait_for_function('document.querySelectorAll(".asset-card").length===120')
            page.locator('input[type=search]').fill('Verdigris copper');page.wait_for_function('document.querySelectorAll(".asset-card").length===1');page.locator('.asset-preview').click();page.get_by_role('button',name='Apply',exact=True).click()
            page.wait_for_function('document.querySelectorAll(".layer-row").length===4 && !document.querySelector(".layer-tools button").disabled');state=rpc('get');assert state['document']['version']==8
            group=state['document']['layerStacks'][0][0];layer=group['children'][1];page.locator('[data-action="layer:select-mask:'+layer['id']+'"]').click();page.locator('[data-generator="scale"]').wait_for();canvas=page.locator('canvas[data-mesh=uv]');page.wait_for_timeout(200);before=canvas.screenshot();page.locator('[data-generator="scale"]').fill('27');page.locator('[data-generator="scale"]').press('Tab');page.wait_for_function('document.querySelector("[data-generator=scale]")?.value==="27" && !document.querySelector(".layer-tools button").disabled');page.wait_for_timeout(200)
            assert rpc('get')['document']['layerStacks'][0][0]['children'][1]['mask']['generator']['scale']==27;assert before!=canvas.screenshot();page.locator('[data-action="layer:select:'+group['id']+'"]').click();page.locator('[data-action="save-smart-material"]').click();page.wait_for_function('!document.querySelector(".layer-tools button").disabled');assert len(rpc('assetsList',[{'category':'Custom'}]))==1;assert not errors,errors
            browser.close();print('PASS: catalog filter/search, apply smart material, layer tree, generator edits and real UV pixel change.')
    finally:
        proc.stdin.close();proc.wait(timeout=5)
