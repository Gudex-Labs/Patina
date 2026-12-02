// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,extname,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {safePath} from '../../packages/io/project-files.mjs';
import {MAX_SOURCE} from '../../packages/mesh/geometry.mjs';
const run=promisify(execFile);
export async function withConvertedMesh(file,signal,consume){
 if(extname(file).toLowerCase()!=='.fbx')return consume(file);
 if(signal?.aborted)throw Error('IMPORT_CANCELLED');
 const configured=process.env.PATINA_BLENDER_PATH;
 if(!configured||!isAbsolute(configured)||!/^blender(?:\.exe)?$/i.test(basename(configured)))throw Error('FBX_CONVERTER_REQUIRED');
 const executable=await safePath(configured,false),source=await safePath(file,false);if((await stat(source)).size>MAX_SOURCE)throw Error('MESH_LIMIT');
 const folder=await mkdtemp(join(tmpdir(),'patina-fbx-'));const output=join(folder,'mesh.glb');
 try{
  const args=['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',fileURLToPath(new URL('../../scripts/convert-fbx.py',import.meta.url)),'--',source,output];
  // Do not forward the launcher's SDK transport or Blender environment overrides.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|LANG|LC_ALL|DISPLAY|XDG_RUNTIME_DIR)$/i.test(k)));
  try{await run(executable,args,{timeout:90000,signal,windowsHide:true,shell:false,maxBuffer:1024*1024,env,cwd:folder});}catch(e){if(signal?.aborted)throw Error('IMPORT_CANCELLED');if(e.killed)throw Error('IMPORT_TIMEOUT');throw Error('FBX_CONVERSION_FAILED');}
  if(signal?.aborted)throw Error('IMPORT_CANCELLED');
  const result=await consume(output);result.mesh.name=basename(source);return result;
 }finally{await rm(folder,{recursive:true,force:true});}
}
