# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_bundle import bundle
import os,json
root=Path(__file__).resolve().parents[1]
paths={'terms':'packaging/legal/TERMS-DRAFT.txt','privacy':'packaging/legal/PRIVACY-DRAFT.txt','thirdParty':'packaging/legal/THIRD-PARTY-DRAFT.txt','mit':'LICENSE','assets':'ASSET-LICENSE.txt','notices':'NOTICE'}
docs={k:{'text':(root/v).read_text(),'draft':v.endswith('-DRAFT.txt')} for k,v in paths.items()}
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=b.new_page(viewport={'width':1280,'height':720});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<div id="app"></div><dialog id="modal"></dialog>');page.add_style_tag(content=(root/'desktop/renderer/styles.css').read_text());page.add_style_tag(content=(root/'desktop/renderer/assets.css').read_text());page.evaluate('''(docs)=>{const empty={document:null,dirty:false,recents:[]};window.patina={get:async()=>({settings:{locale:'ru'},sdk:'offline',maximized:false,nativeZoom:true,version:'0.1.0'}),projectGet:async()=>empty,onSdk:()=>{},onSettings:()=>{},onMaximized:()=>{},legalDocument:async id=>{if(id==='terms')await new Promise(r=>setTimeout(r,150));return docs[id]}}}''',docs);page.evaluate('(async()=>{'+bundle(root)+'})()');page.locator('.polished-welcome').wait_for();page.locator('[data-menu=help]').click();page.locator('[data-action=about]').click();page.locator('#about-legal').wait_for();page.get_by_role('button',name='MIT License',exact=True).click();page.wait_for_function("document.querySelector('.legal-text').textContent.startsWith('MIT License')");page.wait_for_timeout(200);assert page.locator('.legal-text').inner_text().startswith('MIT License');assert page.locator('.legal-status').inner_text()==''
 for id,label in [('privacy','Политика конфиденциальности'),('assets','Лицензия ресурсов'),('thirdParty','Сторонние компоненты'),('notices','Авторские права и уведомления'),('terms','Условия использования')]:
  page.get_by_role('button',name=label,exact=True).click();page.wait_for_function('(text)=>document.querySelector(".legal-text").textContent===text',arg=docs[id]['text']);assert page.locator('.legal-text').locator('img').count()==0
 assert 'не вступила в силу' in page.locator('.legal-status').inner_text();assert page.locator('.legal-text').evaluate('e=>e.scrollHeight>e.clientHeight');page.locator('.dialogfoot [data-action=close-dialog]').click();assert not page.locator('#modal').is_visible();assert not errors,errors;b.close();print('PASS: About menu, six legal documents, draft status, scroll, stale response guard and close.')
