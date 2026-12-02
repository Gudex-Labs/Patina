// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readdir,readFile,copyFile,mkdir,open} from 'node:fs/promises';
import {join,dirname,relative} from 'node:path';
export const MAX_PAYLOAD=3_700_000_000, MAX_FILES=19000;
const safeSegment=s=>/^[A-Za-z0-9_@.+-]{1,120}$/.test(s)&&!s.endsWith('.')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(s)&&s!=='.'&&s!=='..';
export function validatePayloadPath(p){if(p.length>220||p.split('/').length>16||p.split('/').some(x=>!safeSegment(x)))throw Error('UNSAFE_PAYLOAD_PATH: '+p);return p;}
export async function regular(path){const st=await lstat(path);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('UNSAFE_FILE: '+path);return st;}
export async function sha256(path){await regular(path);const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex');}
export async function listTree(root,{filter=()=>true}={}){const out=[],seen=new Set();async function walk(path,rel){const st=await lstat(path);if(st.isSymbolicLink())throw Error('UNSAFE_LINK: '+path);if(rel){validatePayloadPath(rel);const lower=rel.toLowerCase();if(seen.has(lower))throw Error('CASE_COLLISION: '+rel);seen.add(lower);}if(st.isDirectory()){for(const n of (await readdir(path)).sort())if(filter(rel?rel+'/'+n:n))await walk(join(path,n),rel?rel+'/'+n:n);}else{await regular(path);out.push({path:rel,sizeBytes:st.size});if(out.length>MAX_FILES)throw Error('PAYLOAD_FILE_LIMIT');}}await walk(root,'');return out;}
export async function copyTree(source,target,filter=()=>true){for(const f of await listTree(source,{filter})){const dst=join(target,f.path);await mkdir(dirname(dst),{recursive:true});await copyFile(join(source,f.path),dst,1);}}
export async function copyOne(source,target){await regular(source);await mkdir(dirname(target),{recursive:true});await copyFile(source,target,1);}
export async function inspectPE(file){const st=await regular(file);if(st.size<128)throw Error('INVALID_PE');const fd=await open(file,'r');try{const head=Buffer.alloc(64);if((await fd.read(head,0,64,0)).bytesRead!==64||head.toString('ascii',0,2)!=='MZ')throw Error('INVALID_PE');const p=head.readUInt32LE(60);if(p<64||p+26>st.size)throw Error('INVALID_PE');const pe=Buffer.alloc(26);if((await fd.read(pe,0,26,p)).bytesRead!==26||pe.toString('ascii',0,4)!=='PE\0\0'||pe.readUInt16LE(4)!==0x8664||pe.readUInt16LE(24)!==0x20b)throw Error('NOT_WINDOWS_X64_PE');}finally{await fd.close();}}
export async function payloadInventory(root){const rows=await listTree(root);let total=0;for(const row of rows){total+=row.sizeBytes;if(total>MAX_PAYLOAD)throw Error('PAYLOAD_SIZE_LIMIT');row.sha256=await sha256(join(root,row.path));}return {totalBytes:total,files:rows};}
export async function compareInventory(root,expected){const got=await payloadInventory(root);if(JSON.stringify(got)!==JSON.stringify(expected))throw Error('PAYLOAD_HASH_MISMATCH');return got;}
export async function verifyPayload(root,version){await inspectPE(join(root,'Patina.exe'));const app=join(root,'resources/app');const pkg=JSON.parse(await readFile(join(app,'package.json'),'utf8'));if(pkg.version!==version||pkg.main!=='desktop/main/main.mjs'||pkg.name!=='gudex-patina'||pkg.license!=='MIT')throw Error('PAYLOAD_VERSION');for(const f of ['LICENSE','LICENSES.chromium.html','resources/app/LICENSE','resources/app/NOTICE','resources/app/ASSET-LICENSE.txt','resources/app/desktop/main/main.mjs','resources/app/desktop/preload/index.cjs','resources/app/desktop/renderer/index.html','resources/app/desktop/renderer/splash.html','resources/app/assets/brand/patina.ico','resources/app/assets/starter/LICENSE','resources/app/assets/starter/CC0-MESHES.txt','resources/app/assets/starter/CC0-1.0.txt','resources/app/assets/starter/real-materials/catalog-report.json','resources/app/node_modules/jpeg-js/LICENSE','resources/app/node_modules/pngjs/LICENSE','resources/app/node_modules/jpeg-js/lib/decoder.js','resources/app/node_modules/jpeg-js/lib/encoder.js','resources/app/vendor/gudex-sdk/LICENSE','resources/app/vendor/pako/LICENSE','resources/app/vendor/pako/LICENSE-ZLIB.txt','resources/app/legal/TERMS.txt','resources/app/legal/USE.txt','resources/app/legal/PRIVACY.txt','resources/app/legal/THIRD-PARTY.txt'])if(!(await regular(join(root,f))).size)throw Error('EMPTY_REQUIRED_FILE: '+f);
 for(const n of ['pngjs','jpeg-js']){const m=JSON.parse(await readFile(join(app,'node_modules',n,'package.json'),'utf8'));if(m.version!==pkg.dependencies[n])throw Error('RUNTIME_DEPENDENCY_VERSION');}
 await verifyJpegNotices(app);
 const entries=await readdir(join(app,'assets/starter/real-materials'));if(entries.filter(n=>n.endsWith('.patsmart')).length<100)throw Error('MISSING_PBR_PACK');return pkg;}

export async function verifyJpegNotices(app){
 const dir=join(app,'node_modules/jpeg-js');
 for(const [file,patterns] of [['lib/decoder.js',[/notmasteryet/i,/Apache License/i,/2\.0/]],['lib/encoder.js',[/Adobe Systems Incorporated/i,/Redistribution and use/i,/Neither the name/i]]]){
  const path=join(dir,file);await regular(path);const source=await readFile(path,'utf8');if(!patterns.every(p=>p.test(source)))throw Error('JPEG_NOTICE_MISSING: '+file);
 }
}
