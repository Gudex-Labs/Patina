import {EventEmitter} from 'node:events';
import type {Readable,Writable} from 'node:stream';
export interface AppIdentity {productId:string;version:string;platform:string;architecture:string}
export interface Capabilities {major:1;minor:0;methods:string[];permissions:string[];events:string[];reserved:string[]}
export interface Hello extends Capabilities {app:AppIdentity;launcherVersion:string;timeouts?:{interactive?:number;longOperation?:number}}
export class GudexSdk extends EventEmitter {
 constructor(options?:{input?:Readable;output?:Writable;enabled?:boolean;timeout?:number});
 readonly connected:boolean; readonly closed:boolean; readonly hello:Hello|null;
 connect():Promise<Hello>; request<T=unknown>(method:string,params?:Record<string,unknown>):Promise<T>; disconnect():void;
 on(event:'event',listener:(name:string,data:unknown)=>void):this;
 on(event:'disconnect',listener:()=>void):this;
}
