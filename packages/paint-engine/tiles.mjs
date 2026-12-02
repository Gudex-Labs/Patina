// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {inflateTile,bytesFromBase64} from '../materials/tile-codec.mjs';
import {layerChannels, defaultsByChannel} from '../document/layers.mjs';
import {PAINT_TILE} from './brush.mjs';
import {spatialOps} from './spatial.mjs';
import {strokeSamples} from './raster-colors.mjs';
import {linearToSrgb} from '../render/math.mjs';

const size=PAINT_TILE, pixels=size*size, bytes=pixels*4;
const byte=value=>Math.max(0,Math.min(255,Math.round(value*255)));
const displaySrgb=Uint8Array.from({length:256},(_,i)=>byte(linearToSrgb(i/255)));
function blend(a,b,mode) {
  switch(mode) {
    case 1:return a*b;
    case 2:return 1-(1-a)*(1-b);
    case 3:return a<.5?2*a*b:1-2*(1-a)*(1-b);
    case 4:return a+b;
    case 5:return a-b;
    case 6:return Math.min(a,b);
    case 7:return Math.max(a,b);
    default:return b;
  }
}

function paint(source,offset,alpha,values,erase,packed=null,colorOffset=0) {
  if(!alpha) return;
  const old=source[offset+3]/255;
  const keep=old*(1-alpha);
  if(!erase) {
    for(let k=0;k<3;k++) {
      const value=packed?packed[colorOffset+k]/255:values[k];
      source[offset+k]=byte((value*alpha+source[offset+k]/255*keep)/(alpha+keep));
    }
  }
  source[offset+3]=byte(erase?keep:alpha+keep);
}

function firstRunAfter(runs,index) {
  let low=0,high=runs.length/3;
  while(low<high) {
    const middle=Math.floor((low+high)/2),i=middle*3;
    if(runs[i]+runs[i+1]<=index) low=middle+1;
    else high=middle;
  }
  return low*3;
}

function replayTile(source,stroke,channel,x,y,res) {
  const {runs,values,tool}=stroke,packed=strokeSamples(stroke);
  for(let row=0;row<size;row++) {
    const first=(y+row)*res+x,last=first+size;
    for(let i=firstRunAfter(runs,first);i<runs.length&&runs[i]<last;i+=3) {
      const start=Math.max(first,runs[i]),end=Math.min(last,runs[i]+runs[i+1]),alpha=runs[i+2]/255;
      for(let pixel=start;pixel<end;pixel++) {
        paint(source,(row*size+pixel-first)*4,alpha,values[channel],tool==='eraser',packed?.bytes,packed?packed.offsets[i/3]+(pixel-runs[i])*3:0);
      }
    }
  }
}
// Index historical runs by tile on load. Appending a stroke visits only its own runs.
export class SpatialTiles {
  constructor(stacks,res) {
    this.stacks=stacks;
    this.res=res;
    this.columns=res/size;
    this.layers=new Map();
    this.masks=new Map();
    this.fills=new Map();
    this.fillCache=new Map();
    this.maskGrayCache=new Map();
    this.slots=new Set();
    this.pending=new Map();
    this.sources=new Map();
    const visit=(list,slot)=>{
      for(const layer of list) {
        if(layer.fillMaps){
          const maps=new Map(Object.entries(layer.fillMaps).map(([channel,map])=>[layerChannels.indexOf(channel),map.encoding?map:bytesFromBase64(map.data)]));
          this.fills.set(layer.id,{slot,maps});this.slots.add(slot);
          const channels=[...maps.keys()].reduce((m,c)=>m|(1<<c),0);
          for(let key=0;key<this.columns**2;key++)this.mark(slot,key,channels);
        }
        if(layer.type==='paint') {
          const data={slot,tiles:new Map()};
          this.layers.set(layer.id,data);
          for(const stroke of layer.strokes??[]) this.append(layer.id,stroke);
        }
        if(layer.mask) {
          const entry={slot,mask:layer.mask,tiles:new Map(),bitmap:null};
          this.masks.set(layer.id,entry);
          if(layer.mask.bitmap||layer.mask.anchor) {
            if(layer.mask.bitmap)entry.bitmap=layer.mask.bitmap.encoding?layer.mask.bitmap:bytesFromBase64(layer.mask.bitmap.data);
            this.slots.add(slot);
            for(let key=0;key<this.columns**2;key++) {
              entry.tiles.set(key,{strokes:[],sources:new Map()});
              this.mark(slot,key,255);
            }
          }
          for(const stroke of layer.mask.strokes) this.append(layer.id,stroke,false,'mask');
        }
        visit(layer.children,slot);
      }
    };
    stacks.forEach(visit);
    this.updateOps();
  }

