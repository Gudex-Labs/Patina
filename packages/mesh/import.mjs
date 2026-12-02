// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {basename,dirname,extname,join} from 'node:path';
import {readBounded,safePath} from '../io/project-files.mjs';
import {MAX_SOURCE,fail,diagnose} from './geometry.mjs';
import {importOptions} from './import-options.mjs';
import {parseFBX} from './fbx.mjs';
import {parsePLY} from './ply.mjs';
import {parseOBJ} from './obj.mjs';import {parseGLTF} from './gltf.mjs';
export async function importMesh(file,input,{diagnostics=true}={}){const options=importOptions(input);file=await safePath(file,false);const name=basename(file),format=extname(file).slice(1).toLowerCase();if(!['obj','gltf','glb','ply','fbx'].includes(format))fail('UNSUPPORTED_MESH');if(options.uvChannel!==0&&['obj','ply'].includes(format))fail('MISSING_UV');const bytes=await readBounded(file,MAX_SOURCE);let mesh;if(format==='fbx'){mesh=parseFBX(bytes,name,options);}else if(format==='ply'){mesh=parsePLY(bytes,name);}else if(format==='obj'){let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('INVALID_MESH')}mesh=parseOBJ(text,name);}else mesh=await parseGLTF(bytes,name,format,async(uri,limit)=>{let decoded;try{decoded=decodeURIComponent(uri)}catch{fail('INVALID_GLTF')}if(!decoded||decoded.length>1024||/[\\:?#\x00-\x1f]/.test(decoded)||decoded.split('/').some(s=>!s||s==='.'||s==='..'))fail('UNSAFE_PATH');return readBounded(join(dirname(file),...decoded.split('/')),limit);},options);return diagnostics?{mesh,diagnostics:diagnose(mesh)}:{mesh};}
