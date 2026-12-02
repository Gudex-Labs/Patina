// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

const packed=new WeakMap();
const base64=/^[A-Za-z0-9+/]+$/;

export function validSamples(stroke) {
  const {samples}=stroke;
  if(stroke.tool!=='brush'||stroke.values.filter(Boolean).length!==1||typeof samples!=='string') return false;
  let count=0;
  for(let i=1;i<stroke.runs.length;i+=3) count+=stroke.runs[i];
  return samples.length===count*4&&base64.test(samples);
}

export function strokeSamples(stroke) {
  if(!stroke.samples) return null;
  let data=packed.get(stroke);
  if(data) return data;
  const bytes=Uint8Array.from(atob(stroke.samples),character=>character.charCodeAt(0));
  const offsets=new Uint32Array(stroke.runs.length/3);
  let offset=0;
  for(let i=0;i<offsets.length;i++) {
    offsets[i]=offset;
    offset+=stroke.runs[i*3+1]*3;
  }
  data={bytes,offsets};
  packed.set(stroke,data);
  return data;
}

export function captureSamples(runs,res,sample) {
  const filtered=[],pieces=[];
  let chunk='',last=-1;
  for(let i=0;i<runs.length;i+=3) {
    const [start,length,alpha]=runs.slice(i,i+3);
    for(let pixel=start;pixel<start+length;pixel++) {
      const rgb=sample(pixel%res,Math.floor(pixel/res));
      if(!rgb) continue;
      if(last===pixel&&filtered.at(-1)===alpha) filtered[filtered.length-2]++;
      else filtered.push(pixel,1,alpha);
      last=pixel+1;
      chunk+=String.fromCharCode(rgb[0],rgb[1],rgb[2]);
      if(chunk.length>=16383) {pieces.push(btoa(chunk));chunk='';}
    }
  }
  if(chunk) pieces.push(btoa(chunk));
  return {runs:filtered,samples:pieces.join('')};
}
