// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Shared by the sandboxed UI and the trusted export service. No filesystem access.
const out=(name,components,srgb=false)=>({name,components,srgb});
const base=out('BaseColor',['baseColor.r','baseColor.g','baseColor.b'],true),normal=out('Normal',['normal.r','normal.g','normal.b']),rough=out('Roughness',['roughness.r']),metal=out('Metallic',['metallic.r']),ao=out('AO',['ao.r']),height=out('Height',['height.r']),emissive=out('Emissive',['emissive.r','emissive.g','emissive.b'],true),opacity=out('Opacity',['opacity.r']);
const orm=out('ORM',['ao.r','roughness.r','metallic.r']);
export const presets=Object.freeze({
 separate:{normal:'opengl',outputs:[base,rough,metal,normal,height,ao,emissive,opacity]},
 blender:{normal:'opengl',outputs:[base,rough,metal,normal,height,ao,emissive,opacity]},
 godot:{normal:'opengl',outputs:[base,rough,metal,normal,height,ao,emissive,opacity]},
 gltf:{normal:'opengl',outputs:[out('BaseColor',['baseColor.r','baseColor.g','baseColor.b','opacity.r'],true),normal,orm,emissive]},
 unreal:{normal:'directx',outputs:[base,normal,orm,emissive,height,opacity]},
 unity:{normal:'opengl',outputs:[out('Albedo',['baseColor.r','baseColor.g','baseColor.b','opacity.r'],true),normal,out('MetallicSmoothness',['metallic.r','0','0','!roughness.r']),ao,emissive,height]},
 hdrp:{normal:'opengl',outputs:[out('BaseColor',['baseColor.r','baseColor.g','baseColor.b','opacity.r'],true),normal,out('MaskMap',['metallic.r','ao.r','1','!roughness.r']),emissive,height]}
});
export const bakedKinds=['worldNormal','position','id','ao','curvature','tangentNormal','thickness','projectionErrors'];
export const resolutions=[0,256,512,1024,2048,4096];
const fail=code=>{throw Error(code)};
export function safeName(value){let v=String(value).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/^[ .]+|[ .]+$/g,'').slice(0,80).replace(/[ .]+$/g,'');if(!v||/^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(v))v='_'+v;return v;}
export function exportPlan(doc,request){
 if(!doc?.mesh||!doc.textureSets?.length)fail('EXPORT_NO_MESH');
 if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(k=>!['preset','slots','outputs','baked','resolution','normal','template','folder','padding'].includes(k)))fail('EXPORT_INVALID');
 const {preset,slots,outputs,baked=[],resolution=0,normal='preset',template=doc.mesh.udimTiles?'{project}_{set}_{channel}.{udim}':'{project}_{set}_{channel}',folder=doc.metadata.name+'_Textures',padding=0}=request;
 if(!Object.hasOwn(presets,preset)||!Array.isArray(slots)||!slots.length||new Set(slots).size!==slots.length||slots.some(s=>!Number.isInteger(s)||!doc.textureSets[s])||!Array.isArray(outputs)||new Set(outputs).size!==outputs.length||outputs.some(n=>!presets[preset].outputs.some(o=>o.name===n))||!Array.isArray(baked)||new Set(baked).size!==baked.length||baked.some(k=>!bakedKinds.includes(k))||!resolutions.includes(resolution)||!['preset','opengl','directx'].includes(normal)||typeof template!=='string'||!template.length||template.length>120||typeof folder!=='string'||!folder.trim()||folder.length>80||!Number.isInteger(padding)||padding<0||padding>32)fail('EXPORT_INVALID');
 if(/[^{}]*\{(?!project\}|set\}|channel\}|slot\}|mesh\}|udim\})|[{}]/.test(template.replace(/\{(?:project|set|channel|slot|mesh|udim)\}/g,'')))fail('EXPORT_TEMPLATE');
 if(doc.mesh.udimTiles&&!template.includes('{udim}')&&!template.includes('{slot}'))fail('EXPORT_TEMPLATE');
 const size=resolution||doc.metadata.resolution;if(!resolutions.includes(size)||!size)fail('EXPORT_INVALID');
 const convention=normal==='preset'?presets[preset].normal:normal,files=[],names=new Set();let bytes=0;
 function add(slot,kind,output,dimension){const set=doc.textureSets[slot];const values={project:doc.metadata.name,set:doc.mesh.udimTiles?.[slot]?.material??set.name,udim:String(doc.mesh.udimTiles?.[slot]?.tile??1001),channel:output.name,slot:String(slot+1),mesh:doc.metadata.name};const name=safeName(template.replace(/\{(project|set|channel|slot|mesh|udim)\}/g,(_,k)=>values[k]))+'.png';const key=name.toLowerCase();if(names.has(key))fail('EXPORT_COLLISION');names.add(key);const components=output.components?.length??4;bytes+=dimension*dimension*components;files.push({slot,kind,...output,name,dimension});}
 for(const slot of slots){for(const o of presets[preset].outputs)if(outputs.includes(o.name))add(slot,'material',o,size);const set=doc.bakedMaps?.sets?.find(s=>s.slot===slot);for(const k of baked){if(set&&(Array.isArray(set.maps)?set.maps.includes(k):Object.hasOwn(set.maps,k)))add(slot,'baked',{name:'Bake_'+k,map:k,srgb:false},doc.bakedMaps.resolution);}}
 if(!files.length)fail('EXPORT_EMPTY');if(files.length>512||bytes>512*1024*1024)fail('EXPORT_BUDGET');return {folder:safeName(folder),files,bytes,normal:convention,padding};
}
