// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {validateGenerator} from '../materials/smart-core.mjs';
import {MAX_PAINT_RES,MAX_STROKES,validateStroke} from '../paint-engine/brush.mjs';

const keys=['name','enabled','inverted','base','strokes'];
const invalid=()=>{throw Error('INVALID_MASK');};

export function maskValues(value) {
  if(!Number.isFinite(value)||value<0||value>1) invalid();
  return [[value,value,value],null,null,null,null,null,null,null];
}

export function makeMask(base,name='Mask') {
  return validateMask({name,enabled:true,inverted:false,base,strokes:[]});
}

export function validateMaskStroke(stroke,res=MAX_PAINT_RES) {
  validateStroke(stroke,res);
  if(Object.hasOwn(stroke,'samples')) invalid();
  const [grey,...other]=stroke.values;
  if(!grey||!Number.isFinite(grey[0])||grey[1]!==grey[0]||grey[2]!==grey[0]||other.some(v=>v!==null)) invalid();
  return stroke;
}

export function validateMask(mask,res=null) {
  if(!mask||Object.getPrototypeOf(mask)!==Object.prototype||Object.keys(mask).length!==keys.length+(Object.hasOwn(mask,'bitmap')?1:0)+(Object.hasOwn(mask,'generator')?1:0)+(Object.hasOwn(mask,'anchor')?1:0)||
     !keys.every(k=>Object.hasOwn(mask,k))) invalid();
  const {name,enabled,inverted,base,strokes}=mask;
  if(typeof name!=='string'||name.trim()!==name||name.length<1||name.length>120||/[\x00-\x1f\x7f]/.test(name)||
     typeof enabled!=='boolean'||typeof inverted!=='boolean'||(base!==0&&base!==1)||
     !Array.isArray(strokes)||strokes.length>MAX_STROKES) invalid();
  if(Object.hasOwn(mask,'bitmap')) {
    const bitmap=mask.bitmap;
    if(!bitmap||Object.getPrototypeOf(bitmap)!==Object.prototype||![256,512,1024,2048,MAX_PAINT_RES].includes(bitmap.resolution)||(res!==null&&bitmap.resolution!==res))invalid();
    if(bitmap.encoding==='deflate-tiles-v1'){
      if(Object.keys(bitmap).length!==3||!Array.isArray(bitmap.tiles)||bitmap.tiles.length!==(bitmap.resolution/64)**2)invalid();
      for(const t of bitmap.tiles)if(typeof t!=='string'||!t.length||t.length>Math.ceil((4096+64)/3)*4||t.length%4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(t))invalid();
    }else{
      if(Object.keys(bitmap).length!==2||typeof bitmap.data!=='string')invalid();
      const pixels=bitmap.resolution**2;
      if(bitmap.data.length!==Math.ceil(pixels/3)*4||! /^[A-Za-z0-9+/]+={1,2}$/.test(bitmap.data)||!bitmap.data.endsWith(pixels%3===1?'==':'='))invalid();
    }
  }
  if(Object.hasOwn(mask,'anchor')&&(typeof mask.anchor!=='string'||!(/^[a-f0-9-]{36}$/i).test(mask.anchor)))invalid();
  if(Object.hasOwn(mask,'generator')){if(!mask.bitmap)invalid();validateGenerator(mask.generator);}
  if(res!==null) for(const stroke of strokes) validateMaskStroke(stroke,res);
  return mask;
}
