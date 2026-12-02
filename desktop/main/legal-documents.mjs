// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {open} from 'node:fs/promises';
import {join} from 'node:path';

// The renderer supplies a fixed document identifier, never a filename or URL.
const documents = Object.freeze({
  terms: ['legal/USE.txt','packaging/legal/USE-DRAFT.txt'],
  privacy: ['legal/PRIVACY.txt','packaging/legal/PRIVACY-DRAFT.txt'],
  thirdParty: ['legal/THIRD-PARTY.txt','packaging/legal/THIRD-PARTY-DRAFT.txt'],
  mit: ['LICENSE','LICENSE'],
  assets: ['ASSET-LICENSE.txt','ASSET-LICENSE.txt'],
  notices: ['NOTICE','NOTICE']
});
export async function readLegalDocument(root, packaged, id){
  if(typeof id!=='string'||!Object.hasOwn(documents,id))throw Error('INVALID_LEGAL_DOCUMENT');
  const [release,draft]=documents[id];
  // In a development checkout prefer the final source document when present.
  const paths=packaged?[release]:release===draft?[release]:['packaging/'+release,draft];
  for(const path of paths){
    let file;
    try{file=await open(join(root,path),'r');const stat=await file.stat();if(!stat.isFile()||stat.size===0||stat.size>256*1024)throw Error('INVALID_LEGAL_DOCUMENT');const bytes=await file.readFile();if(bytes.length>256*1024)throw Error('INVALID_LEGAL_DOCUMENT');return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),draft:!packaged&&release!==draft};}
    catch(e){if(e.code!=='ENOENT')throw e;}finally{await file?.close();}
  }
  return null;
}
