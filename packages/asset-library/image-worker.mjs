// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {decodeRGBE,HDR_MIME,hdrSampler} from '../render/rgbe.mjs';
import {environmentData} from '../render/environment.mjs';
import {parentPort,workerData} from 'node:worker_threads';
import {crc32,inflateSync} from 'node:zlib';
import {PNG} from 'pngjs';
import jpeg from 'jpeg-js';
import {inspectImage} from './image-header.mjs';
import {decodeMaterial,decodeMaterialImage} from '../materials/schema.mjs';
import {renderMaterialThumbnail} from '../materials/thumbnail.mjs';
import {decodePreset} from './presets.mjs';
import {strokeMask} from '../paint-engine/brush.mjs';

const invalid=()=>{throw Error('ASSET_DECODE_FAILED');};
const pngChannels=new Map([[0,1],[2,3],[3,1],[4,2],[6,4]]);
const pngDepths=new Map([[0,[1,2,4,8,16]],[2,[8,16]],[3,[1,2,4,8]],[4,[8,16]],[6,[8,16]]]);
const adam7=[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];

function boundPngInflation(bytes,width,height) {
  const bitDepth=bytes[24],depth=pngChannels.get(bytes[25]);
  if(!pngDepths.get(bytes[25])?.includes(bitDepth)||bytes[26]!==0||bytes[27]!==0||bytes[28]>1) invalid();
  let rows=0;
  for(const [left,top,stepX,stepY] of bytes[28]?adam7:[[0,0,1,1]]) {
    const w=Math.ceil((width-left)/stepX),h=Math.ceil((height-top)/stepY);
    if(w>0&&h>0) rows+=h*(1+Math.ceil(w*depth*bitDepth/8));
  }
  const data=[];
  let offset=8,chunks=0,idatEnded=false;
  while(offset+12<=bytes.length) {
    const length=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8);
    const end=offset+length+12;
    if(end>bytes.length||++chunks>16384||['acTL','fcTL','fdAT'].includes(type)||type==='IHDR'&&chunks!==1) invalid();
    if(crc32(bytes.subarray(offset+4,end-4))!==bytes.readUInt32BE(end-4)) invalid();
    if(type==='IDAT') {
      if(idatEnded) invalid();
      data.push(bytes.subarray(offset+8,end-4));
    } else if(data.length) idatEnded=true;
    offset=end;
    if(type==='IEND') break;
  }
  if(offset!==bytes.length||!data.length) invalid();
  // pngjs uses an unbounded Inflate for interlaced files. Verify the exact
  // scanline size of every decode before invoking its PNG reconstruction.
  if(inflateSync(Buffer.concat(data),{maxOutputLength:rows}).length!==rows) invalid();
}

function decode(source,{mime,width,height}) {
  const bytes=Buffer.from(source.buffer,source.byteOffset,source.byteLength);
  let image;
  if(mime==='image/png') {
    boundPngInflation(bytes,width,height);
    image=PNG.sync.read(bytes,{checkCRC:true});
  } else {
    image=jpeg.decode(bytes,{useTArray:true,formatAsRGBA:true,tolerantDecoding:false,
      maxResolutionInMP:(width*height+1)/1000000,maxMemoryUsageInMB:384});
  }
  if(image.width!==width||image.height!==height||image.data.length!==width*height*4) invalid();
  return {width,height,pixels:image.data};
}

function resize({width,height,pixels},limit) {
  const ratio=Math.min(1,limit/Math.max(width,height));
  const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
  const rgb=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let r=0,g=0,b=0,alpha=0;
    for(const v of [.25,.75]) for(const u of [.25,.75]) {
      const i=(Math.floor((y+v)*height/h)*width+Math.floor((x+u)*width/w))*4;
      r+=pixels[i]*pixels[i+3];g+=pixels[i+1]*pixels[i+3];b+=pixels[i+2]*pixels[i+3];alpha+=pixels[i+3];
    }
    const i=(y*w+x)*4;
    if(alpha) {
      rgb[i]=Math.round(r/alpha);rgb[i+1]=Math.round(g/alpha);rgb[i+2]=Math.round(b/alpha);
    }
    rgb[i+3]=Math.round(alpha/4);
  }
  return {width:w,height:h,pixels:rgb};
}