  updateOps() {
    this.ops=this.stacks.map(list=>layerChannels.map((_,c)=>[...spatialOps(list,c,1,true)]));
  }

  mark(slot,key,mask) {
    if(!this.pending.has(slot)) this.pending.set(slot,new Map());
    const dirty=this.pending.get(slot);
    dirty.set(key,(dirty.get(key)??0)|mask);
  }

  append(id,stroke,alreadyVisible=false,target='paint') {
    const maskTarget=target==='mask';
    const {slot,tiles}=(maskTarget?this.masks:this.layers).get(id);
    this.slots.add(slot);
    let mask=0;
    if(maskTarget) mask=255;
    else stroke.values.forEach((value,c)=>{if(value) mask|=1<<c;});
    const packed=strokeSamples(stroke);
    for(let i=0;i<stroke.runs.length;i+=3) {
      let position=stroke.runs[i], remaining=stroke.runs[i+1];
      const alpha=stroke.runs[i+2]/255;
      while(remaining) {
        const x=position%this.res,y=Math.floor(position/this.res);
        const key=Math.floor(y/size)*this.columns+Math.floor(x/size);
        const length=Math.min(remaining,size-x%size);
        const offset=(y%size)*size+x%size;
        let tile=tiles.get(key);
        if(!tile) tiles.set(key,tile={strokes:[],sources:new Map()});
        if(tile.strokes.at(-1)!==stroke) {
          tile.strokes.push(stroke);
          if(maskTarget){tile.gray=null;this.maskGrayCache.delete(tile);}
        }
        for(const [c,source] of tile.sources) {
          if(!stroke.values[c]) continue;
          for(let j=offset;j<offset+length;j++) {
            const colorOffset=packed?packed.offsets[i/3]+(position-stroke.runs[i]+j-offset)*3:0;
            paint(source,j*4,alpha,stroke.values[c],stroke.tool==='eraser',packed?.bytes,colorOffset);
          }
        }
        if(!alreadyVisible) this.mark(slot,key,mask);
        position+=length;
        remaining-=length;
      }
    }
  }

  source(id,key,c) {
    const tile=this.layers.get(id).tiles.get(key);
    if(!tile) return null;
    let source=tile.sources.get(c);
    if(source) {
      this.sources.delete(source);
    } else {
      if(!tile.strokes.some(stroke=>stroke.values[c])) return null;
      source=new Uint8Array(bytes);
      const x=(key%this.columns)*size,y=Math.floor(key/this.columns)*size;
      for(const stroke of tile.strokes) {
        if(stroke.values[c]) replayTile(source,stroke,c,x,y,this.res);
      }
      if(this.sources.size*bytes>=32*1024*1024) {
        const old=this.sources.keys().next().value;
        const {tile:owner,c:channel}=this.sources.get(old);
        owner.sources.delete(channel);
        this.sources.delete(old);
      }
      tile.sources.set(c,source);
    }
    this.sources.set(source,{tile,c});
    return source;
  }
  previewMask(preview) {
    if(preview.target==='mask') return 255;
    let mask=0;
    preview.values.forEach((v,c)=>{if(v) mask|=1<<c;});
    return mask;
  }

