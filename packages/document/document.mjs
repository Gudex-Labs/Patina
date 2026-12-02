// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {validateStacks,applyLayerCommand,findVisibleLayer,layerChannels,hasSpatialStrokes} from './layers.mjs';
import {validateMesh} from '../mesh/geometry.mjs';
import {randomUUID} from 'node:crypto';
import {brushValues} from '../paint-engine/brush.mjs';
import {maskValues} from './masks.mjs';
import {validateBakedMaps} from '../baking/document-maps.mjs';
export const RESOLUTIONS=Object.freeze([256,512,1024,2048,4096]);
export const MAX_BYTES=32*1024*1024;
export const MAX_PROJECT_BYTES=192*1024*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const own=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function metadata(o){
 if(!own(o,['name','resolution','normalConvention'])||typeof o.name!=='string'||!o.name.trim()||o.name.length>120||/[\x00-\x1f\x7f]/.test(o.name)||!RESOLUTIONS.includes(o.resolution)||!['opengl','directx'].includes(o.normalConvention))throw Error('INVALID_METADATA');
 return {name:o.name.trim(),resolution:o.resolution,normalConvention:o.normalConvention};
}
// Existing tangent normals are stored in the project's convention. Until an atomic
// conversion of all authored samples is supported, do not silently reinterpret them.
export function assertNormalConventionChange(doc,normalConvention){
 if(doc.metadata.normalConvention===normalConvention)return;
 const authored=list=>list.some(l=>l.fillMaps?.normal||l.strokes?.some(s=>s.values[3]!==null)||
   (l.type==='fill'&&l.channels.normal.value.some((v,i)=>v!==[.5,.5,1][i]))||authored(l.children));
 if(doc.layerStacks?.some(authored))throw Error('NORMAL_CONVENTION_LOCKED');
}
export function usesPackedMaps(stacks){return stacks?.some(list=>list.some(l=>l.mask?.bitmap?.encoding||Object.values(l.fillMaps??{}).some(m=>m.encoding)||usesPackedMaps([l.children])))??false;}
export function validate(o){
 if(o?.format==='gudex.patina'&&o.version!==1&&!([2,3,4,5,6,7,8,9,10].includes(o.version)&&o.mesh))throw Error('UNSUPPORTED_VERSION');
 if(!own(o,['format','version','id','metadata','mesh','textureSets',...(o.version>=3?['layerStacks']:[]),...((o.version===6||o.version>=7&&Object.hasOwn(o,'bakedMaps'))?['bakedMaps']:[])])||o.format!=='gudex.patina'||![1,2,3,4,5,6,7,8,9,10].includes(o.version)||typeof o.id!=='string'||!uuid.test(o.id)||!Array.isArray(o.textureSets))throw Error('INVALID_DOCUMENT');
 if(o.version===1){if(o.mesh!==null||o.textureSets.length)throw Error('INVALID_DOCUMENT');}
 else {validateMesh(o.mesh);if(o.mesh.udimTiles&&o.version<9)throw Error('INVALID_DOCUMENT');if(o.textureSets.length!==o.mesh.slots.length||new Set(o.textureSets.map(s=>s?.id)).size!==o.textureSets.length||o.textureSets.some((s,i)=>!own(s,['id','name','slot'])||typeof s.id!=='string'||!uuid.test(s.id)||s.name!==o.mesh.slots[i]||s.slot!==i))throw Error('INVALID_DOCUMENT');}
 if(o.version>=3){
   validateStacks(o.layerStacks,o.textureSets.length,metadata(o.metadata).resolution);
   if(o.version<10&&usesPackedMaps(o.layerStacks))throw Error('INVALID_DOCUMENT');
   const has=(list,field)=>list.some(layer=>Object.hasOwn(layer,field)||has(layer.children,field));
   const sampled=list=>list.some(layer=>layer.strokes?.some(stroke=>Object.hasOwn(stroke,'samples'))||sampled(layer.children));
   const hasGenerator=list=>list.some(layer=>layer.mask?.generator||layer.mask?.anchor||hasGenerator(layer.children));
   if(o.version<8&&o.layerStacks.some(hasGenerator))throw Error('INVALID_DOCUMENT');
   if(o.version<7&&o.layerStacks.some(list=>has(list,'fillMaps')))throw Error('INVALID_DOCUMENT');
   if((o.version===3&&o.layerStacks.some(list=>has(list,'strokes')))||(o.version<5&&o.layerStacks.some(list=>has(list,'mask')||sampled(list)))) throw Error('INVALID_DOCUMENT');
 }
 if(Object.hasOwn(o,'bakedMaps')) validateBakedMaps(o.bakedMaps,{slotCount:o.textureSets.length});
 return {format:'gudex.patina',version:o.version,id:o.id,metadata:metadata(o.metadata),mesh:o.mesh,textureSets:o.textureSets,
   ...(o.version>=3?{layerStacks:o.layerStacks}:{}),...(Object.hasOwn(o,'bakedMaps')?{bakedMaps:o.bakedMaps}:{})};
}
export function createDocument(input){return validate({format:'gudex.patina',version:1,id:randomUUID(),metadata:metadata(input),mesh:null,textureSets:[]});}
export function decode(s){try{return validate(JSON.parse(s));}catch(e){if(e instanceof SyntaxError)throw Error('INVALID_JSON');throw e;}}
const serialize=o=>JSON.stringify(o,null,2)+'\n';
export const encode=o=>serialize(validate(o));
export class History {
 #doc;#past=[];#pastSizes=[];#future=[];#futureSizes=[];#saved;#encoded;#revision=randomUUID();#meshKeys=new WeakMap();
 constructor(doc,saved=false){this.#doc=validate(structuredClone(doc));this.#encoded=serialize(this.#doc);this.#saved=saved?this.#encoded:null;}
 get doc(){return structuredClone(this.#doc)}
 get mesh(){return structuredClone(this.#doc.mesh)}
 get name(){return this.#doc.metadata.name}
 get recoveryDocument(){return this.#encoded}
 maskImportTarget(slot,id){
   const layer=findVisibleLayer(this.#doc.layerStacks?.[slot]??[],id);
   if(!layer||layer.mask) throw Error('INVALID_MASK');
   return {res:this.#doc.metadata.resolution};
 }
 brushTarget(slot,id,target,value){
   const layer=findVisibleLayer(this.#doc.layerStacks?.[slot]??[],id);
   if(!layer||(target==='mask'?!layer.mask:layer.type!=='paint')) throw Error('INVALID_STROKE');
   return {documentId:this.#doc.id,res:this.#doc.metadata.resolution,values:target==='mask'?maskValues(value):brushValues(layer,layerChannels)};
 }
 get meshKey(){const mesh=this.#doc.mesh;if(!mesh)return null;if(!this.#meshKeys.has(mesh))this.#meshKeys.set(mesh,randomUUID());return this.#meshKeys.get(mesh);}
 get version(){return this.#doc.version}
 get revision(){return this.#revision}
 get dirty(){return this.#encoded!==this.#saved}
 get canUndo(){return this.#past.length>0}get canRedo(){return this.#future.length>0}
 importMesh(mesh){if(this.#doc.mesh)throw Error('MESH_EXISTS');return this.#commit(validate({...this.#doc,version:mesh.udimTiles?9:2,mesh:structuredClone(mesh),textureSets:mesh.slots.map((name,slot)=>({id:randomUUID(),name,slot})),...(mesh.udimTiles?{layerStacks:mesh.slots.map(()=>[])}:{})}));}
 layer(command){
   if(!this.#doc.mesh)throw Error('NO_MESH');
   const layerStacks=applyLayerCommand(this.#doc.layerStacks??this.#doc.textureSets.map(()=>[]),command,randomUUID);
   const minimumVersion=command.op==='smart-insert'||(command.mask?.generator||command.mask?.anchor)?8:['material-textures','material-insert'].includes(command.op)?7:command.op.startsWith('mask-')||(command.op==='stroke'&&command.stroke?.samples)
     ?5:command.op==='stroke'?4:3;
   return this.#commit(validate({...this.#doc,version:Math.max(this.#doc.version,minimumVersion,usesPackedMaps(layerStacks)?10:1),layerStacks}));
 }
 bakeMaps(record,{documentId,revision}){
   if(!this.#doc.mesh||documentId!==this.#doc.id||revision!==this.#revision)throw Error('BAKE_STALE');
   const layerStacks=this.#doc.layerStacks??this.#doc.textureSets.map(()=>[]);
   return this.#commit(validate({...this.#doc,version:Math.max(6,this.#doc.version),layerStacks,bakedMaps:structuredClone(record)}));
 }
 commitAdvanced(next,revision){if(revision!==this.#revision||next.id!==this.#doc.id)throw Error('DOCUMENT_STALE');return this.#commit(validate(next));}
 edit(input){assertNormalConventionChange(this.#doc,input.normalConvention);if((this.#doc.version===4||this.#doc.layerStacks?.some(hasSpatialStrokes))&&input.resolution!==this.#doc.metadata.resolution)throw Error('BRUSH_RESOLUTION_LOCKED');return this.#commit(validate({...this.#doc,metadata:metadata(input)}));}
 #commit(next){const encoded=serialize(next);if(Buffer.byteLength(encoded)>(next.version>=10?MAX_PROJECT_BYTES:MAX_BYTES)-65536)throw Error('FILE_TOO_LARGE');if(encoded===this.#encoded)return false;this.#past.push(this.#doc);this.#pastSizes.push(Buffer.byteLength(this.#encoded));while(this.#past.length>100||(this.#past.length>1&&this.#pastSizes.reduce((a,b)=>a+b,0)>(next.version>=10?64:24)*1024*1024)){this.#past.shift();this.#pastSizes.shift();}this.#future=[];this.#futureSizes=[];this.#doc=next;this.#encoded=encoded;this.#revision=randomUUID();return true;}
 undo(){if(!this.canUndo)return false;this.#future.push(this.#doc);this.#futureSizes.push(Buffer.byteLength(this.#encoded));this.#doc=this.#past.pop();this.#pastSizes.pop();this.#encoded=serialize(this.#doc);this.#revision=randomUUID();return true;}
 redo(){if(!this.canRedo)return false;this.#past.push(this.#doc);this.#pastSizes.push(Buffer.byteLength(this.#encoded));this.#doc=this.#future.pop();this.#futureSizes.pop();this.#encoded=serialize(this.#doc);this.#revision=randomUUID();return true;}
 markSaved(){this.#saved=this.#encoded}
}
