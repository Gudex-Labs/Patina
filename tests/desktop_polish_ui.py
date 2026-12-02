# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900});page.set_default_timeout(4000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(root/'desktop/renderer/styles.css').read_text());page.add_style_tag(content=(root/'desktop/renderer/assets.css').read_text());page.evaluate('''()=>{let settings={locale:'en'};const recent={id:'a'.repeat(64),name:'<b>Workshop</b>',file:'Test.patina'};const empty={document:null,dirty:false,canUndo:false,canRedo:false,recents:[recent]};window.calls=[];window.patina={get:async()=>({settings,sdk:'offline',maximized:false,nativeZoom:true}),save:async p=>settings={...settings,...p},projectGet:async()=>empty,project:async(name,payload)=>{calls.push([name,payload]);return {ok:true,state:empty}},window:()=>{},onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{}}}''');page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.polished-welcome').wait_for();assert page.locator('.welcome-recent strong').inner_text()=='<b>Workshop</b>';assert page.locator('.welcome-recent b').count()==0
 page.locator('.welcome-recent').click();page.wait_for_function('calls.length===1');assert page.evaluate('calls[0]')==['recent','a'*64]
 page.locator('[data-menu=file]').focus();page.keyboard.press('ArrowDown');assert page.locator(':focus').get_attribute('data-action')=='new';page.keyboard.press('ArrowDown');assert page.locator(':focus').get_attribute('data-action')=='open';page.keyboard.press('End');assert page.locator(':focus').get_attribute('data-action')=='quit';page.keyboard.press('ArrowRight');assert page.locator(':focus').get_attribute('data-action')=='prefs';page.keyboard.press('Escape');assert page.locator('.menubar .menu').count()==0;assert page.locator(':focus').get_attribute('data-menu')=='edit'
 page.locator('.toolbar [data-action=view-2d]').click();page.locator('.polished-welcome').wait_for();assert page.locator('[data-view="3d"]').count()==0;page.locator('.toolbar [data-action=view-both]').click();page.set_viewport_size({'width':1280,'height':720});assert page.locator('.status').bounding_box()['y']+page.locator('.status').bounding_box()['height']<=721;assert page.locator('.polished-welcome').bounding_box()['width']>120
 page.screenshot(path='/tmp/patina14-welcome.png');assert not errors,errors;b.close();print('PASS: welcome/recent safe text and known ID, keyboard menu navigation and focus, UV-only welcome, 1280x720 layout.')
