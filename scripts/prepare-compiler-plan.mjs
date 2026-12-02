// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export const root=fileURLToPath(new URL('../',import.meta.url));
export const legalPath='packaging/legal/TERMS.txt';
export const finalLegalFiles=Object.freeze(['USE.txt','PRIVACY.txt','THIRD-PARTY.txt']);
export async function readFinalLegal(rootDir,name){
 if(!['TERMS.txt',...finalLegalFiles].includes(name))throw Error('INVALID_LEGAL_DOCUMENT');
 const bytes=await readFile(join(rootDir,'packaging/legal',name));const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(bytes.length<80||bytes.length>256*1024||bytes[0]===239&&bytes[1]===187&&bytes[2]===191||/черновик|\bdraft\b|\bTODO\b|подтвердить владельцем|\[\[[^\]]+\]\]/i.test(text))throw Error('APPROVED_TERMS_REQUIRED: '+name+' must be final reviewed UTF-8 without BOM');
 return bytes;
}
const normalized=bytes=>bytes.toString('utf8').replace(/\r\n/g,'\n').trim();
export async function readTerms(rootDir=root){
 const bytes=await readFinalLegal(rootDir,'TERMS.txt'),text=normalized(bytes);
 const license=normalized(await readFile(join(rootDir,'LICENSE')));if(!license.startsWith('MIT License\n')||!text.includes(license))throw Error('APPROVED_TERMS_REQUIRED: include the full Patina MIT License');
 const assetLicense=normalized(await readFile(join(rootDir,'ASSET-LICENSE.txt')));if(!assetLicense.startsWith('PATINA — ЛИЦЕНЗИЯ СОБСТВЕННЫХ ГРАФИЧЕСКИХ РЕСУРСОВ\n')||!text.includes(assetLicense))throw Error('APPROVED_TERMS_REQUIRED: include the full Patina asset license');
 for(const name of finalLegalFiles){if(!text.includes(normalized(await readFinalLegal(rootDir,name))))throw Error('APPROVED_TERMS_REQUIRED: include the full '+name);}
 for(const path of ['NOTICE','assets/starter/LICENSE','assets/starter/CC0-MESHES.txt','assets/starter/CC0-1.0.txt']){const content=normalized(await readFile(join(rootDir,path)));if(!content||!text.includes(content))throw Error('APPROVED_TERMS_REQUIRED: include the full '+path);}
 return bytes;
}
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function makePlan(rootDir,keyId){if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(keyId??''))throw Error('Specify the actual release key ID from the current keyring');const pkg=JSON.parse(await readFile(join(rootDir,'package.json'),'utf8'));const permissions=JSON.parse(await readFile(join(rootDir,'packaging/sdk-permissions.json'),'utf8'));if(!/^\d+\.\d+\.\d+$/.test(pkg.version)||permissions.productId!=='patina')throw Error('INVALID_RELEASE_IDENTITY');await readTerms(rootDir);
 const cmd=(kind,command)=>({kind,command:'cmd.exe',args:['/d','/s','/c',command]});return {schemaVersion:1,projects:[{productId:'patina',title:'Patina',description:'3D texture painting and PBR material editing.',version:pkg.version,channel:'stable',changelog:'Initial release: 3D and UV painting, PBR materials, editable layers and masks, mesh map baking and PNG texture export.',source:'..',payload:'dist/win-unpacked',entryPoint:'Patina.exe',platform:'windows',architecture:'x64',packageType:'application',keyId,inputs:['LICENSE','NOTICE','ASSET-LICENSE.txt','package.json','package-lock.json','desktop','packages','assets','vendor','scripts','tests','packaging'],lockFiles:['package-lock.json'],steps:[cmd('dependencies','npm ci'),cmd('audit','npm audit --audit-level=high'),cmd('test','npm run qa:release'),cmd('test','npm run qa:native'),cmd('licenses','node scripts/release-license-check.mjs'),cmd('build','npm run build'),cmd('smoke','npm run build:verify')],documents:[{id:'patina-terms',revision:'8',title:'Patina Terms of Use and Licence Information',kind:'license',file:legalPath,required:true}],dependencies:[],permissions:permissions.permissions,media:[{role:'icon',file:'assets/brand/patina.png'}]}]};}
export async function approvedTerms(rootDir=root){const bytes=await readTerms(rootDir);const approval=JSON.parse(await readFile(join(rootDir,'packaging/legal/approval.json'),'utf8'));const pkg=JSON.parse(await readFile(join(rootDir,'package.json'),'utf8'));if(approval.reviewed!==true||approval.version!==pkg.version||approval.termsSha256!==digest(bytes))throw Error('TERMS_APPROVAL_MISMATCH');return bytes;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const [keyId,review]=process.argv.slice(2);if(review!=='--reviewed-terms'||process.argv.length!==4)throw Error('Usage: npm run release:plan -- <actual-release-key-id> --reviewed-terms');const terms=await readTerms();const plan=await makePlan(root,keyId);await writeFile(join(root,'packaging/legal/approval.json'),JSON.stringify({reviewed:true,version:plan.projects[0].version,termsSha256:digest(terms)},null,2)+'\n',{flag:'wx'});await writeFile(join(root,'packaging/compiler-plan.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx'});console.log('Compiler plan created; terms digest recorded. This does not authorize signing or publication.');}
