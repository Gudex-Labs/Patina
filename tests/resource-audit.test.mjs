// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {auditStatic,resourceReport,verifyResourceApproval} from '../scripts/resource-audit.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'patina-provenance-'));t.after(()=>rm(dir,{recursive:true,force:true}));for(const p of ['assets/brand','assets/starter/mesh','assets/starter/baking','assets/starter/tools','vendor','packaging/resource-inventory.json','package.json']){await mkdir(join(dir,p,'..'),{recursive:true});await cp(join(root,p),join(dir,p),{recursive:true});}return dir;}
test('audited release assets and vendored components match the per-file manifest',async()=>{const r=await auditStatic(root);assert.equal(r.ok,true);assert.ok(r.files.some(x=>x.path==='vendor/gudex-sdk/timeouts.mjs'));assert.ok(r.files.some(x=>x.path.endsWith('LICENSE-ZLIB.txt')));assert.equal(r.files.find(x=>x.path.endsWith('patina-fbx-panel.fbx')).license,'CC0-1.0');assert.equal(r.files.find(x=>x.path.endsWith('uv-quad.ply')).license,'CC0-1.0');});
test('changed, missing and extra release assets are rejected',async t=>{const dir=await fixture(t);await writeFile(join(dir,'assets/starter/tools','soft-round.png'),'changed');await rm(join(dir,'assets/starter/mesh','two-material.bin'));await writeFile(join(dir,'assets/starter/tools','foreign.png'),'unknown');const r=await auditStatic(dir);assert.equal(r.ok,false);for(const e of ['HASH_MISMATCH','MISSING_OR_OUTSIDE_SCOPE','UNREVIEWED_FILE'])assert.ok(r.issues.some(x=>x.error===e));});
test('missing local PBR pack cannot be approved even with a matching report digest',async t=>{const dir=await fixture(t);const r=await resourceReport(dir);assert.equal(r.static.ok,true);assert.equal(r.pbr.ok,false);assert.equal(r.technicalPass,false);await writeFile(join(dir,'packaging/resource-audit-approval.json'),JSON.stringify({reviewed:true,reviewSha256:r.reviewSha256}));await assert.rejects(verifyResourceApproval(dir),/RESOURCE_AUDIT_FAILED/);});
test('synthetic catalogue can be reviewed but subsequent modifications invalidate approval',async t=>{
 const dir=await fixture(t);const pack=join(dir,'assets/starter/real-materials');await mkdir(pack,{recursive:true});
 const {encodeSmart}=await import('../packages/materials/smart-catalog.mjs');const {contentHash}=await import('../packages/materials/schema.mjs');
 const png=await readFile(join(root,'assets/starter/tools/soft-round.png')),h=contentHash(png),rows=[];
 for(let i=0;i<100;i++){const id='Synthetic'+i;const provenance={author:'ambientCG',license:'CC0-1.0',source:'https://ambientcg.com/a/'+id};const map=colorSpace=>({kind:'texture',image:h,colorSpace,projection:'uv',filter:'linear',scale:[1,1],offset:[0,0],rotation:0});const channels={baseColor:map('srgb'),normal:map('linear'),roughness:map('linear')};const material={format:'gudex.patmat',version:1,name:id,tags:[],provenance,channels,images:{[h]:{mime:'image/png',data:png.toString('base64')}}};const bytes=encodeSmart({format:'gudex.patsmart',version:2,name:id,category:'Test',tags:[],provenance,material});await writeFile(join(pack,id+'.patsmart'),bytes);rows.push({id,name:id,category:'Test',source:provenance.source,channels:Object.keys(channels),sha256:contentHash(bytes)});}
 const catalog=join(pack,'catalog-report.json');await writeFile(catalog,JSON.stringify({license:'CC0-1.0',materials:rows}));const r=await resourceReport(dir);assert.equal(r.technicalPass,true);assert.equal(r.pbr.files.length,100);await writeFile(join(dir,'packaging/resource-audit-approval.json'),JSON.stringify({reviewed:true,reviewSha256:r.reviewSha256}));assert.equal((await verifyResourceApproval(dir)).reviewSha256,r.reviewSha256);
 await writeFile(catalog,JSON.stringify({license:'CC0-1.0',materials:rows},null,2));await assert.rejects(verifyResourceApproval(dir),/RESOURCE_APPROVAL_MISMATCH/);
});
