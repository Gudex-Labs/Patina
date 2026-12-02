// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {readBounded} from '../io/project-files.mjs';
import {decodeSmart} from '../materials/smart-catalog.mjs';
import {MAX_MATERIAL_BYTES} from '../materials/schema.mjs';
export const realPackDir=fileURLToPath(new URL('../../assets/starter/real-materials/',import.meta.url));
export async function installRealPack(library,{signal,dir=realPackDir}={}) {
 let files;try{files=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&/^[A-Za-z0-9_-]+\.patsmart$/.test(f.name)).map(f=>f.name).sort();}catch(e){if(e.code==='ENOENT')throw Error('PBR_PACK_MISSING');throw e;}
 if(!files.length)throw Error('PBR_PACK_MISSING');if(files.length>500)throw Error('ASSET_LIBRARY_LIMIT');
 let installed=0,duplicates=0;
 for(const name of files){if(signal?.aborted)throw Error('ASSET_CANCELLED');const bytes=await readBounded(join(dir,name),MAX_MATERIAL_BYTES);const v=decodeSmart(bytes);if(v.version!==2)throw Error('INVALID_SMART_MATERIAL');const result=await library.importBytes(bytes,name,{type:'smart-material',mode:'library',category:v.category},{signal});if(result.duplicate)duplicates++;else installed++;}
 return {installed,duplicates};
}
