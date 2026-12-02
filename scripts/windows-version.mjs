// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// PE VERSIONINFO resource: UTF-16LE, DWORD aligned, lengths measured in bytes except string values.
const pad=b=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4)]);
function block(key,value=Buffer.alloc(0),children=[],type=0){
 const k=Buffer.from(key+'\0','utf16le'),head=Buffer.alloc(6);head.writeUInt16LE(type?value.length/2:value.length,2);head.writeUInt16LE(type,4);
 const body=Buffer.concat([pad(Buffer.concat([head,k])),pad(value),...children.map(pad)]);if(body.length>65535)throw Error('VERSION_RESOURCE_LIMIT');body.writeUInt16LE(body.length,0);return body;
}
export function versionResource(version){
 if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('RELEASE_VERSION');const a=version.split('.').map(Number);if(a.some(n=>n>65535))throw Error('RELEASE_VERSION');const [major,minor,patch]=a;
 const fixed=Buffer.alloc(52);[0xfeef04bd,0x00010000,(major*65536+minor)>>>0,(patch*65536)>>>0,(major*65536+minor)>>>0,(patch*65536)>>>0,0x3f,0,0x40004,1,0,0,0].forEach((n,i)=>fixed.writeUInt32LE(n,i*4));
 const values={CompanyName:'Gudex',FileDescription:'Patina - 3D Texture Painting',FileVersion:version,InternalName:'Patina',OriginalFilename:'Patina.exe',ProductName:'Patina',ProductVersion:version};
 const strings=block('StringFileInfo',Buffer.alloc(0),[block('040904B0',Buffer.alloc(0),Object.entries(values).map(([k,v])=>block(k,Buffer.from(v+'\0','utf16le'),[],1)),1)],1);
 const translation=Buffer.alloc(4);translation.writeUInt16LE(0x409);translation.writeUInt16LE(1200,2);
 return block('VS_VERSION_INFO',fixed,[strings,block('VarFileInfo',Buffer.alloc(0),[block('Translation',translation)],1)]);
}
