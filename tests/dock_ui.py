# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(root/'desktop/renderer/styles.css').read_text());page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace-right .dock-group').first.wait_for()
 assert page.locator('.workspace-right .dock-group').count()==3
 def tab(name):return page.get_by_role('tab',name=name,exact=True)
 tab('Запекание').click();assert tab('Запекание').get_attribute('aria-selected')=='true';assert page.get_by_role('button',name='Открыть запекание…').is_disabled()
 page.locator('.workspace-right .dock-group').last.locator('.dock-close').click();assert tab('Запекание').count()==0
 page.get_by_role('button',name='+ Запекание',exact=True).click();assert tab('Запекание').count()==1
 tab('Запекание').drag_to(tab('Слои'));assert page.locator('.workspace-right .dock-group').count()==3
 assert tab('Запекание').get_attribute('aria-selected')=='true'
 tab('Слои').click();assert tab('Слои').get_attribute('aria-selected')=='true'
 splitter=page.locator('.dock-hsplit').first;before=page.locator('.workspace-right .dock-group').first.bounding_box()['height'];splitter.focus();page.keyboard.press('ArrowDown');after=page.locator('.workspace-right .dock-group').first.bounding_box()['height'];assert after>before,(before,after)
 page.locator('[data-menu=edit]').click();page.locator('.menu [data-action=prefs]').click();page.locator('#pref-left').fill('300');page.locator('[data-action=apply-prefs]').click();assert page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--left").trim()')=='300px'
 page.locator('[data-menu=window]').click();page.locator('.menu [data-action=reset-dock]').click();assert page.locator('.workspace-right .dock-group').count()==3;assert tab('Свойства').get_attribute('aria-selected')=='true'
 page.set_viewport_size({'width':1280,'height':720});assert page.locator('.status').bounding_box()['y']+24<=720
 assert not errors,errors;b.close();print('PASS: tab switching, close/reopen, drag grouping, keyboard height resize, preferences and reset, 1280 layout')
