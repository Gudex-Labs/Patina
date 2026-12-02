// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {validateFillMap} from '../materials/fill-data.mjs';
import {validateStroke,MAX_STROKES,MAX_PAINT_RES,paintPixelBudget} from '../paint-engine/brush.mjs';
import {makeMask,validateMask,validateMaskStroke} from './masks.mjs';
// Layer tree: topmost first. Groups are pass-through with inherited channel opacity.
export const layerChannels=['baseColor','roughness','metallic','normal','height','ao','emissive','opacity'];
export const blends=['normal','multiply','screen','overlay','add','subtract','min','max'];
export const defaultsByChannel=[[.5,.5,.5],[.5,.5,.5],[0,0,0],[.5,.5,1],[0,0,0],[1,1,1],[0,0,0],[1,1,1]];
const plain=o=>o&&Object.getPrototypeOf(o)===Object.prototype;
const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const unitValue=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validName=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=120&&!/[\x00-\x1f\x7f]/.test(x);
const fail=()=>{throw Error('INVALID_LAYER');};
export function hasSpatialStrokes(list) {
  return list.some(layer=>Object.keys(layer.fillMaps??{}).length||layer.strokes?.length||layer.mask?.strokes.length||layer.mask?.bitmap||layer.mask?.anchor||hasSpatialStrokes(layer.children));
}

export function validateStacks(stacks,count,res=null) {
  if(!Array.isArray(stacks)||stacks.length!==count) fail();
  let total=0;
  const ids=new Set();
  function visit(list,depth) {
    if(!Array.isArray(list)||depth>9) fail();
    for(const [index,layer] of list.entries()) {
      if(layer?.mask?.anchor&&!list.slice(index+1).some(source=>source?.id===layer.mask.anchor&&source.mask))throw Error('ANCHOR_INVALID');
      if(!plain(layer)) fail();
      const keys=['id','name','type','visible','channels','children'];
      if(Object.hasOwn(layer,'strokes')) keys.push('strokes');
      if(Object.hasOwn(layer,'mask')) keys.push('mask');
      if(Object.hasOwn(layer,'fillMaps')) keys.push('fillMaps');
      if(++total>256||!exact(layer,keys)||typeof layer.id!=='string'||!uuid.test(layer.id)||ids.has(layer.id)||
        !validName(layer.name)||!['fill','paint','group'].includes(layer.type)||typeof layer.visible!=='boolean'||
        !exact(layer.channels,layerChannels)||!Array.isArray(layer.children)||(layer.type!=='group'&&layer.children.length)) fail();
      ids.add(layer.id);
      if(Object.hasOwn(layer,'strokes')) {
        if(layer.type!=='paint'||!Array.isArray(layer.strokes)||layer.strokes.length>MAX_STROKES) fail();
        if(res!==null) for(const stroke of layer.strokes) validateStroke(stroke,res);
      }
      if(Object.hasOwn(layer,'mask')) validateMask(layer.mask,res);
      if(Object.hasOwn(layer,'fillMaps')) {
        if(layer.type!=='fill'||!plain(layer.fillMaps)||!Object.keys(layer.fillMaps).length)fail();
        for(const [channel,map] of Object.entries(layer.fillMaps)){if(!layerChannels.includes(channel))fail();validateFillMap(map,res);if(map.encoding&&map.components!==(['baseColor','normal','emissive'].includes(channel)?3:1))fail();if(map.map.colorSpace==='srgb'&&!['baseColor','emissive'].includes(channel))fail();}
      }
      for(const key of layerChannels) {
        const c=layer.channels[key];
        if(!exact(c,['enabled','opacity','blend','value'])||typeof c.enabled!=='boolean'||!unitValue(c.opacity)||
          !blends.includes(c.blend)||((key==='normal'||layer.type==='group')&&c.blend!=='normal')||
          !Array.isArray(c.value)||c.value.length!==3||!c.value.every(unitValue)||
          (!['baseColor','normal','emissive'].includes(key)&&!(c.value[0]===c.value[1]&&c.value[1]===c.value[2]))) fail();
      }
      if(layer.children.length) visit(layer.children,depth+1);
    }
  }
  for(const stack of stacks) visit(stack,1);
  if(res!==null) {
    const painted=stacks.filter(hasSpatialStrokes).length;
    if(painted&&(res>MAX_PAINT_RES||painted*res*res>paintPixelBudget(res))) throw Error('BRUSH_RESOLUTION');
  }
  return stacks;
}
export function makeLayer(type,name,id){return {id,name,type,visible:true,channels:Object.fromEntries(layerChannels.map((k,i)=>[k,{enabled:true,opacity:1,blend:'normal',value:[...defaultsByChannel[i]]}])),children:[]};}
export function findLayer(list,id){for(let i=0;i<list.length;i++){const node=list[i];if(node.id===id)return {node,list,index:i};const child=findLayer(node.children,id);if(child)return child;}return null;}
export function findVisibleLayer(list,id) {
  for(const layer of list) {
    if(!layer.visible) continue;
    if(layer.id===id) return layer;
    const child=findVisibleLayer(layer.children,id);
    if(child) return child;
  }
  return null;
}
function replaceLayer(list,id,update,parentVisible=true) {
  for(const [index,layer] of list.entries()) {
    const visible=parentVisible&&layer.visible;
    let next;
    if(layer.id===id) {
      next=update(layer,visible);
    } else if(layer.children.length) {
      const children=replaceLayer(layer.children,id,update,visible);
      if(children) next={...layer,children};
    }
    if(next) {
      const copy=list.slice();
      copy[index]=next;
      return copy;
    }
  }
  return null;
}

