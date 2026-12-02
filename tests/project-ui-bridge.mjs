// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Test-only subprocess: real document and file services; native dialogs replaced by deterministic fixtures.
import {createInterface} from 'node:readline';import {join} from 'node:path';import {createProjects} from '../desktop/main/projects.mjs';import {createProjectController} from '../desktop/main/project-controller.mjs';
const dir=process.argv[2];if(!dir)throw Error('test directory required');const file=join(dir,'test.patina');let savePath=file,openPath=file,response=1;
const p=createProjects(dir),c=createProjectController(p,{showMessageBox:async()=>({response}),showSaveDialog:async()=>({canceled:false,filePath:savePath}),showOpenDialog:async()=>({canceled:false,filePaths:[openPath]})});await c.initialize();
for await(const line of createInterface({input:process.stdin})){let reply;try{const {command,payload}=JSON.parse(line);switch(command){case 'get':reply=c.get();break;case 'testSavePath':savePath=join(dir,payload);reply=true;break;case 'testOpenPath':openPath=join(dir,payload);reply=true;break;case 'testResponse':response=payload;reply=true;break;default:reply={ok:true,state:await c.command(command,payload===null?undefined:payload)}}}catch(e){reply={ok:false,error:e.message,state:c.get()}}process.stdout.write(JSON.stringify(reply)+'\n');}
