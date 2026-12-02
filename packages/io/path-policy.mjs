// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {lstat,realpath} from 'node:fs/promises';
import {win32,posix} from 'node:path';

// Keep the policy independently testable with Windows path syntax on non-Windows hosts.
// Only trusted filesystem results may contain the extended-length DOS prefix.
function windowsPath(value, trusted=false) {
  if(trusted && /^\\\\\?\\[a-z]:\\/i.test(value)) value=value.slice(4);
  if(!/^[a-z]:[\\/]/i.test(value)) throw Error('INVALID_PATH');
  for(const component of value.slice(3).split(/[\\/]/)) {
    if(!component) continue;
    if(/[<>:"|?*\x00-\x1f]/.test(component)||/[ .]$/.test(component)||
       /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(component)) {
      throw Error('INVALID_PATH');
    }
  }
  return win32.normalize(value);
}

const sameIdentity=(a,b)=>a.ino===b.ino&&a.dev===b.dev;

export function createPathGuard({platform=process.platform,io={lstat,realpath}}={}) {
  const windows=platform==='win32', p=windows?win32:posix;
  const stat=path=>io.lstat(path,{bigint:true});
  const assertDirectory=s=>{if(!s.isDirectory()||s.isSymbolicLink())throw Error('UNSAFE_PATH');};
  const assertFile=s=>{if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1n)throw Error('UNSAFE_PATH');};
  async function checkAncestors(path){
    // lstat each prefix: a junction/symlink higher in the path must not be hidden
    // by realpath, even when it happens to point at a directory on the same drive.
    const root=p.parse(path).root;
    let prefix=root;
    assertDirectory(await stat(prefix));
    for(const part of path.slice(root.length).split(p.sep).filter(Boolean)){
      prefix=p.join(prefix,part);
      assertDirectory(await stat(prefix));
    }
  }
  function canonical(value){
    if(windows){try{return windowsPath(value,true);}catch{throw Error('UNSAFE_PATH');}}
    return value;
  }
  async function safeDirectory(parent){
    await checkAncestors(parent);
    const before=await stat(parent);
    const real=canonical(await io.realpath(parent));
    if(!windows&&real!==parent)throw Error('UNSAFE_PATH');
    if(windows&&p.parse(real).root.toLowerCase()!==p.parse(parent).root.toLowerCase())throw Error('UNSAFE_PATH');
    if(real!==parent)await checkAncestors(real);
    const after=await stat(real);
    assertDirectory(after);
    if(!sameIdentity(before,after)||!sameIdentity(before,await stat(parent)))throw Error('UNSAFE_PATH');
    return real;
  }
  function normalized(path,project=false){
    if(typeof path!=='string'||!path||path.includes('\0')||(project&&p.extname(path).toLowerCase()!=='.patina'))throw Error('INVALID_PATH');
    // Validate raw Windows spelling before normalization can hide unsafe suffixes.
    return windows?windowsPath(path):p.resolve(path);
  }
  async function safePath(path,project=true){
    const full=normalized(path,project);
    const parent=await safeDirectory(p.dirname(full));
    const file=p.join(parent,p.basename(full));
    let before;
    try{before=await stat(file);}catch(e){if(e.code==='ENOENT')return file;throw e;}
    assertFile(before);
    const real=canonical(await io.realpath(file));
    if(!windows&&real!==file)throw Error('UNSAFE_PATH');
    if(p.dirname(real)!==parent)throw Error('UNSAFE_PATH');
    const after=await stat(real);assertFile(after);
    if(!sameIdentity(before,after)||!sameIdentity(before,await stat(file)))throw Error('UNSAFE_PATH');
    return real;
  }
  safePath.directory=path=>safeDirectory(normalized(path));
  safePath.inspect=async path=>{
    const full=normalized(path);
    const parent=await safeDirectory(p.dirname(full));
    const entry=await stat(p.join(parent,p.basename(full)));
    if(entry.isDirectory())return {path:await safeDirectory(full),directory:true};
    return {path:await safePath(full,false),directory:false};
  };
  return safePath;
}
