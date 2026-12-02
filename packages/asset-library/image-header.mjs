// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

export const IMAGE_MAX_DIMENSION=4096;
export const IMAGE_MAX_PIXELS=IMAGE_MAX_DIMENSION**2;
export const IMAGE_MAX_BYTES=16*1024*1024;
const pngSignature=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
const supportedJpegFrames=new Set([0xc0,0xc1,0xc2]);
const invalid=()=>{throw Error('ASSET_DECODE_FAILED');};

export function inspectImage(bytes,limits={}) {
  const {maxDimension=IMAGE_MAX_DIMENSION,maxPixels=IMAGE_MAX_PIXELS}=limits;
  if(!Number.isInteger(maxDimension)||maxDimension<1||maxDimension>IMAGE_MAX_DIMENSION||
    !Number.isInteger(maxPixels)||maxPixels<1||maxPixels>IMAGE_MAX_PIXELS) throw Error('ASSET_IMAGE_LIMIT');
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<4) invalid();
  if(bytes.byteLength>IMAGE_MAX_BYTES) throw Error('ASSET_IMAGE_LIMIT');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const dimensions=(mime,width,height)=>{
    if(width<1||height<1) invalid();
    if(width>maxDimension||height>maxDimension||width*height>maxPixels) throw Error('ASSET_IMAGE_LIMIT');
    return {mime,width,height};
  };
  if(pngSignature.every((byte,i)=>bytes[i]===byte)) {
    if(bytes.length<45||view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||
      view.getUint32(bytes.length-12)!==0||view.getUint32(bytes.length-8)!==0x49454e44) invalid();
    return dimensions('image/png',view.getUint32(16),view.getUint32(20));
  }
  if(view.getUint16(0)!==0xffd8||view.getUint16(bytes.length-2)!==0xffd9) invalid();
  let frame;
  for(let position=2;position<bytes.length-2;) {
    if(bytes[position++]!==0xff) invalid();
    while(bytes[position]===0xff) position++;
    const marker=bytes[position++];
    if(position+2>bytes.length||marker===0xd9||marker===0x00) invalid();
    const size=view.getUint16(position);
    if(size<2||size+position>bytes.length) invalid();
    if(supportedJpegFrames.has(marker)) {
      if(frame||size<11||bytes[position+2]!==8) invalid();
      frame=dimensions('image/jpeg',view.getUint16(position+5),view.getUint16(position+3));
    }
    if(marker===0xda) return frame??invalid();
    position+=size;
  }
  invalid();
}
