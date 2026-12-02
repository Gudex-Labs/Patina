# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
import os
import re,base64
root=Path(__file__).resolve().parents[1]/'desktop/renderer'
output=Path(os.environ.get('PATINA_SCREENSHOTS','screenshots'));output.mkdir(exist_ok=True,parents=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 # Isolated document harness: no network or URL navigation. Browser policy
 # blocks HTTP navigation in the container. A Map substitutes localStorage;
 # production filesystem persistence is covered separately by Node tests.
 page.evaluate("""() => {const store=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}})}""")
 def load():
  page.set_content('<div id="app"></div><dialog id="modal"></dialog>')
  page.add_style_tag(content=(root/'styles.css').read_text())
  # Load the exact packaged PNG as a data URL only in the isolated harness.
  icon=base64.b64encode((root/'../../assets/brand/patina-32.png').read_bytes()).decode('ascii')
  from ui_bundle import bundle
  script=bundle(root.parents[1])
  page.evaluate('(async()=>{'+script+'})()')
 load();page.locator('.workspace').wait_for(timeout=5000);page.wait_for_function("document.querySelector('.brand').naturalWidth === 32");
 active=page.locator('[data-action="layout-painting"]');assert active.evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(65, 65, 70)';assert active.evaluate("e=>getComputedStyle(e).borderTopColor")=='rgba(0, 0, 0, 0)';active.hover();assert active.evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(73, 73, 78)';assert active.evaluate("e=>getComputedStyle(e).borderTopColor")=='rgba(0, 0, 0, 0)';page.mouse.move(600,150);page.screenshot(path=str(output/'1440x900.png'))
 page.locator('[data-action="prefs"]').click();page.locator('#locale').select_option('en');page.locator('[data-action="apply-prefs"]').click();page.wait_for_timeout(150);assert page.locator('[data-menu="file"]').inner_text()=='File';assert page.evaluate("JSON.parse(localStorage.getItem('patina-preview-settings')).locale")=='en'
 page.locator('[data-action="layout-classic"]').click();assert page.locator('.center .assets').is_visible();page.locator('[data-action="layout-painting"]').click();page.wait_for_timeout(100)
 s=page.locator('[data-split="left"]').bounding_box();page.mouse.move(s['x']+2,s['y']+100);page.mouse.down();page.mouse.move(s['x']+52,s['y']+100,steps=5);page.mouse.up();page.wait_for_timeout(100);assert page.locator('.assets').bounding_box()['width']>280;assert page.evaluate("JSON.parse(localStorage.getItem('patina-preview-settings')).left")>280
 page.locator('.toolbar [data-action="view-2d"]').click();assert page.locator('[data-view="3d"]').count()==0;page.locator('.toolbar [data-action="view-both"]').click();assert page.locator('[data-view]').count()==2
 page.locator('[data-menu="window"]').click();page.locator('.menu [data-action="reset"]').click();page.wait_for_timeout(100);page.set_viewport_size({'width':1280,'height':720});page.screenshot(path=str(output/'1280x720.png'));assert page.locator('.status').bounding_box()['y']+24<=720;assert page.locator('.center').bounding_box()['width']>400;assert not errors,errors
 print('PASS: packaged icon decode, neutral selected/hover styles, locale/settings DTO, classic shelf, resize/settings DTO, viewport switching, reset, 1440x900 and 1280x720; no page errors. Isolated DOM harness; not Electron or full navigation.');b.close()
