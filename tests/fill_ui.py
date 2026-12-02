# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Optional Chromium harness: actual project service, precomputed RGB map; no PNG dependency."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import subprocess, tempfile, os, json
root=Path(__file__).resolve().parents[1]
renderer=root/'desktop/renderer'
with tempfile.TemporaryDirectory() as directory:
    file=Path(directory)/'test.patina'
    code='''import {History,createDocument,encode} from './packages/document/document.mjs';import {importMesh} from './packages/mesh/import.mjs';import {writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
const h=new History(createDocument({name:'Textured UI',resolution:256,normalConvention:'opengl'}));h.importMesh((await importMesh(resolve('assets/starter/mesh/two-material-cube.obj'))).mesh);h.layer({op:'add',slot:0,type:'fill',name:'Texture',parent:null,index:0});const id=h.doc.layerStacks[0][0].id,data=Buffer.alloc(256**2*3);for(let i=0;i<256**2;i++){data[i*3]=i%256<128?255:0;data[i*3+1]=i%256<128?0:255;}h.layer({op:'material-textures',slot:0,id,values:{},maps:{baseColor:{resolution:256,data:data.toString('base64'),image:{mime:'image/png',data:'AAAA'},map:{kind:'texture',image:'a'.repeat(64),projection:'uv',colorSpace:'linear',filter:'nearest',scale:[1,1],offset:[0,0],rotation:0}}}});await writeFile(process.argv[1],encode(h.doc));'''
    subprocess.run(['node','--input-type=module','-e',code,str(file)],cwd=root,check=True)
    proc=subprocess.Popen(['node',str(root/'tests/project-ui-bridge.mjs'),directory],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    def rpc(command,payload=None):
        proc.stdin.write(json.dumps({'command':command,'payload':payload})+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
    try:
        assert rpc('open')['ok']
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
            page=browser.new_page(viewport={'width':1440,'height':900}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.expose_function('testRpc',rpc)
            page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(renderer/'styles.css').read_text())
            page.evaluate('''()=>{window.patina={get:async()=>({settings:{locale:'ru'},sdk:'offline',maximized:false}),save:async p=>p,projectGet:()=>testRpc('get'),project:(a,p)=>testRpc(a,p),window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{},onRecovery:()=>{}}}''')
            page.evaluate('(async()=>{'+bundle(root)+'})()')
            page.locator('[data-fill-map="projection"]').wait_for();assert page.locator('[data-fill-map="projection"]').input_value()=='uv'
            canvas=page.locator('canvas[data-mesh=uv]');page.wait_for_timeout(150);before=canvas.screenshot()
            page.locator('[data-action="fill-map-clear"]').click();page.wait_for_function('!document.querySelector("[data-fill-map]") && !document.querySelector(".layer-tools button").disabled');page.wait_for_timeout(150)
            assert before!=canvas.screenshot();assert not rpc('get')['document']['layerStacks'][0][0].get('fillMaps')
            page.keyboard.press('Control+z');page.locator('[data-fill-map="projection"]').wait_for();assert rpc('get')['document']['layerStacks'][0][0].get('fillMaps');assert not errors,errors
            browser.close();print('PASS: v7 texture display, projection controls, remove map, UV pixels and undo via real project service.')
    finally:
        proc.stdin.close();proc.wait(timeout=5)
