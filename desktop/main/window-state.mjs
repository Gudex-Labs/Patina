// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readFile,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
const validRect=r=>r&&['x','y','width','height'].every(k=>Number.isSafeInteger(r[k])&&Math.abs(r[k])<=100000)&&r.width>=100&&r.height>=100;
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
export function restoreWindowState(saved,areas,primary){
 const screens=areas.filter(validRect);const fallback=validRect(primary)?primary:screens[0]??{x:0,y:0,width:1440,height:900};
 const r=saved?.bounds;let area=fallback;if(validRect(r)){const sorted=[...screens].sort((a,b)=>overlap(r,b)-overlap(r,a));if(sorted.length&&overlap(r,sorted[0])>0)area=sorted[0];}
 const w=Math.min(area.width,Math.max(Math.min(1000,area.width),validRect(r)?r.width:1440));const h=Math.min(area.height,Math.max(Math.min(640,area.height),validRect(r)?r.height:900));
 const inside=validRect(r)&&overlap(r,area)>0;
 const x=inside?Math.max(area.x,Math.min(area.x+area.width-w,r.x)):area.x+Math.floor((area.width-w)/2);
 const y=inside?Math.max(area.y,Math.min(area.y+area.height-h,r.y)):area.y+Math.floor((area.height-h)/2);
 return {bounds:{x,y,width:w,height:h},maximized:saved?.maximized===true};
}
export function effectiveZoom(scale,width,height){const requested=[100,125,150,200].includes(scale)?scale/100:1;return Math.max(.5,Math.min(requested,width/1000,height/640));}
export async function loadWindowState(file){try{return JSON.parse(await readFile(file,'utf8'));}catch{return null;}}
export async function saveWindowState(file,state){if(!validRect(state?.bounds))throw Error('INVALID_WINDOW_BOUNDS');const tmp=file+'.'+randomUUID()+'.tmp';await mkdir(dirname(file),{recursive:true});try{await writeFile(tmp,JSON.stringify({bounds:state.bounds,maximized:state.maximized===true}),{flag:'wx',mode:0o600});await rename(tmp,file);}finally{await unlink(tmp).catch(()=>{});}}
