// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readdir,readFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {SourceTextModule} from 'node:vm';
import {join,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const dirs=['desktop','packages','scripts','tests','vendor'];
let count=0,links=0,errors=0;
for(const dir of dirs){
 for(const item of await readdir(join(root,dir),{recursive:true,withFileTypes:true})){
  if(!item.isFile()||!/\.(mjs|cjs)$/.test(item.name))continue;
  const path=join(item.parentPath,item.name),name=relative(root,path);count++;
  if(item.name.endsWith('.cjs')){
   const r=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});
   if(r.status!==0)errors++;
   continue;
  }
  try{
   const source=await readFile(path,'utf8');
   // Compile only: never evaluate application, tests or renderer modules.
   const module=new SourceTextModule(source,{identifier:pathToFileURL(path).href});
   for(const spec of module.dependencySpecifiers){
    if(!spec.startsWith('./')&&!spec.startsWith('../'))continue;
    links++;
    try{
     const target=fileURLToPath(new URL(spec,pathToFileURL(path)));
     if(!(await stat(target)).isFile())throw Error('not a file');
    }catch{
     console.error(`Missing local import: ${name} -> ${spec}`);errors++;
    }
   }
  }catch(error){console.error(`${name}: ${error.message}`);errors++;}
 }
}
if(errors){console.error(`Source checks failed: ${errors} error(s). Restore missing update files before starting Patina.`);process.exitCode=1;}
else console.log(`Syntax checks passed; ${count} modules checked, ${links} static local imports resolved.`);
