// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {inflateSync} from 'node:zlib';
const invalid=()=>{throw Error('INVALID_FBX')};
const limit=()=>{throw Error('MESH_LIMIT')};
const magic=Buffer.from('Kaydara FBX Binary  \0\x1a\0','binary');
export const isBinaryFBX=b=>b.subarray(0,magic.length).equals(magic);
// Bounded FBX node reader, no external resources, execution or SDK required.
export function readFBXTree(bytes){
 const b=Buffer.from(bytes);let nodes=0,values=0,expanded=0;
 const count=n=>{values+=n;if(values>8_000_000)limit()};
 const nodeCount=depth=>{if(++nodes>100000||depth>64)limit()};
 if(isBinaryFBX(b)){
  if(b.length<27)invalid();const version=b.readUInt32LE(23);if(version<7100||version>7700)throw Error('UNSUPPORTED_FBX');const wide=version>=7500,head=wide?25:13;let p=27;
  const need=(n,end=b.length)=>{if(!Number.isSafeInteger(n)||n<0||p+n>end)invalid()};
  const u32=()=>{need(4);const x=b.readUInt32LE(p);p+=4;return x};
  const u=()=>{if(!wide)return u32();need(8);const n=b.readBigUInt64LE(p);p+=8;if(n>BigInt(Number.MAX_SAFE_INTEGER))invalid();return Number(n)};
  function prop(end){need(1,end);const t=String.fromCharCode(b[p++]);const scalars={Y:[2,'readInt16LE'],C:[1,'readUInt8'],I:[4,'readInt32LE'],F:[4,'readFloatLE'],D:[8,'readDoubleLE'],L:[8,'readBigInt64LE']};if(scalars[t]){const [n,fn]=scalars[t];need(n,end);const v=b[fn](p);p+=n;return typeof v==='bigint'?v.toString():v;}
   if(t==='S'||t==='R'){need(4,end);const n=u32();need(n,end);const v=t==='S'?b.toString('utf8',p,p+n):null;p+=n;return v;}
   const types={f:[4,'readFloatLE'],d:[8,'readDoubleLE'],i:[4,'readInt32LE'],l:[8,'readBigInt64LE'],b:[1,'readUInt8'],c:[1,'readUInt8']};if(!types[t])invalid();need(12,end);const n=u32(),encoding=u32(),size=u32(),[stride,fn]=types[t],len=n*stride;count(n);expanded+=len;if(expanded>96*1024*1024)limit();need(size,end);const src=b.subarray(p,p+size);p+=size;let raw;if(encoding===0)raw=src;else if(encoding===1){try{raw=inflateSync(src,{maxOutputLength:Math.max(1,len)})}catch{invalid()}}else invalid();if(raw.length!==len)invalid();return Array.from({length:n},(_,i)=>{const v=raw[fn](i*stride);return typeof v==='bigint'?v.toString():v});
  }
  function node(parent,depth){need(head,parent);const end=u(),n=u(),len=u(),nameLen=b[p++];if(!end){if(n||len||nameLen)invalid();return null;}nodeCount(depth);if(end>parent||end<=p||n>100000||!nameLen)invalid();need(nameLen,end);const name=b.toString('utf8',p,p+nameLen);p+=nameLen;const pe=p+len;if(pe>end)invalid();count(n);const props=[];for(let i=0;i<n;i++)props.push(prop(pe));if(p!==pe)invalid();const children=[];while(p<end){const c=node(end,depth+1);if(!c){if(p!==end)invalid();break;}children.push(c);}if(p!==end)invalid();return {name,props,children};}
  const result=[];let terminated=false;while(p<b.length){const n=node(b.length,0);if(!n){terminated=true;break;}result.push(n);}if(!terminated)invalid();return result;
 }
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{invalid()}
 let p=0,look;const re=/\s+|;[^\n]*|"(?:[^"\\]|\\.)*"|[{},:*]|[^\s{},:*;"]+/y;
 function lex(){while(p<text.length){re.lastIndex=p;const m=re.exec(text);if(!m)invalid();p=re.lastIndex;const t=m[0];if(/^\s|^;/.test(t))continue;return t;}return null;}
 const peek=()=>look??(look=lex());const take=()=>{const t=peek();look=undefined;return t};
 const atom=t=>{if(t===null)invalid();if(t.startsWith('"'))return t.slice(1,-1);if(/^[+-]?\d+$/.test(t)){const v=Number(t);return Number.isSafeInteger(v)?v:t;}if(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)){const v=Number(t);if(!Number.isFinite(v))invalid();return v;}return t;};
 function tree(depth,inside){const result=[];while(peek()!==null&&peek()!=='}'){nodeCount(depth);const name=take();if(!/^[\w.-]+$/.test(name)||take()!==':')invalid();const props=[];let children=[];let arrayCount=null;
  if(peek()==='*'){take();arrayCount=Number(take());if(!Number.isSafeInteger(arrayCount)||arrayCount<0||arrayCount>8_000_000)limit();if(take()!=='{'||take()!=='a'||take()!==':')invalid();count(arrayCount);const a=[];for(let i=0;i<arrayCount;i++){if(i&&take()!==',')invalid();a.push(atom(take()));}if(take()!=='}')invalid();props.push(a);}
  else {while(peek()!==null&&peek()!=='}'&&peek()!=='{'){const token=take();if(peek()===':')invalid();if(token===',')continue;count(1);props.push(atom(token));if(peek()!==',')break;}
    if(peek()==='{'){take();children=tree(depth+1,true);if(take()!=='}')invalid();}}
  result.push({name,props,children});
 }if(inside&&peek()===null)invalid();return result;}
 // Standard FBX nodes have comma-separated properties; no implicit separators.
 const result=tree(0,false);if(peek()!==null)invalid();return result;
}
