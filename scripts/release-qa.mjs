// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Run from the source tree; no network, no installs, no publication, no user profile mutations.
import {readdir,readFile,lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const lock=JSON.parse(await readFile(join(root,'package-lock.json'),'utf8'));
let fail=false;
const locked=lock.packages?.[''];
for(const key of ['name','version','license'])if(locked?.[key]!==pkg[key]){console.error(`FAIL root lock ${key}`);fail=true;}
for(const key of ['dependencies','devDependencies']){
 const a=pkg[key]??{},b=locked?.[key]??{};if(Object.keys(a).length!==Object.keys(b).length||Object.keys(a).some(n=>a[n]!==b[n])){console.error(`FAIL lock ${key}`);fail=true;}
}
for(const file of ['LICENSE','NOTICE','ASSET-LICENSE.txt','desktop/renderer/index.html','desktop/renderer/splash.html','desktop/preload/index.cjs','assets/brand/patina.ico','assets/brand/patina.png','assets/brand/patina-32.png','assets/brand/patina-256.png','assets/starter/mesh/patina-fbx-panel.fbx','assets/starter/mesh/two-material-cube.obj','assets/starter/mesh/two-udim.obj','assets/starter/tools/catalog.json','vendor/gudex-sdk/LICENSE','vendor/pako/LICENSE','packaging/sdk-permissions.json']){
 try{const st=await lstat(join(root,file));if(!st.isFile()||st.isSymbolicLink()||!st.size)throw Error('not a regular nonempty file');}
 catch(e){console.error(`FAIL required file ${file}: ${e.message}`);fail=true;}
}
for(const [name,version] of Object.entries({...pkg.dependencies,...pkg.devDependencies})){
 try{const installed=JSON.parse(await readFile(join(root,'node_modules',name,'package.json'),'utf8'));if(installed.version!==version||lock.packages['node_modules/'+name]?.version!==version)throw Error('version mismatch');console.log(`PASS dependency ${name} ${version}`);}
 catch(e){console.error(`FAIL dependency ${name}: ${e.message}`);fail=true;}
}
const files=(await readdir(join(root,'tests'))).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>join(root,'tests',x));
for(const [label,args] of [['source',['scripts/check.mjs']],['all Node tests',['--test','--test-reporter=tap','--test-concurrency=2',...files]],['complete PBR catalog',['scripts/release-assets.mjs']]]){
 const unit=label==='all Node tests';const r=spawnSync(process.execPath,args,{cwd:root,...(unit?{encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']}:{stdio:'inherit'})});if(unit){process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');if(!/^# skipped 0\r?$/m.test(r.stdout??'')){fail=true;console.error('FAIL all Node tests: skipped count is not zero or summary missing');}}if(r.status!==0){fail=true;console.error(`FAIL ${label}: ${r.error?.message??r.status??r.signal}`);}else if(!unit||/^# skipped 0\r?$/m.test(r.stdout??''))console.log(`PASS ${label}`);
}
console.log('Native Electron, hardware, actual signed SDK, licenses and clean install/rollback require separate acceptance. See docs/STAGE17-RELEASE-QA.md.');
process.exitCode=fail?1:0;
