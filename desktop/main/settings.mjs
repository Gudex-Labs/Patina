// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {shortcutDefaults,brushDefaults,normalizeShortcuts,normalizeBrush,validateShortcuts,validateBrush,projectDefaults,normalizeProjectDefaults,validateProjectDefaults} from '../renderer/preference-model.mjs';
import {normalizeWorkspace,normalizeWorkspaces,workspacePanels,workspaceSides} from '../renderer/workspace-layout.mjs';
import {defaultDock,normalizeDock} from '../renderer/dock-layout.mjs';
import {readFile,mkdir,open,rename,unlink} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
export const defaults=Object.freeze({locale:'ru',scale:100,layout:'painting',assets:true,inspector:true,left:250,right:330,split:50,view:'both',dock:defaultDock(),workspaces:[],shortcuts:{...shortcutDefaults},brush:{...brushDefaults},newProject:{...projectDefaults}});
export function normalize(input={}){
 const o=input&&typeof input==='object'?input:{};
 const num=(v,d,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.round(Math.max(min,Math.min(max,v))):d;
 return {locale:['ru','en'].includes(o.locale)?o.locale:defaults.locale,scale:[100,125,150,200].includes(o.scale)?o.scale:100,layout:['painting','uv','baking','classic'].includes(o.layout)?o.layout:'painting',assets:typeof o.assets==='boolean'?o.assets:true,inspector:typeof o.inspector==='boolean'?o.inspector:true,left:num(o.left,250,180,360),right:num(o.right,330,240,440),split:num(o.split,50,20,80),view:['both','3d','2d'].includes(o.view)?o.view:'both',dock:o.dock?.version===2?normalizeWorkspace(o.dock):normalizeDock(o.dock),workspaces:normalizeWorkspaces(o.workspaces),shortcuts:normalizeShortcuts(o.shortcuts),brush:normalizeBrush(o.brush),newProject:normalizeProjectDefaults(o.newProject)};
}
export function createSettings(file){
 let current={...defaults},queue=Promise.resolve();
 return {async load(){try{current=normalize(JSON.parse(await readFile(file,'utf8')));}catch(e){if(e.code!=='ENOENT')console.error('Patina: preferences unreadable; defaults used');}return {...current};},get(){return {...current};},set(patch){if(!patch||typeof patch!=='object'||Array.isArray(patch))return Promise.reject(Error('Invalid preferences'));const next=normalize({...current,...patch});current=next;const job=queue.catch(()=>{}).then(async()=>{await mkdir(dirname(file),{recursive:true});const tmp=file+'.'+randomUUID()+'.tmp';try{const fd=await open(tmp,'wx',0o600);try{await fd.writeFile(JSON.stringify(next,null,2));await fd.sync();}finally{await fd.close();}await rename(tmp,file);}finally{await unlink(tmp).catch(()=>{});}return {...next};});queue=job;return job;},flush(){return queue;}};
}

// IPC DTO: explicit allowlist and a bounded nested dock structure.
export function validatePreferencesPatch(p){
 const plain=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
 const keys=['locale','scale','layout','assets','inspector','left','right','split','view','dock','workspaces','shortcuts','brush','newProject'];
 const invalid=()=>{throw Error('Invalid preferences DTO');};
 if(!plain(p)||Object.keys(p).length>keys.length)invalid();
 for(const [k,v] of Object.entries(p)){
  if(!keys.includes(k))invalid();
  if(k==='newProject'){validateProjectDefaults(v);continue;}if(k==='shortcuts'){validateShortcuts(v);continue;}if(k==='brush'){validateBrush(v);continue;}
  if(k==='workspaces'){if(!Array.isArray(v)||v.length>8)invalid();const normalized=normalizeWorkspaces(v);if(normalized.length!==v.length)invalid();for(const x of v){if(!plain(x)||Object.keys(x).some(k=>!['name','dock','left','right','split','view','layout','assets','inspector'].includes(k))||typeof x.name!=='string'||x.name.length>48||!x.dock)invalid();validatePreferencesPatch({dock:x.dock,left:x.left,right:x.right,split:x.split,view:x.view,layout:x.layout,assets:x.assets,inspector:x.inspector});}continue;}
  if(k!=='dock'){if(!['string','number','boolean'].includes(typeof v)||(typeof v==='string'&&v.length>32)||(typeof v==='number'&&!Number.isFinite(v)))invalid();continue;}
  if(v?.version===2){
   if(!plain(v)||Object.keys(v).length!==5||!Array.isArray(v.groups)||v.groups.length>5||!Array.isArray(v.closed)||v.closed.length>5||!v.closed.every(k=>workspacePanels.includes(k))||![v.top,v.bottom].every(n=>Number.isFinite(n)&&n>=.12&&n<=.44))invalid();
   const all=[...v.closed];for(const g of v.groups){if(!plain(g)||!workspaceSides.includes(g.side)||Object.keys(g).length!==(g.side==='float'?5:4)||!Array.isArray(g.tabs)||!g.tabs.length||g.tabs.length>5||!g.tabs.every(k=>workspacePanels.includes(k))||!g.tabs.includes(g.active)||!Number.isFinite(g.weight)||g.weight<.25||g.weight>20)invalid();if(g.side==='float'){const r=g.rect;if(!plain(r)||Object.keys(r).length!==4||!['x','y','w','h'].every(k=>Number.isFinite(r[k]))||r.x<0||r.x>1||r.y<0||r.y>1||r.w<180||r.w>1400||r.h<140||r.h>1000)invalid();}all.push(...g.tabs);}
   if(new Set(all).size!==all.length||all.length!==5)invalid();continue;
  }
  const validTab=x=>['texture','layers','properties','baking'].includes(x);
  if(!plain(v)||Object.keys(v).length!==2||!Array.isArray(v.groups)||v.groups.length>4||!Array.isArray(v.closed)||v.closed.length>4||!v.closed.every(validTab))invalid();
  const all=[...v.closed];
  for(const g of v.groups){if(!plain(g)||Object.keys(g).length!==3||!Array.isArray(g.tabs)||!g.tabs.length||g.tabs.length>4||!g.tabs.every(validTab)||!g.tabs.includes(g.active)||!Number.isFinite(g.weight)||g.weight<.25||g.weight>20)invalid();all.push(...g.tabs);}
  if(new Set(all).size!==all.length||all.length!==4)invalid();
 }
 return p;
}
