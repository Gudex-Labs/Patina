// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readLegalDocument} from './legal-documents.mjs';
import {app,BrowserWindow,ipcMain,Menu,dialog,screen} from 'electron';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,dirname} from 'node:path';
import {createSettings,validatePreferencesPatch} from './settings.mjs';
import {createProjects} from './projects.mjs';
import {createProjectController} from './project-controller.mjs';
import {assetChannels,createAssetController} from './asset-controller.mjs';
import {createAssetLibrary} from '../../packages/asset-library/library.mjs';
import {createBaseBakeController} from './bake-base.mjs';
import {createAdvancedBakeSources} from './bake-advanced.mjs';
import {describeBakedMaps} from '../../packages/baking/document-maps.mjs';
import {createExportController} from './export-controller.mjs';
import {restoreWindowState,effectiveZoom,loadWindowState,saveWindowState} from './window-state.mjs';
import {createSdk} from './sdk.mjs';
import {createSdkIntegration} from './sdk-integration.mjs';
import {createEditorHandler,sendToEditor} from './ipc-lifecycle.mjs';
const base=dirname(fileURLToPath(import.meta.url));const page=join(base,'../renderer/index.html');const allowed=pathToFileURL(page).href;
let win,splash,store,sdk,projects,windowFile,windowTimer,windowQueue=Promise.resolve(),startupResolve,startup=true,quitting=false,allowClose=false,closing=false;
if(process.platform==='win32')app.setAppUserModelId('Gudex.Patina');
const ownsInstance=app.requestSingleInstanceLock();if(!ownsInstance)app.quit();
app.on('second-instance',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.focus();}});
function send(name,data){return sendToEditor(win,name,data);}
function handle(name,fn){ipcMain.handle(name,createEditorHandler({getWindow:()=>win,allowed,isClosing:()=>closing||allowClose||quitting},name,fn));}
function closeSplash(){if(splash&&!splash.isDestroyed())splash.destroy();splash=null;}
async function splashPhase(step,locale,version){if(!splash||splash.isDestroyed())return;const ru=locale==='ru';const label=(ru?['Запуск…','Загрузка настроек…','Проверка проектов и восстановления…','Подготовка рабочего пространства…']:['Starting…','Loading preferences…','Checking projects and recovery…','Preparing workspace…'])[step];const data=JSON.stringify({step,label,version,locale,description:ru?'Редактор 3D-текстур':'3D Texture Painting'});await splash.webContents.executeJavaScript(`(()=>{const d=${data};document.documentElement.lang=d.locale;document.querySelector('#phase').textContent=d.label;document.querySelector('#progress').value=d.step;document.querySelector('#version').textContent=d.version;document.querySelector('#description').textContent=d.description;})()`).catch(()=>{});}
function persistWindow(){if(!win||win.isDestroyed()||win.isMinimized()||!windowFile)return windowQueue;const state={bounds:win.getNormalBounds(),maximized:win.isMaximized()};windowQueue=windowQueue.catch(()=>{}).then(()=>saveWindowState(windowFile,state)).catch(()=>console.error('Patina: window state save failed'));return windowQueue;}
function scheduleWindow(){clearTimeout(windowTimer);windowTimer=setTimeout(persistWindow,250);}
function applyZoom(){if(!win||win.isDestroyed()||!store)return;const [w,h]=win.getContentSize();const zoom=effectiveZoom(store.get().scale,w,h);if(Math.abs(win.webContents.getZoomFactor()-zoom)>.005)win.webContents.setZoomFactor(zoom);}
function rendererState(state){
 if(!state?.document?.bakedMaps) return state;
 return {...state,document:{...state.document,bakedMaps:describeBakedMaps(state.document.bakedMaps)}};
}
if(ownsInstance)app.whenReady().then(async()=>{
 Menu.setApplicationMenu(null);
 splash=new BrowserWindow({width:560,height:300,frame:false,resizable:false,minimizable:false,maximizable:false,closable:false,skipTaskbar:true,show:false,center:true,backgroundColor:'#18181b',webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
 splash.webContents.setWindowOpenHandler(()=>({action:'deny'}));splash.webContents.on('will-navigate',e=>e.preventDefault());
 await splash.loadFile(join(base,'../renderer/splash.html'));splash.show();await splashPhase(1,app.getLocale().startsWith('ru')?'ru':'en',app.getVersion());
 store=createSettings(join(app.getPath('userData'),'preferences.json'));await store.load();
 windowFile=join(app.getPath('userData'),'window-state.json');const primary=screen.getPrimaryDisplay().workArea;const restored=restoreWindowState(await loadWindowState(windowFile),screen.getAllDisplays().map(d=>d.workArea),primary);
 sdk=createSdk({version:app.getVersion(),onStatus:s=>send('patina:sdk',s),onSettings:p=>{store.set(p).then(s=>{applyZoom();send('patina:settings',s);}).catch(()=>console.error('Patina: SDK preference save failed'));}});
 Menu.setApplicationMenu(null);
 win=new BrowserWindow({...restored.bounds,minWidth:Math.min(1000,primary.width),minHeight:Math.min(640,primary.height),show:false,frame:false,backgroundColor:'#18181B',title:'Patina',icon:join(base,'../../assets/brand',process.platform==='win32'?'patina.ico':'patina-256.png'),webPreferences:{preload:join(base,'../preload/index.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.webContents.on('will-attach-webview',e=>e.preventDefault());win.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));win.webContents.session.setPermissionCheckHandler(()=>false);
 const dialogs={showMessageBox:async o=>{if(!startup)return dialog.showMessageBox(win,o);splash?.hide();try{return await dialog.showMessageBox(o);}finally{if(splash&&!splash.isDestroyed())splash.show();}},showOpenDialog:o=>dialog.showOpenDialog(win,o),showSaveDialog:o=>dialog.showSaveDialog(win,o)};
 const locale=()=>store.get().locale;
 const services=createProjects(app.getPath('userData'),status=>send('patina:recovery',status));
 projects=createProjectController(services,dialogs,locale);
 await splashPhase(2,locale(),app.getVersion());
 const initialized=projects.initialize();
 let baking;
 const advancedSources=createAdvancedBakeSources({
   getProject:projects.get,
   isBaking:()=>baking?.running,
   selectFile:async()=>{
     const selection=await dialogs.showOpenDialog({
       properties:['openFile'],filters:[{name:'3D Mesh',extensions:['obj','gltf','glb','ply','fbx']}]
     });
     return !selection.canceled&&selection.filePaths?.length===1?selection.filePaths[0]:null;
   }
 });
 baking=createBaseBakeController({
   getProject:projects.get,
   advancedSources,
   commitMaps:(record,expected)=>projects.run(async()=>{
     if(closing) throw Error('BAKE_CANCELLED');
     return services.commitBakeMaps(record,expected);
   }),
   onProgress:progress=>send('patina:bake-progress',progress)
 });
 for(const method of ['start','cancel','describe','preview']) {
   handle('patina:bake-'+method,async(...args)=>{
     if(!await initialized||closing) throw Error('BUSY');
     const result=await baking[method](...args);if(method==='start'&&result)void sdk.notify(locale()==='ru'?'Запекание карт завершено.':'Mesh map baking completed.');return result;
   });
 }
 for(const method of ['choose','clear','describe']) {
   handle('patina:bake-source-'+method,async(...args)=>{
     if(!await initialized||closing) throw Error('BUSY');
     return advancedSources[method](...args);
   });
 }
 const exporter=createExportController({getProject:projects.get,dialogs,locale,onProgress:p=>send('patina:export-progress',p)});
 handle('patina:export-start',async(identity,request)=>{if(!await initialized||closing||baking.running)throw Error('BUSY');const result=await exporter.start(identity,request);if(result?.count>0)void sdk.notify(locale()==='ru'?'Экспорт текстур завершён.':'Texture export completed.');return result;});
 handle('patina:export-cancel',()=>exporter.cancel());
 const library=createAssetLibrary(join(app.getPath('userData'),'assets'),{includeSmart:true,realOnly:true,mountPack:true});
 const integration=createSdkIntegration({sdk,getProject:projects.get,dialogs,registryFile:join(app.getPath('userData'),'sdk-projects-v1.json'),library,locale});
 for(const [channel,method,arg] of [['info','info',false],['updates','updates',false],['open-page','openPage',false],['open-updates','openUpdates',false],['register','register',true],['recent','recent',false],['workspaces','workspaces',false],['open-workspace','openWorkspace',true],['resources','resources',false],['import-resource','importResource',true]])handle('patina:sdk-'+channel,async(...args)=>{if(!await initialized||closing)throw Error('BUSY');if(args.length>(arg?1:0))throw Error('SDK_INVALID_SELECTION');return integration[method](...args);});
 const assets=createAssetController(library,dialogs,
   {locale,realPack:true,applyMaterial:projects.applyMaterial,applyTextureMaterial:projects.applyTextureMaterial,applyMask:projects.applyMask,applyBrush:projects.applyBrush,applySmart:projects.applySmart,applySmartMask:projects.applySmartMask,saveSmartRecipe:projects.saveSmartRecipe});
 for(const [method,channel] of Object.entries(assetChannels)) {
   handle(channel,async(...args)=>{
     if(!await initialized||closing||allowClose||quitting){if(method==='assetThumbnail')return null;throw Error('BUSY');}
     let result;try{result=await assets[method](...args);}catch(e){if(e.message==='ASSET_CANCELLED')return null;throw e;}
     return result&&method==='assetApply'&&!result?.assetBrush&&!result?.assetEnvironment?rendererState(result):result;
   });
 }
 win.on('closed',()=>assets.cancelAll());
 handle('patina:cancel-import',()=>projects.cancelImport());
 handle('patina:project-get',async()=>{if(!await initialized)throw Error('EXIT');return rendererState(projects.get());});
 handle('patina:project',async(name,payload)=>{if(!await initialized||closing)throw Error('BUSY');try{return {ok:true,state:rendererState(await projects.command(name,payload))};}catch(e){const code=/^[A-Z_]{2,40}$/.test(e.message)?e.message:e.code||'IO_ERROR';return {ok:false,error:code,state:rendererState(projects.get())};}});
 win.on('close',e=>{if(allowClose)return;e.preventDefault();if(closing)return;closing=true;baking.cancel();assets.cancelAll();projects.cancelImport();void exporter.stop().then(()=>initialized).then(ok=>ok?projects.close():true).then(async ok=>{if(ok){clearTimeout(windowTimer);await persistWindow();allowClose=true;win.close();}}).catch(()=>{void dialog.showMessageBox(win,{type:'error',message:'Patina: unable to close safely.'});}).finally(()=>{closing=false;});});
 handle('patina:legal-document',(...args)=>{if(args.length!==1)throw Error('INVALID_LEGAL_DOCUMENT');return readLegalDocument(app.getAppPath(),app.isPackaged,args[0]);});
 handle('patina:get',()=>({settings:store.get(),sdk:sdk.status,maximized:win.isMaximized(),nativeZoom:true,version:app.getVersion()}));
 handle('patina:save',async p=>{const result=await store.set(validatePreferencesPatch(p));applyZoom();return result;});handle('patina:window',action=>{switch(action){case'min':win.minimize();break;case'max':win.isMaximized()?win.unmaximize():win.maximize();break;case'close':win.close();break;default:throw Error('Invalid window command');}});
 for(const event of ['maximize','unmaximize'])win.on(event,()=>{send('patina:maximized',win.isMaximized());scheduleWindow();applyZoom();});
 win.on('resize',()=>{applyZoom();scheduleWindow();});win.on('move',scheduleWindow);
 if(!await initialized){closeSplash();allowClose=true;win.close();return;}
 await splashPhase(3,locale(),app.getVersion());
 // Show only after the main document has loaded and painted. Recovery dialogs run before this.
 const ready=new Promise(resolve=>{startupResolve=resolve;});
 handle('patina:desktop-ready',()=>{startupResolve?.();return true;});
 await win.loadFile(page);applyZoom();let watchdog;try{await Promise.race([ready,new Promise((_,reject)=>{watchdog=setTimeout(()=>reject(Error('Editor did not initialize')),60000);})]);}finally{clearTimeout(watchdog);startupResolve=null;}
 if(win.isDestroyed())return;startup=false;closeSplash();win.show();if(restored.maximized)win.maximize();void sdk.start();
}).catch(e=>{console.error('Patina startup failed:',e.message);closeSplash();dialog.showErrorBox('Patina', 'Startup failed: '+String(e.message).slice(0,300));allowClose=true;app.quit();});
app.on('window-all-closed',()=>app.quit());app.on('before-quit',e=>{if(quitting||!ownsInstance)return;e.preventDefault();if(win&&!win.isDestroyed()&&!allowClose){win.close();return;}quitting=true;sdk?.close();Promise.resolve(store?.flush()).catch(()=>console.error('Patina: preference flush failed')).finally(()=>app.quit());});