const maskFields=new Map([
  ['mask-add','base'],['mask-remove',null],['mask-rename','value'],['mask-enable','value'],
  ['mask-invert','value'],['mask-copy','sourceId'],['mask-stroke','stroke'],['mask-paste','mask'],['mask-bitmap','bitmap']
]);

function applyMaskCommand(root,command) {
  const {op,id}=command;
  const field=maskFields.get(op);
  if(!exact(command,field?['slot','op','id',field]:['slot','op','id'])) fail();
  const sourceMask=op==='mask-copy'?findLayer(root,command.sourceId)?.node.mask:null;
  return replaceLayer(root,id,(layer,visible)=>{
    const {mask}=layer;
    if(op==='mask-bitmap') {
      if(mask) throw Error('INVALID_MASK');
      return {...layer,mask:validateMask({...makeMask(0),bitmap:command.bitmap})};
    }
    if(op==='mask-add') {
      if(mask) throw Error('INVALID_MASK');
      return {...layer,mask:makeMask(command.base)};
    }
    if(op==='mask-paste') return {...layer,mask:structuredClone(validateMask(command.mask,command.mask?.bitmap?.resolution??MAX_PAINT_RES))};
    if(op==='mask-copy') {
      if(!sourceMask) throw Error('INVALID_MASK');
      return {...layer,mask:structuredClone(sourceMask)};
    }
    if(!mask) throw Error('INVALID_MASK');
    if(op==='mask-remove') {
      const next={...layer};
      delete next.mask;
      return next;
    }
    const next={...mask};
    switch(op) {
      case 'mask-rename':next.name=command.value;break;
      case 'mask-enable':next.enabled=command.value;break;
      case 'mask-invert':next.inverted=command.value;break;
      case 'mask-stroke':
        if(!visible) fail();
        next.strokes=[...mask.strokes,structuredClone(validateMaskStroke(command.stroke))];
        break;
    }
    return {...layer,mask:next};
  });
}

