# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Chromium dialog smoke with real file export via Node controller, no Electron required."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import subprocess, tempfile, os, json
root=Path(__file__).resolve().parents[1]
renderer=root/'desktop/renderer'
with tempfile.TemporaryDirectory() as d:
    # A true document snapshot plus real export controller; native directory picker is substituted.
    code='''import {History,createDocument} from './packages/document/document.mjs';import {importMesh} from './packages/mesh/import.mjs';import {resolve} from 'node:path';import {createExportController} from './desktop/main/export-controller.mjs';import {createInterface} from 'node:readline';const h=new History(createDocument({name:'Export test',resolution:256,normalConvention:'opengl'}));h.importMesh((await importMesh(resolve('assets/starter/mesh/two-material-cube.obj'))).mesh);h.layer({op:'add',slot:0,type:'fill',name:'Fill',parent:null,index:0});const s={document:h.doc,revision:'r',dirty:false,recents:[]};const c=createExportController({getProject:()=>s,dialogs:{showOpenDialog:async()=>({filePaths:[process.argv[1]]})}});for await(const line of createInterface({input:process.stdin})){try{const {action,args}=JSON.parse(line);console.log(JSON.stringify(action==='get'?s:await c.start(...args)));}catch(e){console.log(JSON.stringify({error:e.message}));}}'''
    bridge=root/'tests'/'_export-ui-temp.mjs'
    # Relative imports in the bridge are rooted at the project.
    bridge.write_text(code.replace("'./packages/","'../packages/").replace("'./desktop/","'../desktop/").replace('process.argv[1]','process.argv[2]'))
    proc=subprocess.Popen(['node',str(bridge),d],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def rpc(action,args=None):
        proc.stdin.write(json.dumps({'action':action,'args':args})+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
            page=browser.new_page(viewport={'width':1280,'height':720});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('testRpc',rpc)
            page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text())
            page.evaluate('''()=>{window.patina={get:async()=>({settings:{locale:'ru'},sdk:'offline',maximized:false}),save:async p=>p,projectGet:()=>testRpc('get'),project:()=>{},window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{},onRecovery:()=>{},exportTextures:{start:async(...a)=>{const r=await testRpc('export',a);if(r.error)throw Error(r.error);return r;},cancel:()=>{},subscribe:()=>()=>{}}}}''')
            page.evaluate('(async()=>{'+bundle(root)+'})()')
            page.locator('canvas[data-mesh=uv]').wait_for();page.keyboard.press('Control+Shift+e');page.locator('#export-preset').wait_for();page.locator('#export-preset').select_option('unreal');page.locator('[data-export-slot="1"]').uncheck();page.locator('[data-export-tab="outputs"]').click();page.locator('#export-template').fill('same');assert page.locator('#export-start').is_disabled();page.locator('#export-template').fill('{project}_{set}_{channel}');page.locator('[data-export-tab="list"]').click();assert page.locator('.export-file').count()==6;page.locator('#export-start').click();page.wait_for_function('document.querySelector("#export-message").textContent.includes("Готово")');assert len(list(Path(d).rglob('*.png')))==6;page.locator('#export-close').click();assert not page.locator('#modal').is_visible();assert not errors,errors;browser.close();print('PASS: export UI, preset, set selection, collision detection, real worker PNG output, close.')
    finally:
        proc.stdin.close();proc.wait(timeout=5);bridge.unlink(missing_ok=True)
