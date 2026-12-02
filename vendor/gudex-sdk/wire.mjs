// UTF-8 JSON framing shared by broker and SDK. Reject duplicate keys before use.
export const MAX_FRAME=65536;
export function strictJson(bytes,{maxBytes=MAX_FRAME,maxNodes=8192}={}){
 if(!bytes.length||bytes.length>maxBytes)throw Error('INVALID_SIZE');
 const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);let i=0,nodes=0;
 const ws=()=>{while(i<s.length&&/[ \t\r\n]/.test(s[i]))i++;};
 function str(){const a=i++;while(i<s.length){const c=s[i++];if(c==='\\'){i++;continue;}if(c==='"')return JSON.parse(s.slice(a,i));}throw Error('INVALID_JSON');}
 function val(d){if(d>24||++nodes>maxNodes)throw Error('INVALID_JSON');ws();const c=s[i];if(c==='"')return str();if(c==='{'||c==='['){i++;const obj=c==='{',end=obj?'}':']',keys=new Set();ws();if(s[i]===end){i++;return;}for(;;){ws();if(obj){if(s[i]!=='"')throw Error('INVALID_JSON');const k=str();if(keys.has(k)||['__proto__','constructor','prototype'].includes(k))throw Error('INVALID_JSON');keys.add(k);ws();if(s[i++]!==':')throw Error('INVALID_JSON');}val(d+1);ws();const x=s[i++];if(x===end)return;if(x!==',')throw Error('INVALID_JSON');}}
 const m=/^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(s.slice(i));if(!m)throw Error('INVALID_JSON');i+=m[0].length;if(!['true','false','null'].includes(m[0])&&!Number.isFinite(Number(m[0])))throw Error('INVALID_JSON');}
 val(0);ws();if(i!==s.length)throw Error('INVALID_JSON');return JSON.parse(s);
}
export function frame(value){const body=Buffer.from(JSON.stringify(value),'utf8');if(!body.length||body.length>MAX_FRAME)throw Error('INVALID_SIZE');const b=Buffer.allocUnsafe(body.length+4);b.writeUInt32LE(body.length);body.copy(b,4);return b;}
export class FrameReader{
 constructor(onFrame){this.onFrame=onFrame;this.header=Buffer.alloc(4);this.used=0;this.body=null;this.offset=0;}
 push(chunk){let at=0;while(at<chunk.length){if(!this.body){const n=Math.min(4-this.used,chunk.length-at);chunk.copy(this.header,this.used,at,at+n);at+=n;this.used+=n;if(this.used!==4)continue;const size=this.header.readUInt32LE();if(size<1||size>MAX_FRAME)throw Error('INVALID_SIZE');this.body=Buffer.allocUnsafe(size);this.offset=0;}
 const n=Math.min(this.body.length-this.offset,chunk.length-at);chunk.copy(this.body,this.offset,at,at+n);at+=n;this.offset+=n;if(this.offset===this.body.length){const body=this.body;this.body=null;this.used=0;this.onFrame(body);}}}
}