  refresh(preview,limit=Infinity) {
    if(preview) {
      const mask=this.previewMask(preview);
      for(const key of preview.coverage.dirty) this.mark(preview.slot,key,mask);
      preview.coverage.dirty.clear();
    }
    if(limit===Infinity){const dirty=this.pending;this.pending=new Map();return dirty;}
    const dirty=new Map();let count=0;
    const take=(slot,key)=>{const src=this.pending.get(slot);if(!src?.has(key)||count>=limit)return;if(!dirty.has(slot))dirty.set(slot,new Map());dirty.get(slot).set(key,src.get(key));src.delete(key);if(!src.size)this.pending.delete(slot);count++;};
    if(preview)for(const key of preview.coverage.tiles.keys())take(preview.slot,key);
    for(const [slot,tiles] of this.pending){for(const key of tiles.keys()){if(count>=limit)return dirty;take(slot,key);}}
    return dirty;
  }

  // Drain individual channels, not a fixed number of eight-channel tiles.
  // Unfinished work stays queued, including a channel whose callback failed.
  drain(preview, {prioritySlot=null,budgetMs=7,maxChannels=96,clock=()=>performance.now()}={}, visit) {
    if(preview) {
      const mask=this.previewMask(preview);
      for(const key of preview.coverage.dirty)this.mark(preview.slot,key,mask);
      preview.coverage.dirty.clear();
    }
    const deadline=clock()+budgetMs;
    let count=0;
    const take=(slot,key)=>{
      const queue=this.pending.get(slot);
      if(!queue?.has(key))return true;
      for(let c=0;c<8;c++) {
        const mask=queue.get(key)??0;
        if(!(mask&(1<<c)))continue;
        if(count>=maxChannels||(count&&clock()>=deadline))return false;
        visit(slot,key,c);
        const next=(queue.get(key)??0)&~(1<<c);
        if(next)queue.set(key,next);else queue.delete(key);
        count++;
      }
      if(!queue.size)this.pending.delete(slot);
      return true;
    };
    if(preview)for(const key of preview.coverage.tiles.keys())if(!take(preview.slot,key))return count;
    if(prioritySlot!==null)for(const key of this.pending.get(prioritySlot)?.keys()??[])if(!take(prioritySlot,key))return count;
    for(const [slot,queue] of this.pending)for(const key of queue.keys())if(!take(slot,key))return count;
    return count;
  }

  clearPreview(preview) {
    const mask=this.previewMask(preview);
    for(const key of preview.coverage.tiles.keys()) this.mark(preview.slot,key,mask);
  }

