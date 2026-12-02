# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Deterministic Chromium test of thumbnail queue teardown (not native Electron)."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
source=(root/'desktop/renderer/asset-pane.mjs').read_text().replace('export function createAssetPane','function createAssetPane')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content('<main id="assets"></main>')
    page.evaluate('''()=>{window.calls=[];window.pending=[];window.observers=[];window.IntersectionObserver=class{constructor(cb){this.cb=cb;this.targets=[];this.disconnected=false;observers.push(this)}observe(t){this.targets.push(t)}unobserve(t){}disconnect(){this.disconnected=true}fire(){this.cb(this.targets.map(target=>({target,isIntersecting:true})))}};}''')
    page.evaluate('''()=>{'''+source+'''
      const items=Array.from({length:6},(_,i)=>({id:String(i).repeat(64),type:'material',name:'Material '+i,category:'Metal',tags:[],favorite:false}));
      window.pane=createAssetPane({api:{assetsList:async()=>items,assetThumbnail:id=>{calls.push(id);return new Promise(resolve=>pending.push(resolve))}}});pane.mount(document.querySelector('#assets'));
    }''')
    page.wait_for_function('document.querySelectorAll("[data-asset-thumb]").length===6')
    page.evaluate('()=>observers.at(-1).fire()')
    page.wait_for_function('calls.length===2')
    page.evaluate('''()=>{window.dispatchEvent(new Event('pagehide'));for(const resolve of pending.splice(0))resolve(null);observers.at(-1).fire()}''')
    page.wait_for_timeout(150)
    assert page.evaluate('calls.length')==2
    assert page.evaluate('observers.at(-1).disconnected')
    assert not errors,errors
    browser.close()
print('PASS: two active thumbnail requests, four queued; pagehide drains queue and prevents additional IPC calls.')
