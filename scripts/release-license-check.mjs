// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyJpegNotices} from './release-payload.mjs';
import {root,approvedTerms} from './prepare-compiler-plan.mjs';
export async function licenseFiles(rootDir=root){const meta=JSON.parse(await readFile(join(rootDir,'package.json'),'utf8'));if(meta.license!=='MIT')throw Error('PATINA_LICENSE_MISMATCH');const files=['LICENSE','NOTICE','ASSET-LICENSE.txt','vendor/gudex-sdk/LICENSE','vendor/pako/LICENSE','vendor/pako/LICENSE-ZLIB.txt'];for(const name of ['pngjs','jpeg-js']){const dir=join(rootDir,'node_modules',name);const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));if(!['MIT','BSD-3-Clause'].includes(pkg.license))throw Error('UNKNOWN_RUNTIME_LICENSE: '+name);let found=false;for(const f of ['LICENSE','LICENSE.txt','LICENSE.md','license','license.txt']){try{const st=await lstat(join(dir,f));if(!st.isFile()||st.isSymbolicLink()||!st.size)throw Error('INVALID_LICENSE');files.push('node_modules/'+name+'/'+f);found=true;break;}catch(e){if(e.code!=='ENOENT')throw e;}}if(!found)throw Error('MISSING_LICENSE: '+name);}await verifyJpegNotices(rootDir);for(const f of files){const st=await lstat(join(rootDir,f));if(!st.isFile()||st.isSymbolicLink()||!st.size)throw Error('INVALID_LICENSE: '+f);}return files;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){await approvedTerms();const {verifyResourceApproval}=await import('./resource-audit.mjs');await verifyResourceApproval();const files=await licenseFiles();console.log('PASS: approved terms digest and local runtime notices: '+files.join(', '));console.log('Manual review of all licenses, provenance and legal obligations remains required.');}
