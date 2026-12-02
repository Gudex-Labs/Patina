// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('patinaAssets',Object.freeze({
  assetsList:filters=>ipcRenderer.invoke('patina:assets-list',filters),
  assetThumbnail:id=>ipcRenderer.invoke('patina:asset-thumbnail',id),
  assetImport:options=>ipcRenderer.invoke('patina:asset-import',options),
  assetCancel:()=>ipcRenderer.invoke('patina:asset-cancel'),
  assetSeed:()=>ipcRenderer.invoke('patina:asset-seed'),
  assetEdit:(id,patch)=>ipcRenderer.invoke('patina:asset-edit',id,patch),
  assetStatus:id=>ipcRenderer.invoke('patina:asset-status',id),
  assetRelink:id=>ipcRenderer.invoke('patina:asset-relink',id),
  assetRemove:id=>ipcRenderer.invoke('patina:asset-remove',id),
  assetExport:id=>ipcRenderer.invoke('patina:asset-export',id),
  assetApply:(id,target)=>ipcRenderer.invoke('patina:asset-apply',id,target),
  assetSaveSmart:target=>ipcRenderer.invoke('patina:asset-save-smart',target)
}));
function subscribe(channel,fn){if(typeof fn!=='function')throw TypeError('Expected function');const handler=(_e,value)=>fn(value);ipcRenderer.on(channel,handler);return()=>ipcRenderer.removeListener(channel,handler);}
const sdk=Object.freeze({
 info:()=>ipcRenderer.invoke('patina:sdk-info'),updates:()=>ipcRenderer.invoke('patina:sdk-updates'),openPage:()=>ipcRenderer.invoke('patina:sdk-open-page'),openUpdates:()=>ipcRenderer.invoke('patina:sdk-open-updates'),register:id=>id===undefined?ipcRenderer.invoke('patina:sdk-register'):ipcRenderer.invoke('patina:sdk-register',id),recent:()=>ipcRenderer.invoke('patina:sdk-recent'),workspaces:()=>ipcRenderer.invoke('patina:sdk-workspaces'),openWorkspace:id=>ipcRenderer.invoke('patina:sdk-open-workspace',id),resources:()=>ipcRenderer.invoke('patina:sdk-resources'),importResource:id=>ipcRenderer.invoke('patina:sdk-import-resource',id)
});
const bake=Object.freeze({
  start:request=>ipcRenderer.invoke('patina:bake-start',request),
  cancel:()=>ipcRenderer.invoke('patina:bake-cancel'),
  describe:documentId=>ipcRenderer.invoke('patina:bake-describe',documentId),
  preview:request=>ipcRenderer.invoke('patina:bake-preview',request),
  subscribe:listener=>subscribe('patina:bake-progress',listener),
  advanced:Object.freeze({
    choose:request=>ipcRenderer.invoke('patina:bake-source-choose',request),
    clear:request=>ipcRenderer.invoke('patina:bake-source-clear',request),
    describe:documentId=>ipcRenderer.invoke('patina:bake-source-describe',documentId)
  })
});
contextBridge.exposeInMainWorld('patina',Object.freeze({bake,sdk,legalDocument:id=>ipcRenderer.invoke('patina:legal-document',id),exportTextures:Object.freeze({start:(identity,request)=>ipcRenderer.invoke('patina:export-start',identity,request),cancel:()=>ipcRenderer.invoke('patina:export-cancel'),subscribe:fn=>subscribe('patina:export-progress',fn)}),cancelImport:()=>ipcRenderer.invoke('patina:cancel-import'),projectGet:()=>ipcRenderer.invoke('patina:project-get'),project:(name,payload)=>ipcRenderer.invoke('patina:project',name,payload),get:()=>ipcRenderer.invoke('patina:get'),desktopReady:()=>ipcRenderer.invoke('patina:desktop-ready'),save:p=>ipcRenderer.invoke('patina:save',p),window:a=>ipcRenderer.invoke('patina:window',a),onSdk:f=>subscribe('patina:sdk',f),onSettings:f=>subscribe('patina:settings',f),onMaximized:f=>subscribe('patina:maximized',f),onRecovery:f=>subscribe('patina:recovery',f)}));
