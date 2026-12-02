// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Offline provenance inventory. Hash checks are not evidence of ownership.
import {readFile,writeFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {listTree,sha256} from './release-payload.mjs';
import {auditReleaseAssets} from './release-assets.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifestPath='packaging/resource-inventory.json';
const approvalPath='packaging/resource-audit-approval.json';
const pack='assets/starter/real-materials';
const hash=x=>createHash('sha256').update(x).digest('hex');
const json=async file=>JSON.parse(await readFile(file,'utf8'));
export async function auditStatic(rootDir=root){
 const manifest=await json(join(rootDir,manifestPath));const pkg=await json(join(rootDir,'package.json'));
 if(manifest.schemaVersion!==1||manifest.version!==pkg.version||!Array.isArray(manifest.files))throw Error('INVALID_RESOURCE_MANIFEST');
 const actual=new Map(),issues=[];
 for(const dir of ['assets/brand','assets/starter/mesh','assets/starter/baking','assets/starter/tools','vendor/gudex-sdk','vendor/pako']){
  const filter=p=>dir==='assets/brand'?!p.endsWith('.md'):dir.startsWith('vendor/')?!p.endsWith('.md')&&!p.endsWith('.d.ts'):true;
  for(const f of await listTree(join(rootDir,dir),{filter}))actual.set(dir+'/'+f.path,f.sizeBytes);
 }
 const seen=new Set();for(const row of manifest.files){const p=row.path;if(typeof p!=='string'||seen.has(p)||!row.license||!row.evidence||!/^([a-f0-9]{64})$/.test(row.sha256)){issues.push({path:p,error:'INVALID_MANIFEST_ROW'});continue;}seen.add(p);
  if(!actual.has(p)){issues.push({path:p,error:'MISSING_OR_OUTSIDE_SCOPE'});continue;}
  if(actual.get(p)!==row.sizeBytes||await sha256(join(rootDir,p))!==row.sha256)issues.push({path:p,error:'HASH_MISMATCH'});
 }
 for(const p of actual.keys())if(!seen.has(p))issues.push({path:p,error:'UNREVIEWED_FILE'});
 return {ok:issues.length===0,files:manifest.files,issues,manifestSha256:await sha256(join(rootDir,manifestPath))};
}
export async function auditPack(rootDir=root){
 const dir=join(rootDir,pack);const validated=await auditReleaseAssets({dir,utilityDir:join(rootDir,'assets/starter/tools'),minimum:100,decode:false});
 const entries=await listTree(dir);const issues=[...validated.errors];const catalogue=await json(join(dir,'catalog-report.json'));const files=[];
 for(const row of catalogue.materials??[]){if(typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(row.id))continue;const path=row.id+'.patsmart';const f=entries.find(x=>x.path===path);if(!f)continue;files.push({id:row.id,path:pack+'/'+path,source:row.source,license:'CC0-1.0',sha256:await sha256(join(dir,path)),sizeBytes:f.sizeBytes});}
 // Only these paths are included by assemblePayload; report any other files without deleting them.
 const excluded=entries.filter(x=>x.path!=='catalog-report.json'&&!/^[A-Za-z0-9_-]+\.patsmart$/.test(x.path)).map(x=>x.path);
 return {ok:issues.length===0,recipes:validated.valid,maps:validated.maps,files,issues,excluded,catalogSha256:await sha256(join(dir,'catalog-report.json'))};
}
export async function resourceReport(rootDir=root){const local=await auditStatic(rootDir);let pbr;try{pbr=await auditPack(rootDir);}catch(e){pbr={ok:false,issues:[{error:String(e.message)}]};}const report={schemaVersion:1,static:local,pbr,technicalPass:local.ok&&pbr.ok};return {...report,reviewSha256:hash(JSON.stringify(report))};}
export async function verifyResourceApproval(rootDir=root){const report=await resourceReport(rootDir);if(!report.technicalPass)throw Error('RESOURCE_AUDIT_FAILED');const approval=await json(join(rootDir,approvalPath));if(approval.reviewed!==true||approval.reviewSha256!==report.reviewSha256)throw Error('RESOURCE_APPROVAL_MISMATCH');return report;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length>1||args.length===1&&!['--static','--verify-approved','--approve-reviewed'].includes(args[0]))throw Error('Usage: npm run qa:provenance -- [--static|--verify-approved|--approve-reviewed]');
 if(args[0]==='--static'){const r=await auditStatic();console.log(JSON.stringify(r,null,2));if(!r.ok)process.exitCode=1;}
 else if(args[0]==='--verify-approved'){await verifyResourceApproval();console.log('PASS: resource hashes match the owner-reviewed inventory (not a legal guarantee).');}
 else {const r=await resourceReport();console.log(JSON.stringify(r,null,2));if(!r.technicalPass)process.exitCode=1;else if(args[0]==='--approve-reviewed'){await writeFile(join(root,approvalPath),JSON.stringify({reviewed:true,reviewSha256:r.reviewSha256},null,2)+'\n',{flag:'wx'});console.error('Owner review recorded. No signing or publication performed.');}}
}
