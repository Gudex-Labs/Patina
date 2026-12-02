// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,symlink,rm,writeFile,link,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createPathGuard} from '../packages/io/path-policy.mjs';
import {safePath} from '../packages/io/project-files.mjs';

// Model Windows lstat/realpath semantics; these are policy tests, not Windows integration tests.
function windowsFixture(){
 const paths=new Map();let next=1n;
 const add=(path,type='dir',identity=null,canonical=path)=>{
  const s={dev:1n,ino:identity??next++,nlink:1n,isDirectory:()=>type==='dir',isFile:()=>type==='file',isSymbolicLink:()=>type==='link'};
  paths.set(path.toLowerCase(),{s,canonical});return s.ino;
 };
 add('C:\\');add('C:\\Users');
 const user=add('C:\\Users\\Пользователь');
 add('C:\\Users\\USER~1','dir',user,'C:\\Users\\Пользователь');
 const temp=add('C:\\Users\\Пользователь\\Temp');
 add('C:\\Users\\USER~1\\Temp','dir',temp,'C:\\Users\\Пользователь\\Temp');
 add('C:\\Users\\Пользователь\\Temp\\Existing.patina','file');
 const get=p=>{const r=paths.get(p.toLowerCase());if(!r)throw Object.assign(Error('missing'),{code:'ENOENT'});return r;};
 const guard=createPathGuard({platform:'win32',io:{lstat:async p=>get(p).s,realpath:async p=>get(p).canonical}});
 return {guard,add};
}
const temp='C:\\Users\\Пользователь\\Temp';
test('Windows path policy accepts same-directory short-name expansion for a new file',async()=>{
 const {guard}=windowsFixture();assert.equal(await guard('C:\\Users\\USER~1\\Temp\\new.patina'),temp+'\\new.patina');
});
test('Windows path policy canonicalizes case for existing files',async()=>{
 const {guard}=windowsFixture();assert.equal(await guard('c:/users/USER~1/temp/existing.PATINA'),temp+'\\Existing.patina');
});
test('Windows path policy rejects junctions in ancestors even on the same drive',async()=>{
 const {guard,add}=windowsFixture();add('C:\\Users\\Junction','link',null,temp);await assert.rejects(guard('C:\\Users\\Junction\\new.patina'),/UNSAFE_PATH/);
});
test('Windows path policy rejects different identity instead of trusting realpath',async()=>{
 const {guard,add}=windowsFixture();add('C:\\Users\\Other','dir',null,temp);await assert.rejects(guard('C:\\Users\\Other\\new.patina'),/UNSAFE_PATH/);
});
test('Windows path policy rejects file symlinks, UNC, ADS and device names',async()=>{
 const {guard,add}=windowsFixture();add(temp+'\\link.patina','link');await assert.rejects(guard(temp+'\\link.patina'),/UNSAFE_PATH/);
 for(const path of ['\\\\server\\share\\a.patina','\\\\?\\C:\\a.patina',temp+'\\CON.patina',temp+'\\a:stream.patina',temp+'\\NUL.txt',temp+'\\bad. \\a.patina','C:relative.patina'])await assert.rejects(guard(path,false),/INVALID_PATH/);
});
test('Windows path policy accepts extended DOS prefix from trusted realpath only',async()=>{
 const {guard,add}=windowsFixture();add(temp+'\\extended.patina','file',null,'\\\\?\\'+temp+'\\extended.patina');assert.equal(await guard(temp+'\\extended.patina'),temp+'\\extended.patina');
});
test('actual filesystem: Unicode paths accepted, linked ancestor and hardlinked file rejected',async t=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'patina-path-')));t.after(()=>rm(dir,{recursive:true,force:true}));
 const sub=join(dir,'Проекты 2026');await mkdir(sub);const file=join(sub,'Модель.patina');assert.equal(await safePath(file),file);await writeFile(file,'test');assert.equal(await safePath(file),file);
 const alias=join(dir,'linked');await symlink(sub,alias,process.platform==='win32'?'junction':'dir');await assert.rejects(safePath(join(alias,'Модель.patina')),/UNSAFE_PATH/);
 await link(file,join(sub,'hardlink.patina'));await assert.rejects(safePath(file),/UNSAFE_PATH/);
});