  maskTile(id,key,preview) {
    const entry=this.masks.get(id);
    const {mask,tiles,bitmap}=entry;
    const packedBitmap=bitmap?.encoding?this.cachedTile(bitmap.tiles[key],1):null;
    const bitmapValue=(x,y,j)=>packedBitmap?packedBitmap[j]:bitmap[y*this.res+x];
    const tile=tiles.get(key);
    const active=preview?.target==='mask'&&preview.id===id&&preview.coverage.tiles.get(key);
    if(!tile&&!active) return mask.inverted?1-mask.base:mask.base;
    let data=tile?.gray;
    if(!data) {
      data=new Uint8Array(pixels).fill(mask.base*255);
      const x=(key%this.columns)*size,y=Math.floor(key/this.columns)*size;
      if(packedBitmap)data.set(packedBitmap);
      else if(bitmap) for(let row=0;row<size;row++) {
        const start=(y+row)*this.res+x;
        data.set(bitmap.subarray(start,start+size),row*size);
      }
      for(const stroke of tile?.strokes??[]) {
        const value=stroke.tool==='eraser'?mask.base:stroke.values[0][0];
        for(let row=0;row<size;row++) {
          const first=(y+row)*this.res+x,last=first+size;
          for(let i=firstRunAfter(stroke.runs,first);i<stroke.runs.length&&stroke.runs[i]<last;i+=3) {
            const start=Math.max(first,stroke.runs[i]),end=Math.min(last,stroke.runs[i]+stroke.runs[i+1]);
            const alpha=stroke.runs[i+2]/255;
            for(let p=start;p<end;p++) {
              const j=row*size+p-first;
              const target=stroke.tool==='eraser'&&bitmap?bitmapValue(x+p-first,y+row,j):value*255;
              data[j]=Math.round(data[j]+(target-data[j])*alpha);
            }
          }
        }
      }
      if(tile) tile.gray=data;
    }
    if(tile){this.maskGrayCache.delete(tile);this.maskGrayCache.set(tile,true);if(this.maskGrayCache.size>2048){const first=this.maskGrayCache.keys().next().value;first.gray=null;this.maskGrayCache.delete(first);}}
    if(active||mask.inverted) data=data.slice();
    if(active) {
      const value=preview.tool==='eraser'?mask.base:preview.values[0][0];
      for(let j=0;j<pixels;j++) {
        const alpha=preview.coverage.quantize(active[j])/255;
        const x=(key%this.columns)*size+j%size,y=Math.floor(key/this.columns)*size+Math.floor(j/size);
        const target=preview.tool==='eraser'&&bitmap?bitmapValue(x,y,j):value*255;
        data[j]=Math.round(data[j]+(target-data[j])*alpha);
      }
    }
    if(mask.inverted) for(let j=0;j<pixels;j++) data[j]=255-data[j];
    if(mask.anchor){const source=this.maskTile(mask.anchor,key,preview);data=data.slice();for(let j=0;j<pixels;j++)data[j]=Math.round(data[j]*(typeof source==='number'?source:source[j]/255));}
    return data;
  }
  cachedTile(encoded,components){
    const cacheKey=components+':'+encoded;let raw=this.fillCache.get(cacheKey);
    if(raw)this.fillCache.delete(cacheKey);else raw=inflateTile(encoded,components);
    if(this.fillCache.size>=1024)this.fillCache.delete(this.fillCache.keys().next().value);
    this.fillCache.set(cacheKey,raw);return raw;
  }
  fillSource(id,key,c){
    const map=this.fills.get(id)?.maps.get(c);if(!map)return null;
    const out=new Uint8Array(bytes),x=(key%this.columns)*size,y=Math.floor(key/this.columns)*size;
    if(map.encoding){
      const raw=this.cachedTile(map.tiles[key],map.components);
      for(let j=0;j<pixels;j++){const i=j*map.components;out[j*4]=raw[i];out[j*4+1]=raw[i+(map.components===3?1:0)];out[j*4+2]=raw[i+(map.components===3?2:0)];out[j*4+3]=255;}
      return out;
    }
    for(let j=0;j<pixels;j++){const from=((y+Math.floor(j/size))*this.res+x+j%size)*3;out[j*4]=map[from];out[j*4+1]=map[from+1];out[j*4+2]=map[from+2];out[j*4+3]=255;}return out;
  }
  composite(slot,key,c,preview) {
    const result=new Uint8Array(bytes);
    const value=defaultsByChannel[c].map(byte);
    let uniform=value;
    let hasPaint=false;
    for(const op of this.ops[slot][c]) {
      let source=op.layer.type==='paint'?this.source(op.layer.id,key,c):this.fillSource(op.layer.id,key,c);
      const active=preview?.target!=='mask' && preview?.slot===slot && preview.id===op.layer.id && preview.values[c];
      const coverage=active && preview.coverage.tiles.get(key);
      if(coverage) {
        const erase=preview.tool==='eraser';
        if(preview.sample) {
          source=source?.slice()??new Uint8Array(bytes);
          const x=(key%this.columns)*size,y=Math.floor(key/this.columns)*size;
          for(let i=0;i<pixels;i++) {
            const alpha=preview.coverage.quantize(coverage[i])/255;
            if(!alpha) continue;
            const color=preview.sample(x+i%size,y+Math.floor(i/size));
            if(color) paint(source,i*4,alpha,active,false,color);
          }
        } else if(source) {
          source=source.slice();
          for(let i=0;i<pixels;i++) paint(source,i*4,preview.coverage.quantize(coverage[i])/255,active,erase);
        } else if(!erase) {
          const color=active.map(byte);
          // A normal-blended stroke with the same constant value needs no
          // presentation tile. The source history still keeps its coverage.
          if(c!==3&&uniform&&!op.masks.length&&op.mode===0&&color.every((value,k)=>value===uniform[k])) continue;
          source=new Uint8Array(bytes);
          for(let i=0;i<pixels;i++) {
            const alpha=preview.coverage.quantize(coverage[i]);
            if(!alpha) continue;
            const offset=i*4;
            source[offset]=color[0];source[offset+1]=color[1];source[offset+2]=color[2];source[offset+3]=alpha;
          }
        }
      }
      if(op.layer.type==='paint'&&!source) continue;
      let opacity=op.alpha;
      const maskTiles=[];
      for(const id of op.masks) {
        const mask=this.maskTile(id,key,preview);
        if(typeof mask==='number') opacity*=mask;
        else maskTiles.push(mask);
      }
      if(!opacity) continue;
      if(uniform&&!source&&!maskTiles.length) {
        let next=uniform.map((old,k)=>{
          const a=old/255;
          return a+(blend(a,op.value[k],op.mode)-a)*opacity;
        });
        if(c===3) {
          const n=next.map(a=>2*a-1),len=Math.hypot(...n);
          next=len>1e-5?n.map(a=>a/len*.5+.5):[.5,.5,1];
        }
        uniform=next.map(byte);
        continue;
      }
      if(uniform) {
        for(let j=0;j<bytes;j+=4) {result[j]=uniform[0];result[j+1]=uniform[1];result[j+2]=uniform[2];}
        uniform=null;
      }
      hasPaint=true;
      for(let j=0;j<bytes;j+=4) {
        let alpha=opacity*(source?source[j+3]/255:1);
        for(const mask of maskTiles) alpha*=mask[j/4]/255;
        if(!alpha) continue;
        const a=result[j]/255,b=result[j+1]/255,d=result[j+2]/255;
        let r=a+(blend(a,source?source[j]/255:op.value[0],op.mode)-a)*alpha;
        let g=b+(blend(b,source?source[j+1]/255:op.value[1],op.mode)-b)*alpha;
        let v=d+(blend(d,source?source[j+2]/255:op.value[2],op.mode)-d)*alpha;
        if(c===3) {
          r=r*2-1;g=g*2-1;v=v*2-1;
          const length=Math.hypot(r,g,v);
          r=length>1e-5?r/length*.5+.5:.5;
          g=length>1e-5?g/length*.5+.5:.5;
          v=length>1e-5?v/length*.5+.5:1;
        }
        result[j]=byte(r);result[j+1]=byte(g);result[j+2]=byte(v);
      }
    }
    if(!hasPaint) return new Uint8Array(bytes);
    for(let j=3;j<bytes;j+=4) result[j]=255;
    return result;
  }

