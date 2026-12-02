import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {FrameReader,frame,strictJson} from './wire.mjs';
import {sdkTimeouts,sdkTimeoutKind} from './timeouts.mjs';
export class GudexSdk extends EventEmitter{
 constructor({input=process.stdin,output=process.stdout,enabled=process.env.GUDEX_SDK_TRANSPORT==='stdio-v1',timeout=10000}={}){super();Object.assign(this,{input,output,enabled,timeout});this.pending=new Map();this.connected=false;this.closed=false;this.hello=null;this.connecting=null;this.started=false;}
 async connect(){if(this.closed||!this.enabled)throw Error('UNAVAILABLE');if(this.connected)return this.hello;if(this.connecting)return this.connecting;this.started=true;
 const clearPartial=()=>{clearTimeout(this.partial);this.partial=null;};
 this.reader=new FrameReader(b=>{clearPartial();this.receive(strictJson(b));});
 this.onData=b=>{try{this.reader.push(b);if(!this.closed&&(this.reader.body||this.reader.used)&&!this.partial)this.partial=setTimeout(()=>this.disconnect(),sdkTimeouts.frame);}catch{this.disconnect();}};this.onEnd=()=>this.disconnect();this.input.on('data',this.onData);this.input.on('end',this.onEnd);this.input.on('close',this.onEnd);this.input.on('error',this.onEnd);this.output.on('error',this.onEnd);
 this.connecting=this.send('system.hello',{major:1,minor:0}).then(h=>{if(h.major!==1||h.minor!==0||!Array.isArray(h.methods)||typeof h.app?.productId!=='string')throw Error('UNSUPPORTED_VERSION');this.hello=h;this.connected=true;return h;}).catch(e=>{this.disconnect();throw e;});return this.connecting;}
 receive(o){if(!o||o.v!==1)throw Error('INVALID_RESPONSE');if(typeof o.event==='string'&&Object.hasOwn(o,'data')&&Object.keys(o).length===3){if(this.connected)this.emit('event',o.event,o.data);return;}if(typeof o.id!=='string'||Object.keys(o).length!==3||Object.hasOwn(o,'result')===Object.hasOwn(o,'error'))throw Error('INVALID_RESPONSE');const p=this.pending.get(o.id);if(!p)throw Error('INVALID_RESPONSE');clearTimeout(p.timer);this.pending.delete(o.id);if(o.error){if(typeof o.error.code!=='string') {p.reject(Error('INVALID_RESPONSE'));throw Error('INVALID_RESPONSE');}p.reject(Object.assign(Error(o.error.code),{code:o.error.code}));}else p.resolve(o.result);}
 request(method,params={}){if(!this.connected||this.closed)return Promise.reject(Error('UNAVAILABLE'));return this.send(method,params);}
 deadline(method){
  const kind=sdkTimeoutKind(method);
  const advertised=this.hello?.timeouts?.[kind];
  if((kind==='interactive'||kind==='longOperation')&&Number.isInteger(advertised)&&advertised>=sdkTimeouts.rpc&&advertised<=sdkTimeouts[kind])return advertised+sdkTimeouts.responseGrace;
  return this.timeout;
 }
 send(method,params){if(this.closed||this.pending.size>=16)return Promise.reject(Error('UNAVAILABLE'));const id=randomUUID();return new Promise((resolve,reject)=>{let b;try{b=frame({v:1,id,method,params});if(this.output.writableLength>131072)throw Error('BACKPRESSURE');}catch(e){reject(e);return;}const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('TIMEOUT'));this.disconnect();},this.deadline(method));this.pending.set(id,{resolve,reject,timer});try{this.output.write(b);}catch{this.disconnect();}});}
 disconnect(){if(this.closed)return;this.closed=true;this.connected=false;clearTimeout(this.partial);if(this.started){this.input.removeListener('data',this.onData);this.input.removeListener('end',this.onEnd);this.input.removeListener('close',this.onEnd);this.input.pause();this.input.destroy();this.output.end();}for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error('UNAVAILABLE'));}this.pending.clear();this.emit('disconnect');}
}
