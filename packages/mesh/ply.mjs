// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {builder,fail,finite,MAX_TRIANGLES} from './geometry.mjs';
import {triangulate} from './obj.mjs';
// ASCII and binary PLY 1.0. Vertex UV or per-face texcoord lists; no guessed UVs.
export function parsePLY(bytes,name,options={}){
 const buf=Buffer.from(bytes),match=/\r?\nend_header\r?\n/.exec(buf.subarray(0,65536).toString('latin1'));if(!match)fail('INVALID_MESH');const end=match.index+match[0].length;
 const lines=buf.subarray(0,end).toString('ascii').trimEnd().split(/\r?\n/),format=lines[1]?.split(' ')[1];if(lines[0]!=='ply'||!['ascii','binary_little_endian','binary_big_endian'].includes(format)||lines[1]!==`format ${format} 1.0`)fail('UNSUPPORTED_MESH');
 const types={char:['Int8',1],int8:['Int8',1],uchar:['UInt8',1],uint8:['UInt8',1],short:['Int16',2],int16:['Int16',2],ushort:['UInt16',2],uint16:['UInt16',2],int:['Int32',4],int32:['Int32',4],uint:['UInt32',4],uint32:['UInt32',4],float:['Float',4],float32:['Float',4],double:['Double',8],float64:['Double',8]};
 const elements=[];let current,i=2;
 for(;i<lines.length&&i<512;i++){
  const [k,...a]=lines[i].trim().split(/\s+/);if(k==='end_header')break;if(k==='comment'||k==='obj_info')continue;
  if(k==='element'){const n=Number(a[1]);if(a.length!==2||!['vertex','face'].includes(a[0])||elements.some(e=>e.name===a[0])||!Number.isInteger(n)||n<0||n>(options.maxTriangles??MAX_TRIANGLES)*3)fail('MESH_LIMIT');current={name:a[0],n,props:[]};elements.push(current);}
  else if(k==='property'&&current){const list=a[0]==='list';if(a.length!==(list?4:2)||current.props.length>=32)fail('INVALID_MESH');const key=a.at(-1),type=a[list?2:0],countType=list?a[1]:null;if(!types[type]||list&&(!types[countType]||/Float|Double/.test(types[countType][0]))||current.props.some(p=>p.key===key)||['__proto__','constructor','prototype'].includes(key))fail('INVALID_MESH');current.props.push({key,list,type,countType});}
  else fail('INVALID_MESH');
 }
 if(lines[i]!=='end_header'||elements.length!==2||elements[0].name!=='vertex'||elements[1].name!=='face')fail('INVALID_MESH');
 let rows=[],row=0,pos=end;if(format==='ascii'){try{rows=new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(end)).trimEnd().split(/\r?\n/)}catch{fail('INVALID_MESH')}}
 const read=e=>{const a=format==='ascii'?rows[row++]?.trim().split(/\s+/):null;if(format==='ascii'&&!a)fail('INVALID_MESH');let at=0;const scalar=type=>{let v;const [fn,size]=types[type];if(a){if(at>=a.length||a[at]==='')fail('INVALID_MESH');v=Number(a[at++]);}else{if(pos+size>buf.length)fail('INVALID_MESH');v=buf['read'+fn+(size===1?'':format==='binary_little_endian'?'LE':'BE')](pos);pos+=size;}if(!finite(v)||!['Float','Double'].includes(fn)&&!Number.isInteger(v))fail('INVALID_MESH');return v;};const obj=Object.create(null);for(const p of e.props){if(p.list){const n=scalar(p.countType);if(!Number.isInteger(n)||n<0||n>512)fail('INVALID_MESH');obj[p.key]=Array.from({length:n},()=>scalar(p.type));}else obj[p.key]=scalar(p.type);}if(a&&at!==a.length)fail('INVALID_MESH');return obj;};
 const verts=Array.from({length:elements[0].n},()=>read(elements[0]));const b=builder(name,'ply',options);
 const uv=v=>{const pairs=[[v.u,v.v],[v.s,v.t],[v.texture_u,v.texture_v]];return pairs.find(p=>p.every(finite))??null;};
 for(let f=0;f<elements[1].n;f++){const face=read(elements[1]),ids=face.vertex_indices??face.vertex_index;if(!Array.isArray(ids)||ids.length<3||ids.length>256||ids.some(n=>!Number.isInteger(n)||!verts[n]))fail('INVALID_FACE');const vs=ids.map(n=>verts[n]),pos=vs.map(v=>[v.x,v.y,v.z]);if(!pos.flat().every(finite))fail('INVALID_MESH');const tex=face.texcoord??face.texcoords;if(tex!==undefined&&(!Array.isArray(tex)||tex.length!==ids.length*2))fail('INVALID_MESH');const uvs=tex?ids.map((_,j)=>tex.slice(j*2,j*2+2)):vs.map(uv);if(uvs.some(v=>!v)&&!options.allowMissingUV)fail('MISSING_UV');const ns=vs.map(v=>[v.nx,v.ny,v.nz]);const material=face.material_index??0;if(!Number.isInteger(material)||material<0)fail('INVALID_MESH');for(const tri of triangulate(pos))b.triangle(tri.map(j=>pos[j]),tri.map(j=>uvs[j]),ns.flat().every(finite)?tri.map(j=>ns[j]):null,String(material),material?`Material ${material}`:'Default');}
 if(format==='ascii'?rows.slice(row).some(l=>l.trim()):pos!==buf.length)fail('INVALID_MESH');return b.finish();
}
