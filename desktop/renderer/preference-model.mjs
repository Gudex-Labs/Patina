// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Shared by renderer and trusted main. Shortcuts are commands, never executable code.
export const shortcutDefaults=Object.freeze({new:'Ctrl+N',open:'Ctrl+O',save:'Ctrl+S',saveAs:'Ctrl+Shift+S',closeProject:'Ctrl+W',undo:'Ctrl+Z',redo:'Ctrl+Shift+Z',exportTextures:'Ctrl+Shift+E',prefs:'Ctrl+,','bake-setup':'F8','focus-model':'F','view-both':'F1','view-3d':'F2','view-2d':'F3',hide:'Tab'});
export const brushDefaults=Object.freeze({size:48,flow:.65,hardness:.65,spacing:.18,opacity:1});
export const brushRanges=Object.freeze({size:[1,256],flow:[0,1],hardness:[0,1],spacing:[.05,1],opacity:[0,1]});
export function canonicalShortcut(value){if(typeof value!=='string'||value.length>32)return null;if(value==='')return '';const parts=value.split('+'),key=parts.pop(),mods=new Set(parts);if(mods.size!==parts.length||parts.some(x=>!['Ctrl','Alt','Shift'].includes(x)))return null;if(!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|,|Tab)$/.test(key))return null;if(key==='Tab'&&mods.size||mods.has('Alt')&&key==='F4'||key==='F5'||key==='F12')return null;return ['Ctrl','Alt','Shift'].filter(x=>mods.has(x)).concat(key).join('+');}
export function shortcutFromEvent(e){if(e.metaKey||e.isComposing||typeof e.key!=='string')return null;const key=/^Key[A-Z]$/.test(e.code??'')?e.code.slice(3):/^Digit[0-9]$/.test(e.code??'')?e.code.slice(5):e.code==='Comma'?',':e.key.length===1?e.key.toUpperCase():e.key;return canonicalShortcut([...(e.ctrlKey?['Ctrl']:[]),...(e.altKey?['Alt']:[]),...(e.shiftKey?['Shift']:[]),key].join('+'));}
export function validateShortcuts(o){if(!o||Object.getPrototypeOf(o)!==Object.prototype||Object.keys(o).length!==Object.keys(shortcutDefaults).length)throw Error('Invalid shortcuts');const seen=new Set();for(const k of Object.keys(shortcutDefaults)){const v=o[k];if(typeof v!=='string'||canonicalShortcut(v)!==v||v&&seen.has(v))throw Error('Invalid or duplicate shortcut');if(v)seen.add(v);}return {...o};}
export function normalizeShortcuts(o){try{return validateShortcuts(o)}catch{return {...shortcutDefaults}}}
export function normalizeBrush(o){return Object.fromEntries(Object.entries(brushRanges).map(([k,[lo,hi]])=>[k,typeof o?.[k]==='number'&&Number.isFinite(o[k])?Math.min(hi,Math.max(lo,o[k])):brushDefaults[k]]));}
export function validateBrush(o){if(!o||Object.getPrototypeOf(o)!==Object.prototype||Object.keys(o).length!==5||Object.entries(brushRanges).some(([k,[lo,hi]])=>typeof o[k]!=='number'||!Number.isFinite(o[k])||o[k]<lo||o[k]>hi))throw Error('Invalid brush preferences');return o;}

export const projectDefaults=Object.freeze({resolution:1024,normalConvention:'opengl'});
export function normalizeProjectDefaults(o){return {resolution:[256,512,1024,2048,4096].includes(o?.resolution)?o.resolution:1024,normalConvention:['opengl','directx'].includes(o?.normalConvention)?o.normalConvention:'opengl'};}
export function validateProjectDefaults(o){if(!o||Object.getPrototypeOf(o)!==Object.prototype||Object.keys(o).length!==2||![256,512,1024,2048,4096].includes(o.resolution)||!['opengl','directx'].includes(o.normalConvention))throw Error('Invalid project defaults');return o;}
