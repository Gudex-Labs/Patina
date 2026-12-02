// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {normalizeDock,dockAction,panels} from './dock-layout.mjs';
export function mountDock(host,layout,{label,onChange,bake,disabled}){
 if(!host)return;const original=[...host.querySelectorAll(':scope > .dockblock')];if(original.length!==3)return;
 const map=new Map(original.map((n,i)=>[panels[i],n]));const b=document.createElement('section');b.className='dockblock';const body=document.createElement('div');body.className='panelbody';const launch=document.createElement('button');launch.className='outline';launch.textContent=label('openBake');launch.disabled=disabled;launch.addEventListener('click',bake);body.append(launch);b.append(body);map.set('baking',b);
 const d=normalizeDock(layout);let drag=null;
 const bar=document.createElement('div');bar.className='dock-reopen';for(const k of d.closed){const button=document.createElement('button');button.textContent='+ '+label(k);button.addEventListener('click',()=>onChange(dockAction(d,'open',k)));bar.append(button);}if(d.closed.length)host.append(bar);
 const stack=document.createElement('div');stack.className='dock-stack';host.append(stack);
 function dropzone(el,target,zone){el.addEventListener('dragover',e=>{if(!drag)return;e.preventDefault();e.dataTransfer.dropEffect='move';el.classList.add('dock-drop');});el.addEventListener('dragleave',()=>el.classList.remove('dock-drop'));el.addEventListener('drop',e=>{if(!drag)return;e.preventDefault();e.stopPropagation();const id=drag;drag=null;onChange(dockAction(d,'move',id,target,zone));});}
 for(const [i,g] of d.groups.entries()){
  const group=document.createElement('div');group.className='dock-group';group.style.flexGrow=g.weight;const tabs=document.createElement('div');tabs.className='dock-tabs';tabs.setAttribute('role','tablist');
  for(const k of g.tabs){const tab=document.createElement('button');tab.textContent=label(k);tab.className=g.active===k?'active':'';tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(g.active===k));tab.draggable=true;tab.addEventListener('click',()=>onChange(dockAction(d,'activate',k)));tab.addEventListener('dragstart',e=>{drag=k;e.dataTransfer.setData('application/x-patina-dock',k);e.dataTransfer.effectAllowed='move';});tab.addEventListener('dragend',()=>{drag=null;host.querySelectorAll('.dock-drop').forEach(el=>el.classList.remove('dock-drop'));});dropzone(tab,k,'tab');tabs.append(tab);}
  const close=document.createElement('button');close.className='dock-close';close.textContent='×';close.title=label('close');close.setAttribute('aria-label',label('close')+' '+label(g.active));close.addEventListener('click',()=>onChange(dockAction(d,'close',g.active)));tabs.append(close);group.append(tabs);const top=document.createElement('div');top.className='dock-dropzone';dropzone(top,g.active,'before');group.append(top);
  for(const k of g.tabs){const node=map.get(k);node.dataset.dockPane=k;node.hidden=k!==g.active;group.append(node);}
  const bottom=document.createElement('div');bottom.className='dock-dropzone';dropzone(bottom,g.active,'after');group.append(bottom);stack.append(group);
  if(i<d.groups.length-1){const splitter=document.createElement('div');splitter.className='dock-hsplit';splitter.tabIndex=0;splitter.setAttribute('role','separator');splitter.setAttribute('aria-orientation','horizontal');splitter.setAttribute('aria-label',label('resize'));stack.append(splitter);
   const adjust=(dy,save)=>{const next=splitter.nextElementSibling;if(!next)return;const total=group.clientHeight+next.clientHeight;const a=Math.max(60,Math.min(total-60,group.clientHeight+dy));if(total<120)return;const w=g.weight+d.groups[i+1].weight;g.weight=Math.min(20,Math.max(.25,w*a/total));d.groups[i+1].weight=Math.min(20,Math.max(.25,w*(1-a/total)));group.style.flexGrow=g.weight;next.style.flexGrow=d.groups[i+1].weight;if(save)onChange(d);};
   splitter.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();adjust(e.key==='ArrowUp'?-12:12,true);}});
   splitter.addEventListener('pointerdown',e=>{e.preventDefault();splitter.setPointerCapture(e.pointerId);let y=e.clientY;const move=ev=>{adjust(ev.clientY-y,false);y=ev.clientY;};const end=()=>{splitter.removeEventListener('pointermove',move);splitter.removeEventListener('pointerup',end);splitter.removeEventListener('pointercancel',end);onChange(d);};splitter.addEventListener('pointermove',move);splitter.addEventListener('pointerup',end);splitter.addEventListener('pointercancel',end);});
  }
 }
 // Keep hidden panes out of the layout but retain their markup for existing handlers/tests.
 for(const k of d.closed){const node=map.get(k);node.dataset.dockPane=k;node.hidden=true;host.append(node);}
}
