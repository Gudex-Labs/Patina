// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Test-only real asset/project services, no native dialogs or Electron.
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createProjects} from '../desktop/main/projects.mjs';
import {createProjectController} from '../desktop/main/project-controller.mjs';
import {createAssetController} from '../desktop/main/asset-controller.mjs';
import {createAssetLibrary} from '../packages/asset-library/library.mjs';
const dir=process.argv[2],p=createProjects(dir),c=createProjectController(p,{});
await c.initialize();await p.new({name:'Smart UI',resolution:256,normalConvention:'opengl'});await p.importMesh(fileURLToPath(new URL('../assets/starter/mesh/two-material-cube.obj',import.meta.url)));
const a=createAssetController(createAssetLibrary(join(dir,'assets'),{includeSmart:true}),{},{applySmart:c.applySmart,applySmartMask:c.applySmartMask,saveSmartRecipe:c.saveSmartRecipe});
for await(const line of createInterface({input:process.stdin})){let reply;try{const {command,payload}=JSON.parse(line);if(command==='get')reply=c.get();else if(command.startsWith('asset'))reply=await a[command](...payload);else reply={ok:true,state:await c.command(command,payload)};}catch(e){reply={ok:false,error:e.message,state:c.get()};}process.stdout.write(JSON.stringify(reply)+'\n');}