  updateCanvas(context,key,c,data) {
    const out=context.createImageData(size,size);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
      const from=(y*size+x)*4,to=((size-y-1)*size+x)*4;
      for(let k=0;k<3;k++) out.data[to+k]=c===0||c===6?displaySrgb[data[from+k]]:data[from+k];
      out.data[to+3]=data[from+3];
    }
    context.putImageData(out,(key%this.columns)*size,this.res-(Math.floor(key/this.columns)+1)*size);
  }

  soloTile(id,key,preview) {
    const mask=this.maskTile(id,key,preview);
    const result=new Uint8Array(bytes);
    if(typeof mask==='number') return result;
    for(let i=0;i<pixels;i++) {
      result[i*4]=result[i*4+1]=result[i*4+2]=mask[i];
      result[i*4+3]=255;
    }
    return result;
  }

  populateCanvas(context,slot,c,preview,solo=null) {
    const keys=new Set();
    for(const store of [this.layers,this.masks]) for(const {slot:target,tiles} of store.values()) {
      if(slot===target) for(const key of tiles.keys()) keys.add(key);
    }
    if([...this.fills.values()].some(fill=>fill.slot===slot))for(let key=0;key<this.columns**2;key++)keys.add(key);
    if(preview?.slot===slot) for(const key of preview.coverage.tiles.keys()) keys.add(key);
    for(const key of keys) {
      const data=solo?this.soloTile(solo,key,preview):this.composite(slot,key,c,preview);
      this.updateCanvas(context,key,solo?-1:c,data);
    }
  }
}
