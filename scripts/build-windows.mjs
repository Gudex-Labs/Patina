// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readFile,writeFile,mkdir,rename,rm,mkdtemp,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {root,approvedTerms,readTerms,readFinalLegal,finalLegalFiles} from './prepare-compiler-plan.mjs';
import {verifyResourceApproval} from './resource-audit.mjs';
import {licenseFiles} from './release-license-check.mjs';
import {copyTree,copyOne,verifyPayload,payloadInventory,inspectPE} from './release-payload.mjs';
import {versionResource} from './windows-version.mjs';
export async function assemblePayload({rootDir,dist,output,stamp,terms,licenses}){
 const reviewed=await readTerms(rootDir);if(!reviewed.equals(terms))throw Error('TERMS_APPROVAL_MISMATCH');
 const pkg=JSON.parse(await readFile(join(rootDir,'package.json'),'utf8'));const ver=(await readFile(join(dist,'version'),'utf8')).trim().replace(/^v/,'');if(ver!==pkg.devDependencies.electron)throw Error('ELECTRON_DIST_VERSION');await inspectPE(join(dist,'electron.exe'));
 await copyTree(dist,output,p=>p!=='resources/default_app.asar'&&p!=='resources/app'&&p!=='resources/app.asar');await rename(join(output,'electron.exe'),join(output,'Patina.exe'));
 await stamp(join(output,'Patina.exe'),join(rootDir,'assets/brand/patina.ico'),pkg.version);const app=join(output,'resources/app');await mkdir(app,{recursive:true});
 const runtimePkg={name:pkg.name,version:pkg.version,private:true,license:pkg.license,type:'module',main:pkg.main,dependencies:pkg.dependencies};await writeFile(join(app,'package.json'),JSON.stringify(runtimePkg,null,2)+'\n',{flag:'wx'});
 for(const f of ['LICENSE','NOTICE','ASSET-LICENSE.txt'])await copyOne(join(rootDir,f),join(app,f));
 const code=p=>!p.endsWith('.md')&&!p.endsWith('.tmp')&&!p.split('/').some(x=>x.startsWith('.'));
 for(const dir of ['desktop','packages'])await copyTree(join(rootDir,dir),join(app,dir),code);
 for(const dir of ['gudex-sdk','pako'])await copyTree(join(rootDir,'vendor',dir),join(app,'vendor',dir),p=>!p.endsWith('.md')&&!p.endsWith('.d.ts'));
 for(const f of ['patina.ico','patina.png','patina-32.png','patina-256.png'])await copyOne(join(rootDir,'assets/brand',f),join(app,'assets/brand',f));
 for(const name of ['LICENSE','CC0-MESHES.txt','CC0-1.0.txt'])await copyOne(join(rootDir,'assets/starter',name),join(app,'assets/starter',name));
 for(const dir of ['mesh','baking','tools'])await copyTree(join(rootDir,'assets/starter',dir),join(app,'assets/starter',dir));
 await copyTree(join(rootDir,'assets/starter/real-materials'),join(app,'assets/starter/real-materials'),p=>/^[A-Za-z0-9_-]+\.patsmart$/.test(p)||p==='catalog-report.json');
 await copyOne(join(rootDir,'scripts/convert-fbx.py'),join(app,'scripts/convert-fbx.py'));
 for(const n of ['pngjs','jpeg-js']){const src=join(rootDir,'node_modules',n),dest=join(app,'node_modules',n);const installed=JSON.parse(await readFile(join(src,'package.json'),'utf8'));if(installed.version!==pkg.dependencies[n])throw Error('RUNTIME_VERSION_MISMATCH: '+n);await copyOne(join(src,'package.json'),join(dest,'package.json'));await copyTree(join(src,'lib'),join(dest,'lib'));if(n==='jpeg-js')await copyOne(join(src,'index.js'),join(dest,'index.js'));}
 for(const f of licenses.filter(p=>p.startsWith('node_modules/')))await copyOne(join(rootDir,f),join(app,f));
 await mkdir(join(app,'legal'),{recursive:true});await writeFile(join(app,'legal/TERMS.txt'),terms,{flag:'wx'});for(const name of finalLegalFiles){const bytes=await readFinalLegal(rootDir,name);if(!terms.toString('utf8').replace(/\r\n/g,'\n').includes(bytes.toString('utf8').replace(/\r\n/g,'\n').trim()))throw Error('TERMS_APPROVAL_MISMATCH: '+name);await writeFile(join(app,'legal',name),bytes,{flag:'wx'});}
 await verifyPayload(output,pkg.version);return payloadInventory(output);
}
async function build(){if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 is required for the native release build.');await verifyResourceApproval();const terms=await approvedTerms(),licenses=await licenseFiles();const base=join(root,'dist'),output=join(base,'win-unpacked'),manifest=join(base,'patina-payload-manifest.json');await mkdir(base,{recursive:true});for(const p of [output,manifest]){try{await lstat(p);throw Error('OUTPUT_EXISTS: archive or move previous output before building');}catch(e){if(e.code!=='ENOENT')throw e;}}
 const qa=spawnSync(process.execPath,[join(root,'scripts/release-assets.mjs')],{cwd:root,stdio:'inherit'});if(qa.status!==0)throw Error('PBR_LIBRARY_QA_FAILED');const temp=await mkdtemp(join(base,'.patina-build-'));const candidate=join(temp,'payload');await mkdir(candidate);try{const report=await assemblePayload({rootDir:root,dist:join(root,'node_modules/electron/dist'),output:candidate,terms,licenses,stamp:async(exe,icon,version)=>{const v=join(temp,'version.bin');await writeFile(v,versionResource(version));const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',join(root,'packaging/stamp-exe.ps1'),'-Exe',exe,'-Icon',icon,'-VersionResource',v],{stdio:'inherit',windowsHide:true});if(r.status!==0)throw Error('PE_RESOURCE_STAMP_FAILED');}});await rename(candidate,output);await writeFile(manifest,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(`Built ${output}; ${report.files.length} files, ${report.totalBytes} bytes. Manual native acceptance and Compiler review still required.`);}finally{await rm(temp,{recursive:true,force:true});}}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await build();
