# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Actual renderer DOM, isolated Chromium and test preferences store (not native Electron)."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    def load(settings=None):
        page=b.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(root/'desktop/renderer/styles.css').read_text());page.add_style_tag(content=(root/'desktop/renderer/assets.css').read_text());page.evaluate('s=>{window.testStore=new Map();if(s)window.testStore.set("patina-preview-settings",JSON.stringify(s));Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:k=>testStore.get(k)??null,setItem:(k,v)=>testStore.set(k,v)}})}',settings);page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.workspace-frame').wait_for();return page,errors
    page,errors=load()
    def tab(name): return page.get_by_role('tab',name=name,exact=True)
    def group(name): return page.locator('.dock-group').filter(has=tab(name))
    def move(name,side_label):
        tab(name).click();group(name).locator('.dock-options-trigger').click();page.locator('.dock-options-menu:popover-open').get_by_role('button',name=side_label,exact=True).click()
    def menu():
        page.locator('[data-menu=window]').click();page.locator('.menu [data-action=workspace-manager]').click()
    def settings():return page.evaluate('JSON.parse(testStore.get("patina-preview-settings"))')
    move('Слои','Слева');assert group('Слои').get_attribute('data-side')=='left'
    move('Слои','Сверху');assert group('Слои').get_attribute('data-side')=='top'
    move('Ресурсы','Снизу');assert group('Ресурсы').get_attribute('data-side')=='bottom'
    # Drag tabs across sides and switch with keyboard.
    tab('Слои').drag_to(tab('Ресурсы'));assert group('Слои').get_attribute('data-side')=='bottom';assert group('Ресурсы').get_attribute('data-group')==group('Слои').get_attribute('data-group')
    tab('Слои').focus();page.keyboard.press('ArrowLeft');assert tab('Ресурсы').get_attribute('aria-selected')=='true'
    move('Свойства','Плавающая панель');float_panel=page.locator('.workspace-floating');assert float_panel.count()==1
    box=float_panel.bounding_box();grip=float_panel.locator('.float-grip').bounding_box();page.mouse.move(grip['x']+40,grip['y']+10);page.mouse.down();page.mouse.move(grip['x']+115,grip['y']+45,steps=5);page.mouse.up();moved=float_panel.bounding_box();assert moved['x']>box['x']+30 and moved['y']>box['y']+10,(box,moved)
    h=float_panel.locator('.float-resize').bounding_box();page.mouse.move(h['x']+10,h['y']+10);page.mouse.down();page.mouse.move(h['x']+60,h['y']+55,steps=5);page.mouse.up();resized=float_panel.bounding_box();assert resized['width']>moved['width']+25 and resized['height']>moved['height']+20
    # Save, reset and restore an actual named layout.
    menu();page.locator('.workspace-name input').fill('Studio Custom');page.locator('[data-ws-save]').click();assert page.locator('.workspace-preset-row').inner_text().startswith('Studio Custom');page.locator('[data-ws-builtins]').get_by_role('button',name='Рисование',exact=True).click();assert page.locator('.workspace-floating').count()==0
    menu();page.locator('.workspace-preset-row').get_by_role('button',name='Применить').click();assert page.locator('.workspace-floating').count()==1
    saved=settings();assert saved['workspaces'][0]['name']=='Studio Custom'
    page.set_viewport_size({'width':1280,'height':720});page.wait_for_timeout(100);frame=page.locator('.workspace-frame').bounding_box();floater=float_panel.bounding_box();assert floater['x']>=frame['x'] and floater['y']>=frame['y'] and floater['x']+floater['width']<=frame['x']+frame['width']+1 and floater['y']+floater['height']<=frame['y']+frame['height']+1
    assert page.locator('.status').bounding_box()['y']+24<=720;assert not errors,errors
    page.screenshot(path='/tmp/patina134-workspace.png');page.close()
    page,errors=load(saved);assert page.locator('.workspace-floating').count()==1;assert group('Ресурсы').get_attribute('data-side')=='bottom';menu();page.locator('.workspace-preset-row').get_by_role('button',name='Удалить').click();assert not settings()['workspaces'];assert not errors,errors
    b.close();print('PASS: all four sides, cross-side tab drag, keyboard navigation, float move/resize, bounds after viewport resize, named preset restore/delete, reload.')
