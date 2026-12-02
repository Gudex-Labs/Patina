// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

// Electron wrappers can be destroyed while an already queued IPC message is dispatched.
// Treat missing/destroyed endpoints as cancellation; never authorize another live sender.
const destroyed = error => /^(?:Object has been destroyed|Render frame was disposed before WebFrameMain could be accessed\.?|WebContents is destroyed)$/i.test(String(error?.message??''));
export function verifyEditorSender(win,event,allowed){
  try {
    if(!win||win.isDestroyed())return false;
    const contents=win.webContents;
    if(!contents||contents.isDestroyed())return false;
    if(event.sender!==contents)throw Error('Forbidden sender');
    const frame=event.senderFrame;
    if(!frame||frame.isDestroyed?.()||frame.detached===true)return false;
    if(frame!==contents.mainFrame||frame.url!==allowed)throw Error('Forbidden sender');
    return true;
  } catch(error){if(destroyed(error))return false;throw error;}
}
export function createEditorHandler({getWindow,allowed,isClosing=()=>false},name,fn){
  return async(event,...args)=>{
    const verified=verifyEditorSender(getWindow(),event,allowed);
    if(!verified||name==='patina:asset-thumbnail'&&isClosing())return null;
    return fn(...args);
  };
}
export function sendToEditor(win,name,data){
  try{if(!win||win.isDestroyed())return false;const contents=win.webContents;if(!contents||contents.isDestroyed())return false;contents.send(name,data);return true;}
  catch(error){if(destroyed(error))return false;throw error;}
}