export function applyLayerCommand(stacks,cmd,newId){if(!plain(cmd)||!Number.isInteger(cmd.slot)||!stacks[cmd.slot])fail();
 if(cmd.op==='smart-insert'||cmd.op==='material-insert'){
   if(!exact(cmd,['slot','op','node'])||cmd.node?.type!==(cmd.op==='smart-insert'?'group':'fill'))fail();
   const next=stacks.slice();next[cmd.slot]=[structuredClone(cmd.node),...stacks[cmd.slot]];return validateStacks(next,stacks.length);
 }
 if(cmd.op==='material-textures') {
   const replace=cmd.replace===true;
   if(!exact(cmd,['slot','op','id','values','maps',...(replace?['replace']:[])])||!plain(cmd.values)||!plain(cmd.maps))fail();
   const stack=replaceLayer(stacks[cmd.slot],cmd.id,layer=>{
     if(layer.type!=='fill')fail();
     const channels=replace?Object.fromEntries(layerChannels.map(k=>[k,{...layer.channels[k],enabled:false}])):{...layer.channels},fillMaps=replace?{}:{...layer.fillMaps};
     for(const [k,v] of Object.entries(cmd.values)){if(!layerChannels.includes(k))fail();channels[k]={...channels[k],enabled:true,value:v};delete fillMaps[k];}
     for(const [k,v] of Object.entries(cmd.maps)){if(!layerChannels.includes(k))fail();if(v===null)delete fillMaps[k];else {fillMaps[k]=v;channels[k]={...channels[k],enabled:true};}}
     const next={...layer,channels};if(Object.keys(fillMaps).length)next.fillMaps=fillMaps;else delete next.fillMaps;return next;
   });
   if(!stack)fail();const next=stacks.slice();next[cmd.slot]=stack;return validateStacks(next,stacks.length);
 }
 if(cmd.op==='material-apply') {
   if(!exact(cmd,['slot','op','id','values'])||!plain(cmd.values)) fail();
   const values=Object.entries(cmd.values);
   if(!values.length||values.length>layerChannels.length||values.some(([channel,value])=>!layerChannels.includes(channel)||
     !Array.isArray(value)||value.length!==3||!Array.from(value).every(unitValue))) fail();
   const stack=replaceLayer(stacks[cmd.slot],cmd.id,layer=>{
     if(layer.type!=='fill') fail();
     const channels={...layer.channels};
     for(const [channel,value] of values) channels[channel]={...channels[channel],enabled:true,value:[...value]};
     const next={...layer,channels};if(layer.fillMaps){next.fillMaps={...layer.fillMaps};for(const [k] of values)delete next.fillMaps[k];if(!Object.keys(next.fillMaps).length)delete next.fillMaps;}return next;
   });
   if(!stack) fail();
   const next=stacks.slice();
   next[cmd.slot]=stack;
   return validateStacks(next,stacks.length);
 }
 if(cmd.op==='stroke'||maskFields.has(cmd.op)){
   const root=stacks[cmd.slot];
   let stack;
   if(cmd.op==='stroke') {
     if(!exact(cmd,['slot','op','id','stroke'])) fail();
     stack=replaceLayer(root,cmd.id,(layer,visible)=>{
       if(layer.type!=='paint'||!visible) fail();
       return {...layer,strokes:[...layer.strokes??[],structuredClone(cmd.stroke)]};
     });
   } else stack=applyMaskCommand(root,cmd);
   if(!stack)fail();
   const next=stacks.slice();
   next[cmd.slot]=stack;
   return validateStacks(next,stacks.length);
 }
 const next=structuredClone(stacks),root=next[cmd.slot];const target=()=>{const hit=findLayer(root,cmd.id);if(!hit)fail();return hit;};const parent=id=>{if(id===null)return root;const p=findLayer(root,id)?.node;if(p?.type!=='group')fail();return p.children;};const insert=(list,i,node)=>{if(!Number.isInteger(i)||i<0||i>list.length)fail();list.splice(i,0,node);};switch(cmd.op){case 'add':if(!exact(cmd,['slot','op','type','name','parent','index']))fail();insert(parent(cmd.parent),cmd.index,makeLayer(cmd.type,cmd.name,newId()));break;case 'remove':{if(!exact(cmd,['slot','op','id']))fail();const h=target();h.list.splice(h.index,1);break;}case 'duplicate':{if(!exact(cmd,['slot','op','id']))fail();const h=target(),copy=structuredClone(h.node);const ids=new Map();const renew=n=>{const old=n.id;n.id=newId();ids.set(old,n.id);n.children.forEach(renew);};renew(copy);const remap=n=>{if(n.mask?.anchor&&ids.has(n.mask.anchor))n.mask.anchor=ids.get(n.mask.anchor);n.children.forEach(remap);};remap(copy);copy.name=(copy.name.slice(0,115)+' copy').trim();h.list.splice(h.index,0,copy);break;}case 'rename':case 'visibility':{if(!exact(cmd,['slot','op','id','value']))fail();const h=target();h.node[cmd.op==='rename'?'name':'visible']=cmd.value;break;}case 'channel':{if(!exact(cmd,['slot','op','id','channel','field','value'])||!layerChannels.includes(cmd.channel)||!['enabled','opacity','blend','value'].includes(cmd.field))fail();target().node.channels[cmd.channel][cmd.field]=cmd.value;break;}case 'move':{if(!exact(cmd,['slot','op','id','parent','index']))fail();const h=target();if(cmd.parent===h.node.id||findLayer(h.node.children,cmd.parent))fail();const dest=parent(cmd.parent);const idx=cmd.index;if(!Number.isInteger(idx)||idx<0||idx>dest.length)fail();h.list.splice(h.index,1);insert(dest,dest===h.list&&idx>h.index?idx-1:idx,h.node);break;}default:fail();}return validateStacks(next,stacks.length);}
