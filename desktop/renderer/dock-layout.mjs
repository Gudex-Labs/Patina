// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

export const panels=Object.freeze(['texture','layers','properties','baking']);
export const defaultDock=()=>({groups:[{tabs:['texture'],active:'texture',weight:1},{tabs:['layers'],active:'layers',weight:2},{tabs:['properties','baking'],active:'properties',weight:3}],closed:[]});
export function normalizeDock(input){
 if(!input||!Array.isArray(input.groups)||!Array.isArray(input.closed))return defaultDock();
 const used=new Set(),groups=[];
 for(const g of input.groups.slice(0,4)){if(!Array.isArray(g?.tabs))continue;const tabs=g.tabs.filter(k=>panels.includes(k)&&!used.has(k)&&(used.add(k),true));if(tabs.length)groups.push({tabs,active:tabs.includes(g.active)?g.active:tabs[0],weight:Math.min(20,Math.max(.25,Number.isFinite(g.weight)?g.weight:1))});}
 const closed=panels.filter(k=>!used.has(k));return {groups,closed};
}
export function dockAction(input,op,id,target=null,zone='tab'){
 const d=normalizeDock(input);if(!panels.includes(id)||!['activate','open','close','move'].includes(op))return d;
 const g=d.groups.find(g=>g.tabs.includes(id));
 if(op==='activate'){if(g)g.active=id;return d;}
 if(op==='open'){if(g)g.active=id;else d.groups.push({tabs:[id],active:id,weight:1});return normalizeDock(d);}
 if(op==='move'&&(id===target||!panels.includes(target)||!d.groups.some(g=>g.tabs.includes(target))))return d;
 if(g){g.tabs=g.tabs.filter(k=>k!==id);if(g.active===id)g.active=g.tabs[0];d.groups=d.groups.filter(g=>g.tabs.length);}
 if(op==='move'){const dest=d.groups.find(g=>g.tabs.includes(target));if(zone==='tab'){dest.tabs.push(id);dest.active=id;}else d.groups.splice(d.groups.indexOf(dest)+(zone==='after'?1:0),0,{tabs:[id],active:id,weight:dest.weight});}
 return normalizeDock(d);
}
