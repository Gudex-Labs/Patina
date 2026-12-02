// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Run against the original Gudex Labs project (desktop/main and packages/contracts).
// Real broker, wire transport, workspace store, marketplace import/copy; native dialogs and final Patina import are test adapters.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtemp,rm,mkdir,readFile,realpath} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {GudexSdk} from '../vendor/gudex-sdk/index.mjs';
import {createSdk} from '../desktop/main/sdk.mjs';
import {createSdkIntegration} from '../desktop/main/sdk-integration.mjs';
if(!process.argv[2])throw Error('Pass the Gudex Labs project root');
const load=name=>import(pathToFileURL(resolve(process.argv[2],'desktop/main',name)).href);
const {SdkBroker}=await load('sdk-broker.mjs');
const {WorkspaceStore,workspaceRpc}=await load('workspace.mjs');
const {MarketLibrary,marketRpc}=await load('marketplace.mjs');
const temp=await mkdtemp(join(tmpdir(),'patina-launcher-compat-'));
const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();
let broker;
try{
 const store=new WorkspaceStore({directory:join(temp,'workspace')});await store.init();
 const workspaceId=await store.createGroup('Patina workspace','','patina');
 await store.createGroup('Private workspace','','other');
 const market=new MarketLibrary({directory:join(temp,'market')});await market.init();
 const png=resolve(dirname(fileURLToPath(import.meta.url)),'../assets/starter/tools/hard-round.png');
 const resource=await market.importLocal(png);
 const dest=join(temp,'copies');await mkdir(dest);
 let lastCopy=null,opened=null;
 broker=new SdkBroker({version:'1.0.0',settings:()=>({language:'ru',zoom:100}),checkUpdates:async()=>({latest:null}),openPage:async()=>true,notify:async()=>{},workspace:workspaceRpc(store,async id=>{opened=id;return true;}),marketplace:marketRpc(market,async r=>{lastCopy=await market.copyOut(r.id,dest);return lastCopy;})});
 const session=broker.attach(child,{productId:'patina',version:'0.1.0',platform:'windows',architecture:'x64'},['settings.read','workspace.read','projects.register','resources.read']);
 const sdk=createSdk({client:new GudexSdk({input:child.stdin,output:child.stdout,enabled:true,timeout:10000})});
 assert.equal(await sdk.start(),'connected');
 const imports=[];
 const api=createSdkIntegration({sdk,registryFile:join(temp,'registry.json'),getProject:()=>({file:'saved.patina',dirty:false,document:{id:'test-document',metadata:{name:'x'.repeat(120)}}}),dialogs:{showMessageBox:async()=>({response:0}),showOpenDialog:async o=>{assert.equal(await realpath(o.defaultPath),await realpath(lastCopy));return {canceled:false,filePaths:[join(lastCopy,'material.png')]};}},library:{importFile:async(file,options)=>{assert.deepEqual(await readFile(file),await readFile(png));imports.push({file,options});}}});
 assert.deepEqual((await api.workspaces()).map(r=>r.id),[workspaceId]);
 assert.deepEqual(await api.openWorkspace(workspaceId),{requested:true});assert.equal(opened,workspaceId);
 assert.deepEqual(await api.register(workspaceId),{state:'registered'});const project=store.data.projects.find(r=>r.owner==='patina');assert.equal(project.name.length,100);assert.deepEqual(project.refs,[]);assert.equal(project.workspaceId,workspaceId);
 assert.deepEqual(await api.recent(),[]);await store.touch(project.id);assert.deepEqual((await api.recent()).map(r=>r.id),[project.id]);
 assert.deepEqual((await api.resources()).map(r=>r.id),[resource.id]);assert.deepEqual(await api.importResource(resource.id),{copied:true,imported:true});assert.equal(imports.length,1);assert.equal(imports[0].options.type,'texture');
 broker.revoke(session);await new Promise(r=>setImmediate(r));assert.equal(sdk.status,'offline');await assert.rejects(api.resources(),/SDK_UNAVAILABLE/);
 console.log('PASS: real launcher broker + workspace store + marketplace copy, SDK framing, list envelopes, owner scoping, project metadata, resource file bytes and revocation. Native dialogs and Patina import adapter simulated.');
}finally{broker?.shutdown();await rm(temp,{recursive:true,force:true});}
