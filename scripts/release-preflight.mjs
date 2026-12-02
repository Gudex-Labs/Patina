// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Read-only readiness check. No approvals, builds, signing or network calls.
import {readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {root,readTerms,approvedTerms,digest,makePlan} from './prepare-compiler-plan.mjs';
import {resourceReport} from './resource-audit.mjs';
import {licenseFiles} from './release-license-check.mjs';
import {inspectPE,regular} from './release-payload.mjs';
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const requireTrue=(condition,message)=>{if(!condition)throw Error(message);};
async function absent(p){try{await lstat(p);throw Error('OUTPUT_EXISTS: '+p+'; archive outside the source tree first');}catch(e){if(e.code!=='ENOENT')throw e;}}
export async function checkPlan(rootDir){const plan=await json(join(rootDir,'packaging/compiler-plan.json'));const expected=await makePlan(rootDir,plan.projects?.[0]?.keyId);requireTrue(JSON.stringify(plan)===JSON.stringify(expected),'COMPILER_PLAN_MISMATCH: review and regenerate from current sources');return plan.projects[0].keyId;}
export async function preflight(rootDir=root,{expectedAudit,platform=process.platform,arch=process.arch}={}){
 const checks=[];const step=async(name,fn)=>{try{const detail=await fn();checks.push({name,ok:true,detail});}catch(e){checks.push({name,ok:false,detail:e.message});}};
 await step('Windows x64',()=>{requireTrue(platform==='win32'&&arch==='x64','Windows x64 required');return platform+' '+arch;});
 await step('Locked dependencies',async()=>{const pkg=await json(join(rootDir,'package.json')),lock=await json(join(rootDir,'package-lock.json'));const entry=lock.packages?.[''];for(const k of ['name','version','license'])requireTrue(entry?.[k]===pkg[k],'LOCK_MISMATCH: '+k);for(const k of ['dependencies','devDependencies']){const a=pkg[k]??{},b=entry?.[k]??{};requireTrue(Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([n,v])=>b[n]===v),'LOCK_MISMATCH: '+k);for(const [n,v] of Object.entries(a)){const actual=await json(join(rootDir,'node_modules',n,'package.json'));requireTrue(actual.version===v&&lock.packages?.['node_modules/'+n]?.version===v,'DEPENDENCY_MISMATCH: '+n);}}return pkg.version;});
 await step('Electron distribution',async()=>{const pkg=await json(join(rootDir,'package.json')),dist=join(rootDir,'node_modules/electron/dist');requireTrue((await readFile(join(dist,'version'),'utf8')).trim().replace(/^v/,'')===pkg.devDependencies.electron,'ELECTRON_DIST_VERSION');await inspectPE(join(dist,'electron.exe'));for(const f of ['LICENSE','LICENSES.chromium.html'])requireTrue((await regular(join(dist,f))).size>0,'EMPTY_LICENSE: '+f);return pkg.devDependencies.electron;});
 await step('Legal document completeness',async()=>digest(await readTerms(rootDir)));
 await step('Owner legal approval',async()=>digest(await approvedTerms(rootDir)));
 await step('Runtime license files',async()=> (await licenseFiles(rootDir)).length+' notices');
 let report;
 await step('Resource inventory',async()=>{report=await resourceReport(rootDir);requireTrue(report.technicalPass,'RESOURCE_AUDIT_FAILED');if(expectedAudit)requireTrue(report.reviewSha256===expectedAudit,'RESOURCE_REPORT_CHANGED: repeat manual review');return {recipes:report.pbr.recipes,maps:report.pbr.maps,reviewSha256:report.reviewSha256};});
 await step('Owner resource approval',async()=>{requireTrue(report?.technicalPass,'RESOURCE_AUDIT_FAILED');const approval=await json(join(rootDir,'packaging/resource-audit-approval.json'));requireTrue(approval.reviewed===true&&approval.reviewSha256===report.reviewSha256,'RESOURCE_APPROVAL_MISMATCH');return approval.reviewSha256;});
 await step('Compiler plan',()=>checkPlan(rootDir));
 await step('Clean output location',async()=>{for(const f of ['dist/win-unpacked','dist/patina-payload-manifest.json'])await absent(join(rootDir,f));return 'No previous output';});
 return {ready:checks.every(c=>c.ok),checks,scope:'Local preflight only; does not certify legal compliance, key validity, native build, signing or publication.'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==0&&!(args.length===2&&args[0]==='--expected-audit'&&/^[a-f0-9]{64}$/.test(args[1])))throw Error('Usage: npm run release:preflight -- [--expected-audit <SHA256>]');
 const result=await preflight(root,{expectedAudit:args[1]});console.log(JSON.stringify(result,null,2));if(!result.ready)process.exitCode=1;
}