const pngBytes=({width,height,pixels})=>Uint8Array.from(PNG.sync.write({width,height,data:pixels}));

function decodeEmbeddedImage(image) {
  const bytes=decodeMaterialImage(image);
  const header=inspectImage(bytes);
  if(header.mime!==image.mime) invalid();
  return decode(bytes,header);
}

function materialPreview(source,size) {
  const {name,tags,provenance,channels,images}=decodeMaterial(source);
  const maps=new Map();
  for(const [id,image] of Object.entries(images)) maps.set(id,resize(decodeEmbeddedImage(image),256));
  const thumbnail=pngBytes(renderMaterialThumbnail({channels},maps,size));
  parentPort.postMessage({ok:true,data:{thumbnail,name,tags,provenance}},[thumbnail.buffer]);
}

function grayscalePreview(image,component,size) {
  const thumbnail=resize(image,size);
  const {pixels}=thumbnail;
  for(let index=0;index<pixels.length;index+=4) {
    let value=pixels[index];
    if(component==='alpha') value=pixels[index+3];
    if(component==='luminance') value=Math.round(pixels[index]*.2126+pixels[index+1]*.7152+pixels[index+2]*.0722);
    pixels[index]=pixels[index+1]=pixels[index+2]=value;
    pixels[index+3]=255;
  }
  return thumbnail;
}

function brushPreview(settings,size) {
  const res=256;
  const pixels=new Uint8Array(res*res*4);
  const points=Array.from({length:51},(_,i)=>({x:28+i*4,y:148+45*Math.sin(i/50*Math.PI*2),pressure:.3+.7*Math.sin(i/50*Math.PI)}));
  const runs=strokeMask({slot:0,view:'uv',res,width:res,height:res,uvRect:{x:0,y:0,s:res},points,settings});
  for(let i=0;i<runs.length;i+=3) for(let j=runs[i];j<runs[i]+runs[i+1];j++) {
    const index=((res-1-Math.floor(j/res))*res+j%res)*4;
    pixels[index]=pixels[index+1]=pixels[index+2]=240;
    pixels[index+3]=runs[i+2];
  }
  return resize({width:res,height:res,pixels},size);
}

function presetPreview(source,type,size) {
  const preset=decodePreset(source,type);
  const {name,tags,provenance}=preset;
  let image;
  if(type==='mask') image=grayscalePreview(decodeEmbeddedImage(preset.image),preset.component,size);
  else if(preset.alpha) image=grayscalePreview(decodeEmbeddedImage(preset.alpha),'luminance',size);
  else image=brushPreview(preset.settings,size);
  const thumbnail=pngBytes(image);
  parentPort.postMessage({ok:true,data:{thumbnail,name,tags,provenance}},[thumbnail.buffer]);
}

try {
  const {source,header,thumbnailSize,materialSource,presetSource,presetType}=workerData;
  if(workerData.hdrSource){
    const image=decodeRGBE(workerData.hdrSource);
    if(workerData.hdrLighting){const lighting=environmentData(hdrSampler(image));parentPort.postMessage({ok:true,data:lighting});}
    else {const size=96,pixels=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const src=(Math.floor((y+.5)*image.height/size)*image.width+Math.floor((x+.5)*image.width/size))*3,i=(y*size+x)*4;for(let c=0;c<3;c++){const v=image.pixels[src+c];pixels[i+c]=Math.round(255*(v/(1+v))**(1/2.2));}pixels[i+3]=255;}
      const thumbnail=pngBytes({width:size,height:size,pixels});parentPort.postMessage({ok:true,data:{mime:HDR_MIME,width:image.width,height:image.height,thumbnail}},[thumbnail.buffer]);}
  }
  else if(materialSource) materialPreview(materialSource,thumbnailSize);
  else if(presetSource) presetPreview(presetSource,presetType,thumbnailSize);
  else {
    const image=decode(source,header);
    if(thumbnailSize) {
      const thumbnail=pngBytes(resize(image,thumbnailSize));
      parentPort.postMessage({ok:true,data:{...header,thumbnail}},[thumbnail.buffer]);
    } else {
      const pixels=Uint8Array.from(image.pixels);
      parentPort.postMessage({ok:true,data:{...header,pixels}},[pixels.buffer]);
    }
  }
} catch(error) {
  parentPort.postMessage({ok:false,error:error.message});
}
