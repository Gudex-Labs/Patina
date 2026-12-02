// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Versioned workspace layout, independent of DOM and project files.
export const workspacePanels=Object.freeze(['assets','texture','layers','properties','baking']);
export const workspaceSides=Object.freeze(['left','right','top','bottom','float']);
const finite=(v,d,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):d;
const rect=r=>({x:finite(r?.x,.25,0,1),y:finite(r?.y,.15,0,1),w:finite(r?.w,340,180,1400),h:finite(r?.h,320,140,1000)});
const group=(tabs,side,weight=1,active=tabs[0])=>({tabs,side,weight,active,...(side==='float'?{rect:rect()}: {})});
export function workspacePreset(name='painting'){
 const groups=[group(['assets'],name==='classic'?'bottom':'left'),group(['texture'],'right'),group(['layers'],'right',2),group(['properties','baking'],'right',3,name==='baking'?'baking':'properties')];
 if(name==='uv')groups[0].side='bottom';
 if(name==='baking'){groups[1].weight=1;groups[2].weight=1;groups[3].weight=4;}
 return {version:2,groups,closed:[],top:.25,bottom:.3};
}
export function normalizeWorkspace(input,layout='painting'){
 if(!input||!Array.isArray(input.groups)||!Array.isArray(input.closed))return workspacePreset(layout);
 const used=new Set(),groups=[];
 for(const g of input.groups.slice(0,5)){
  if(!Array.isArray(g?.tabs))continue;
  const tabs=g.tabs.filter(k=>workspacePanels.includes(k)&&!used.has(k)&&(used.add(k),true));if(!tabs.length)continue;
  const side=workspaceSides.includes(g.side)?g.side:'right';
  groups.push({...group(tabs,side,finite(g.weight,1,.25,20),tabs.includes(g.active)?g.active:tabs[0]),...(side==='float'?{rect:rect(g.rect)}:{})});
 }
 // Migrate v1 layouts: Assets used to be outside the dock model.
 if(input.version!==2&&!used.has('assets')){groups.unshift(group(['assets'],layout==='classic'?'bottom':'left'));used.add('assets');}
 return {version:2,groups,closed:workspacePanels.filter(k=>!used.has(k)),top:finite(input.top,.25,.12,.44),bottom:finite(input.bottom,.3,.12,.44)};
}
export function workspaceAction(input,op,id,target=null,zone='tab'){
 const d=normalizeWorkspace(input);if(!workspacePanels.includes(id))return d;
 const src=d.groups.find(g=>g.tabs.includes(id));
 if(op==='activate'){if(src)src.active=id;return d;}
 if(op==='open'){if(src)src.active=id;else d.groups.push(group([id],id==='assets'?'left':'right'));return normalizeWorkspace(d);}
 if(op==='move'&&(!workspacePanels.includes(target)||id===target||!d.groups.some(g=>g.tabs.includes(target))))return d;
 if(op==='side'&&!workspaceSides.includes(target))return d;
 if(!['close','move','side'].includes(op))return d;
 if(src){src.tabs=src.tabs.filter(k=>k!==id);if(src.active===id)src.active=src.tabs[0];d.groups=d.groups.filter(g=>g.tabs.length);}
 if(op==='side')d.groups.push(group([id],target));
 if(op==='move'){
  const dest=d.groups.find(g=>g.tabs.includes(target));
  if(zone==='tab'){const index=dest.tabs.indexOf(target);dest.tabs.splice(index+1,0,id);dest.active=id;}
  else {const next=group([id],dest.side,dest.weight);if(dest.side==='float')next.rect=rect({x:dest.rect.x+.08,y:dest.rect.y+.08,w:dest.rect.w,h:dest.rect.h});d.groups.splice(d.groups.indexOf(dest)+(zone==='after'?1:0),0,next);}
 }
 return normalizeWorkspace(d);
}
export function floatBounds(r,width,height){
 const v=rect(r),w=Math.min(v.w,Math.max(1,width)),h=Math.min(v.h,Math.max(1,height));
 return {left:Math.round(v.x*Math.max(0,width-w)),top:Math.round(v.y*Math.max(0,height-h)),width:w,height:h};
}
export function floatRect(bounds,width,height){return rect({x:bounds.left/Math.max(1,width-bounds.width),y:bounds.top/Math.max(1,height-bounds.height),w:bounds.width,h:bounds.height});}
export function normalizeWorkspaces(input){
 if(!Array.isArray(input))return [];const result=[],seen=new Set();
 for(const x of input.slice(0,8)){if(typeof x?.name!=='string')continue;const name=x.name.trim().slice(0,48);if(!name||/[\x00-\x1f\x7f]/.test(name)||seen.has(name))continue;seen.add(name);
 result.push({name,dock:normalizeWorkspace(x.dock),left:Math.round(finite(x.left,250,180,360)),right:Math.round(finite(x.right,330,240,440)),split:Math.round(finite(x.split,50,20,80)),view:['both','3d','2d'].includes(x.view)?x.view:'both',layout:['painting','uv','baking','classic'].includes(x.layout)?x.layout:'painting',assets:x.assets!==false,inspector:x.inspector!==false});}
 return result;
}
