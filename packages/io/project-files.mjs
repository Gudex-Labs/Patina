// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {deflate,inflate} from 'node:zlib';
import {promisify} from 'node:util';
import {inflateTile} from '../materials/tile-codec.mjs';
import {open,rename,unlink,lstat,mkdir,link} from 'node:fs/promises';
import {constants,renameSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {decode,encode,MAX_BYTES,MAX_PROJECT_BYTES} from '../document/document.mjs';
import {verifyProjectBaking} from '../baking/document-maps.mjs';
export const digest=b=>createHash('sha256').update(b).digest('hex');
import {createPathGuard} from './path-policy.mjs';
export const safePath=createPathGuard();
export async function readBounded(path,limit=MAX_BYTES){
 const p=await safePath(path,false);const before=await lstat(p);const fd=await open(p,constants.O_RDONLY|(process.platform==='win32'?0:constants.O_NOFOLLOW|constants.O_NONBLOCK));try{const stat=await fd.stat();if(!stat.isFile()||stat.nlink!==1||stat.ino!==before.ino||stat.dev!==before.dev)throw Error('UNSAFE_PATH');if(stat.size>limit)throw Error('FILE_TOO_LARGE');const chunks=[];let n=0;while(n<=limit){const buffer=Buffer.alloc(Math.min(65536,limit+1-n));const r=await fd.read(buffer,0,buffer.length,null);if(!r.bytesRead)break;n+=r.bytesRead;if(n>limit)throw Error('FILE_TOO_LARGE');chunks.push(buffer.subarray(0,r.bytesRead));}return Buffer.concat(chunks,n);}finally{await fd.close();}
}
export async function atomic(path,bytes,{exclusive=false,beforeCommit=null,signal}={}){
 const dest=await safePath(path,false),tmp=join(dirname(dest),'.patina-'+randomUUID()+'.tmp');let fd;
 try{fd=await open(tmp,'wx',0o600);await fd.writeFile(bytes);await fd.sync();await fd.close();fd=null;await safePath(dest,false);if(beforeCommit)await beforeCommit();if(signal?.aborted)throw Error('ASSET_CANCELLED');if(exclusive){try{await link(tmp,dest);}catch(e){if(e.code==='EEXIST')throw Error('FILE_CHANGED');throw e;}await unlink(tmp);}else if(signal)renameSync(tmp,dest);else await rename(tmp,dest);if(process.platform!=='win32'){try{const dir=await open(dirname(dest),'r');try{await dir.sync()}finally{await dir.close()}}catch{/* best effort */}}}finally{await fd?.close().catch(()=>{});await unlink(tmp).catch(()=>{});}
}
const magic=Buffer.from('PATINA10\0','ascii'),zip=promisify(deflate),unzip=promisify(inflate);
const isContainer=bytes=>bytes.subarray(0,magic.length).equals(magic);
const diskLimit=MAX_PROJECT_BYTES+1024*1024;
export async function readProjectBytes(path){const bytes=await readBounded(path,diskLimit);if(!isContainer(bytes)&&bytes.length>MAX_BYTES)throw Error('FILE_TOO_LARGE');return bytes;}
async function unpack(bytes){
 if(!isContainer(bytes))return bytes;
 if(bytes.length<magic.length+4)throw Error('INVALID_JSON');const size=bytes.readUInt32LE(magic.length);
 if(!size||size>MAX_PROJECT_BYTES)throw Error('FILE_TOO_LARGE');
 try{const raw=await unzip(bytes.subarray(magic.length+4),{maxOutputLength:size});if(raw.length!==size)throw Error('INVALID_JSON');return raw;}catch{throw Error('INVALID_JSON');}
}
async function pack(bytes,binary){
 if(bytes.length>(binary?MAX_PROJECT_BYTES:MAX_BYTES))throw Error('FILE_TOO_LARGE');
 if(!binary)return bytes;
 const header=Buffer.alloc(magic.length+4);magic.copy(header);header.writeUInt32LE(bytes.length,magic.length);
 const result=Buffer.concat([header,await zip(bytes,{level:1})]);if(result.length>diskLimit)throw Error('FILE_TOO_LARGE');return result;
}
export function verifyTextureTiles(doc){
 const checked=new Set();const verify=(tiles,components)=>{for(const t of tiles){const key=components+':'+t;if(!checked.has(key)){inflateTile(t,components);if(checked.size<1024)checked.add(key);}}};
 const visit=list=>{for(const l of list){for(const m of Object.values(l.fillMaps??{}))if(m.encoding)verify(m.tiles,m.components);if(l.mask?.bitmap?.encoding)verify(l.mask.bitmap.tiles,1);visit(l.children);}};
 for(const list of doc.layerStacks??[])visit(list);return doc;
}
export async function loadProject(path){const file=await safePath(path);const raw=await readProjectBytes(file);let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await unpack(raw))}catch(e){if(e.message==='FILE_TOO_LARGE')throw e;throw Error('INVALID_JSON')}return {file,doc:await verifyProjectBaking(verifyTextureTiles(decode(text))),hash:digest(raw)};}
// expectedHash: null requires a nonexistent destination; a hash is an explicit overwrite baseline.
export async function saveProject(path,doc,expectedHash=null){
 const file=await safePath(path),bytes=await pack(Buffer.from(encode(doc)),doc.version>=10);let previous=null;try{previous=await readProjectBytes(file);}catch(e){if(e.code!=='ENOENT')throw e;}
 if((previous?digest(previous):null)!==expectedHash)throw Error('FILE_CHANGED');
 if(previous){await atomic(file+'.bak',previous);const latest=await readProjectBytes(file);if(digest(latest)!==expectedHash)throw Error('FILE_CHANGED');}
 await atomic(file,bytes,{exclusive:expectedHash===null,beforeCommit:expectedHash===null?null:async()=>{if(digest(await readProjectBytes(file))!==expectedHash)throw Error('FILE_CHANGED');}});return {file,hash:digest(bytes)};
}
export async function readJson(path){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await unpack(await readProjectBytes(path))));}
export async function writeJson(path,o){await mkdir(dirname(path),{recursive:true});const bytes=await pack(Buffer.from(JSON.stringify(o,null,2)),o?.format==='gudex.patina'&&o.version>=10);await atomic(path,bytes);}
export async function removeFile(path){try{await safePath(path,false);await unlink(path);}catch(e){if(e.code!=='ENOENT')throw e;}}

export async function writeRecovery(path,projectJson,originalFile) {
  const bytes=Buffer.from('{"version":1,"document":'+projectJson+',"originalFile":'+JSON.stringify(originalFile)+'}');
  await atomic(path,await pack(bytes,/"version"\s*:\s*10\b/.test(projectJson.slice(0,160))));
}
