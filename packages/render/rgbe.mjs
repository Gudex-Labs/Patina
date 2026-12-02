// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Radiance RGBE, standard -Y +X scanline orientation. No old repeat-marker encoding.
export const HDR_MIME='image/vnd.radiance';
export function decodeRGBE(bytes){
 const invalid=()=>{throw Error('ASSET_HDR_INVALID');};
 if(!(bytes instanceof Uint8Array)||bytes.length<32||bytes.length>16*1024*1024)invalid();
 let pos=0;const line=()=>{const end=bytes.indexOf(10,pos);if(end<0||end-pos>4096||end>65536)invalid();const s=new TextDecoder().decode(bytes.subarray(pos,end)).trim();pos=end+1;return s;};
 if(!['#?RADIANCE','#?RGBE'].includes(line()))invalid();let format=false;
 for(let i=0;;i++){if(i>128)invalid();const s=line();if(!s)break;if(s==='FORMAT=32-bit_rle_rgbe')format=true;}
 const match=/^-Y (\d+) \+X (\d+)$/.exec(line());if(!format||!match)invalid();
 const height=Number(match[1]),width=Number(match[2]);if(width<1||height<1||width>4096||height>4096||width*height>8*1024*1024)throw Error('ASSET_IMAGE_LIMIT');
 const pixels=new Float32Array(width*height*3),scan=new Uint8Array(width*4);
 const read=()=>{if(pos>=bytes.length)invalid();return bytes[pos++];};
 for(let y=0;y<height;y++){
   const modern=width>=8&&width<=32767&&bytes[pos]===2&&bytes[pos+1]===2&&!(bytes[pos+2]&128);
   if(modern){read();read();if((read()*256+read())!==width)invalid();for(let c=0;c<4;c++){let x=0;while(x<width){const n=read();if(n===0)invalid();if(n>128){const count=n-128,v=read();if(x+count>width)invalid();for(let j=0;j<count;j++)scan[(x++)*4+c]=v;}else{if(x+n>width)invalid();for(let j=0;j<n;j++)scan[(x++)*4+c]=read();}}}}
   else {for(let x=0;x<width;x++){const i=x*4;for(let c=0;c<4;c++)scan[i+c]=read();if(scan[i]===1&&scan[i+1]===1&&scan[i+2]===1)invalid();}}
   for(let x=0;x<width;x++){const i=x*4,j=(y*width+x)*3,e=scan[i+3],factor=e?2**(e-136):0;for(let c=0;c<3;c++)pixels[j+c]=Math.min(65504,scan[i+c]*factor);}
 }
 if(pos!==bytes.length)invalid();return {width,height,pixels};
}
export function hdrSampler({width,height,pixels}){
 return d=>{const u=((Math.atan2(d[2],d[0])/(2*Math.PI)+.5)%1+1)%1,v=Math.acos(Math.max(-1,Math.min(1,d[1])))/Math.PI;
 const x=u*width-.5,y=v*height-.5,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const get=(a,b,c)=>pixels[(Math.max(0,Math.min(height-1,b))*width+((a%width)+width)%width)*3+c];
 return [0,1,2].map(c=>(get(ix,iy,c)*(1-fx)+get(ix+1,iy,c)*fx)*(1-fy)+(get(ix,iy+1,c)*(1-fx)+get(ix+1,iy+1,c)*fx)*fy);};
}
