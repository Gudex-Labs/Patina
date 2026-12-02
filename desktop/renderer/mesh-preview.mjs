// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {captureSamples} from '../../packages/paint-engine/raster-colors.mjs';
import {SpatialTiles} from '../../packages/paint-engine/tiles.mjs';
import {stencilTransform} from '../../packages/paint-engine/stencil.mjs';
import {pickUV,pickSurface} from '../../packages/paint-engine/picker.mjs';
import {maskValues} from '../../packages/document/masks.mjs';
import {polygonFill,polygonCoverage} from '../../packages/paint-engine/polygon-fill.mjs';
import {PAINT_TILE,StrokeCoverage,projectedUV,brushValues,paintPixelBudget,MAX_PAINT_RES,MAX_STROKES} from '../../packages/paint-engine/brush.mjs';
import {layerChannels} from '../../packages/document/layers.mjs';
import {atlasWidth,compositeCPU,uvColor} from '../../packages/paint-engine/compositor.mjs';
import {GPUViewport,channels} from '../../packages/render/viewport.mjs';
import {camera,clamp,frameDistance,add,mul,linearToSrgb,sub,dot,unit} from '../../packages/render/math.mjs';
export const viewportState={yaw:.75,pitch:.42,distance:4,target:[0,0,0],ortho:false,wire:false,isolate:false,channel:'material',rough:.42,metal:.15,base:[.70,.70,.72],exposure:0,rotation:0,uvZoom:1,uvPan:[0,0]};
let customEnvironment=null;
export function setEnvironment(data){if(gpu)gpu.setEnvironment(data);customEnvironment=data;requestDraw();}
let brush=null,uvCache=null,resolution=1024,active=null,pending=null,soloMask=null;
const projectionCache=new WeakMap();
let projectionTimer=0,clonePoint=null,cloneOffset=null;
export function configureBrush(value){brush=value;}
export function setMaskBrushValue(value){if(brush)brush.value=value;}
let layerStacks=null,paintTiles=null,layerPixels=null,normalConvention='opengl';
let observer,cleanup=[],gpu,canvas3,meshKey,meshData,selected=0,rootRef,frame=0,needsFit=true,failed=false,lost=false,errorDetail='';
const tr=(a,b)=>document.documentElement.lang==='ru'?a:b;
function report(message){if(!canvas3?.parentElement)return;let el=canvas3.parentElement.querySelector('.gpu-error');if(!el){el=document.createElement('div');el.className='gpu-error';el.setAttribute('role','status');canvas3.parentElement.append(el);}el.textContent=message;}
function clearReport(){canvas3?.parentElement?.querySelector('.gpu-error')?.remove();}
function init(){try{gpu=new GPUViewport(canvas3);if(customEnvironment)gpu.setEnvironment(customEnvironment);gpu.setMesh(meshData);resetTiles();failed=false;clearReport();}catch(e){gpu?.dispose();gpu=null;failed=true;delete canvas3.dataset.backend;errorDetail=String(e.message).slice(0,200);report(tr('WebGL2 недоступен: ','WebGL2 unavailable: ')+String(e.message).slice(0,200));}}
function newCanvas(){const c=document.createElement('canvas');c.className='mesh-preview';c.dataset.mesh='3d';c.tabIndex=0;c.setAttribute('aria-label','3D');c.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;cancelStroke();delete c.dataset.backend;gpu=null;report(tr('Графический контекст потерян. Ожидание восстановления.','Graphics context lost. Waiting for restoration.'));});c.addEventListener('webglcontextrestored',()=>{lost=false;if(meshData){init();requestDraw();}});return c;}
export function attachMeshPreview(root,mesh,slot,key,stacks=null,convention='opengl',res=1024){cancelStroke();if(stacks!==layerStacks||resolution!==res||soloMask!==brush?.soloMask){resolution=res;layerStacks=stacks;soloMask=brush?.soloMask??null;resetTiles();}normalConvention=convention;observer?.disconnect();cleanup.forEach(fn=>fn());cleanup=[];rootRef=root;selected=slot;const nextKey=mesh?key:null;if(nextKey!==meshKey){gpu?.dispose();gpu=null;meshData=mesh;meshKey=nextKey;needsFit=true;failed=false;Object.assign(viewportState,{yaw:.75,pitch:.42,target:[0,0,0],uvZoom:1,uvPan:[0,0]});}if(!mesh){meshData=null;return;}meshData=mesh;let placeholder=root.querySelector('canvas[data-mesh="3d"]');if(placeholder){if(!canvas3)canvas3=newCanvas();placeholder.replaceWith(canvas3);canvas3.setAttribute('aria-label',tr('Трёхмерный вид','3D viewport'));if(!gpu&&!failed&&!lost)init();if(failed)report(tr('WebGL2 недоступен. Проверьте драйвер GPU.','WebGL2 unavailable. Check GPU driver.')+' '+errorDetail);if(lost)report(tr('Графический контекст потерян.','Graphics context lost.'));}const canvases=root.querySelectorAll('canvas[data-mesh]');observer=new ResizeObserver(requestDraw);for(const c of canvases){observer.observe(c);bindNavigation(c);}requestDraw();}
export function setViewportOption(k,v){cancelStroke();if(k==='channel'&&channels.includes(v))viewportState.channel=v;else if(['wire','isolate','ortho'].includes(k))viewportState[k]=!!v;else if(k==='base'&&/^#[a-f0-9]{6}$/i.test(v))viewportState.base=[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)/255);else if(['rough','metal','exposure','rotation'].includes(k)&&Number.isFinite(Number(v)))viewportState[k]=clamp(Number(v),...({rough:[.045,1],metal:[0,1],exposure:[-4,4],rotation:[-Math.PI,Math.PI]}[k]));requestDraw();}
export function focusViewport(){cancelStroke();needsFit=true;viewportState.target=[0,0,0];viewportState.uvZoom=1;viewportState.uvPan=[0,0];requestDraw();}
export function cameraPreset(p){const a={front:[0,0],side:[Math.PI/2,0],top:[0,Math.PI/2-.001],perspective:[.75,.42]}[p];if(a){[viewportState.yaw,viewportState.pitch]=a;viewportState.ortho=p!=='perspective';focusViewport();}}
export function redrawViewport(){requestDraw();}
function requestDraw() {
  if(!frame) frame=requestAnimationFrame(()=>{frame=0;drawAll();});
}
function warmProjection() {
  clearTimeout(projectionTimer);
  if(!gpu||active||!paintTiles||!brush?.enabled||resolution>MAX_PAINT_RES||!canvas3?.isConnected) return;
  projectionTimer=setTimeout(()=>{
    if(active||!canvas3.isConnected) return;
    const {width,height}=canvas3.getBoundingClientRect();
    const {yaw,pitch,distance,target,ortho,isolate}=viewportState;
    try {
      if(paintTiles.slots.has(selected)||(paintTiles.slots.size+1)*resolution**2<=paintPixelBudget(resolution)) {
        if(gpu.spatial.warm(selected)) requestDraw();
      }
      if(resolution<=1024)new StrokeCoverage({mesh:meshData,slot:selected,state:{yaw,pitch,distance,target,ortho,isolate},
        width,height,res:resolution,view:'3d',settings:brush.settings},projectionCache);
    } catch {
      // The actual stroke reports a projection budget error if this warm-up fails.
    }
  },160);
}
function drawAll(){if(!meshData||!rootRef)return;try{advancePaint();}catch(e){const st=active;cancelStroke();if(st)st.config.error(e.message);else report(String(e.message));}for(const c of rootRef.querySelectorAll('canvas[data-mesh]')){const r=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;if(c.dataset.mesh==='3d'){if(needsFit){viewportState.distance=frameDistance(w/h);needsFit=false;}if(gpu){const start=performance.now();try{gpu.draw(viewportState,selected,layerStacks,normalConvention,maskBase());}catch(e){report(tr('Ошибка композитинга: ','Compositing error: ')+String(e.message).slice(0,160));return;}c.dataset.submitMs=(performance.now()-start).toFixed(3);c.dataset.backend='webgl2';}}else drawUV(c,meshData,selected);drawStencilOverlay(c,r);}warmProjection();}
const stencilImages=new WeakMap();
function drawStencilOverlay(canvas,rect) {
  const container=canvas.parentElement;
  let overlay=container.querySelector('.stencil-overlay');
  const stencil=brush?.tool==='projection'?brush.stencil:null;
  if(!stencil?.pixels) {
    overlay?.remove();
    return;
  }
  if(!overlay) {
    overlay=document.createElement('canvas');
    overlay.className='stencil-overlay';
    overlay.setAttribute('aria-hidden','true');
    container.append(overlay);
  }
  if(overlay.width!==canvas.width) overlay.width=canvas.width;
  if(overlay.height!==canvas.height) overlay.height=canvas.height;
  let image=stencilImages.get(stencil.pixels);
  if(!image) {
    image=document.createElement('canvas');
    image.width=stencil.width;
    image.height=stencil.height;
    const ctx=image.getContext('2d'),rgba=ctx.createImageData(stencil.width,stencil.height);
    for(let i=0;i<stencil.pixels.length;i++) {
      rgba.data[i*4]=rgba.data[i*4+1]=rgba.data[i*4+2]=255;
      rgba.data[i*4+3]=stencil.pixels[i];
    }
    ctx.putImageData(rgba,0,0);
    stencilImages.set(stencil.pixels,image);
  }
  const ctx=overlay.getContext('2d');
  const t=stencilTransform(stencil,rect.width,rect.height);
  ctx.clearRect(0,0,overlay.width,overlay.height);
  ctx.save();
  ctx.scale(overlay.width/rect.width,overlay.height/rect.height);
  ctx.translate(t.x,t.y);
  ctx.rotate(t.angle);
  ctx.globalAlpha=.23;
  ctx.drawImage(image,-t.w/2,-t.h/2,t.w,t.h);
  ctx.strokeStyle='#a2a2a8';
  ctx.strokeRect(-t.w/2,-t.h/2,t.w,t.h);
  ctx.restore();
}
function drawUV(canvas,m,slot){const w=canvas.width,h=canvas.height,c=canvas.getContext('2d'),s=Math.min(w,h)*.82*viewportState.uvZoom,x=(w-s)/2+viewportState.uvPan[0]*w,y=(h-s)/2+viewportState.uvPan[1]*h;c.clearRect(0,0,w,h);const step=s/10;for(let i=0;i<10;i++)for(let j=0;j<10;j++){c.fillStyle=(i+9-j)%2?'#a6a6a6':'#3d3d3d';c.fillRect(x+i*step,y+j*step,step,step);}const gray=maskBase();const fill=gray===null?(layerPixels&&uvColor(layerPixels,slot,viewportState.channel)):'rgb('+Array(3).fill(gray*255).join(',')+')';if(fill){c.fillStyle=fill;c.fillRect(x,y,s,s);}const channel=soloMask?0:layerChannels.indexOf(viewportState.channel==='material'?'baseColor':viewportState.channel);if(channel>=0&&paintTiles&&(paintTiles.slots.has(slot)||(active??pending)?.slot===slot)){ensureUVCache(slot,channel,active??pending);c.drawImage(uvCache.image,x,y,s,s);}c.strokeStyle='#77777f';c.strokeRect(x,y,s,s);c.lineWidth=Math.min(devicePixelRatio||1,2);for(let i=0;i<m.triangleSlots.length;i++){if(m.triangleSlots[i]!==slot)continue;let outside=false;c.beginPath();for(let j=0;j<3;j++){const u=m.uvs[i*6+j*2],v=m.uvs[i*6+j*2+1];outside||=u<0||u>1||v<0||v>1;c[j?'lineTo':'moveTo'](x+u*s,y+(1-v)*s);}c.closePath();c.strokeStyle=outside?'#d66a6a':'#e0e0e4';c.stroke();}}

function maskBase() {
  const mask=soloMask&&paintTiles?.masks.get(soloMask)?.mask;
  return mask?(mask.inverted?1-mask.base:mask.base):null;
}

function resetTiles() {
  paintTiles=layerStacks?new SpatialTiles(layerStacks,resolution):null;
  layerPixels=layerStacks?compositeCPU(layerStacks):null;
  uvCache=null;
  gpu?.spatial.reset(resolution);
}

export function cancelStroke() {
  if(!active) return;
  const st=active;
  active=null;
  if(st.coverage) paintTiles?.clearPreview(st);
  if(st.canvas.hasPointerCapture(st.pointer)) st.canvas.releasePointerCapture(st.pointer);
  requestDraw();
}

function ensureUVCache(slot,channel,preview) {
  if(uvCache?.slot===slot&&uvCache.channel===channel) return;
  const image=document.createElement('canvas');
  image.width=image.height=resolution;
  for(let key=0;key<(resolution/PAINT_TILE)**2;key++)paintTiles.mark(slot,key,1<<channel);requestDraw();
  uvCache={slot,channel,image};
}
function advancePaint() {
  if(!paintTiles) return;
  if(active) {
    const rect=active.canvas.getBoundingClientRect();
    if(rect.width!==active.options.width||rect.height!==active.options.height) cancelStroke();
  }
  if(active) {
    if(!active.coverage&&active.config.tool==='polygon') {
      const point=active.points[0];
      const runs=polygonFill({...active.options,...active.polygon,x:point.x,y:point.y});
      active.coverage=polygonCoverage(runs,active.options.res);
    }
    active.coverage??=new StrokeCoverage(active.options,projectionCache);
    const limit=performance.now()+5;
    do {
      if(active.next===active.points.length) break;
      active.coverage.append(active.points[active.next++]);
    } while(performance.now()<limit);
    if(active.next<active.points.length) requestDraw();
  }
  const preview=(active?.smudgeStart&&!active.sample?null:active)??pending;
  const channel=soloMask?0:layerChannels.indexOf(viewportState.channel==='material'?'baseColor':viewportState.channel);
  if(preview?.slot===selected&&channel>=0&&rootRef.querySelector('canvas[data-mesh="uv"]')) ensureUVCache(selected,channel,pending);
  const touched=new Set();
  paintTiles.drain(preview,{prioritySlot:selected,budgetMs:7,maxChannels:96},(slot,key,c)=>{
    touched.add(slot);
    if(soloMask&&(slot!==selected||c!==0))return;
    const isUV=slot===uvCache?.slot&&c===uvCache.channel;
    if(!gpu&&!isUV)return;
    const data=soloMask?paintTiles.soloTile(soloMask,key,preview):paintTiles.composite(slot,key,c,preview);
    gpu?.spatial.upload(slot,key,c,data);
    if(isUV)paintTiles.updateCanvas(uvCache.image.getContext('2d'),key,soloMask?-1:c,data);
  });
  for(const slot of touched)if(!paintTiles.pending.has(slot)&&!paintTiles.slots.has(slot)&&preview?.slot!==slot)gpu?.spatial.release(slot);
  if(paintTiles.pending.size)requestDraw();
  if(active?.ending && active.next===active.points.length) {
    if(active.smudgeStart&&!active.sample) cancelStroke();
    else void commitStroke(active.coverage.runs());
  }
}

async function commitStroke(runs) {
  const st=active;
  const sampled=st.sample?captureSamples(runs,st.options.res,st.sample):null;
  if(sampled) runs=sampled.runs;
  active=null;
  if(!runs.length) return;
  pending=st;
  const displayedTiles=paintTiles;
  try {
    const {stroke,revision}=await st.config.commit({id:st.id,slot:st.slot,tool:st.tool,runs,documentId:st.config.documentId,revision:st.config.revision,target:st.target,...(st.target==='mask'?{value:st.value}:{}),...(sampled?{channel:st.config.channel,samples:sampled.samples}:{})});
    if(stroke) {
      paintTiles.append(st.id,stroke,paintTiles===displayedTiles,st.target);
      st.config.revision=revision;
      if(brush?.documentId===st.config.documentId) brush.revision=revision;
    }
    else paintTiles.clearPreview(st);
  } catch(e) {
    if(paintTiles===displayedTiles) paintTiles?.clearPreview(st);
    st.config.error(e.message);
  } finally {
    pending=null;
    requestDraw();
  }
}

function enqueue(st,e) {
  const {x,y,pressure}=st.point(e);
  const last=st.points.at(-1);
  if(last && last.x===x && last.y===y && last.pressure===pressure) return;
  if(st.points.length>=4096) {
    cancelStroke();
    st.config.error('BRUSH_LIMIT');
    return;
  }
  initSmudge(st,{x,y,pressure});
  st.points.push({x,y,pressure});
}

function sampleTexture(tiles,atlas,slot,c,res,x,y,cache) {
  if(x<0||x>=res||y<0||y>=res) return null;
  const size=PAINT_TILE,columns=res/size;
  const key=Math.floor(y/size)*columns+Math.floor(x/size),index=(y%size)*size+x%size;
  let tile=cache.get(key);
  if(!tile) {
    tile=tiles.composite(slot,key,c);
    cache.set(key,tile);
  }
  return tile[index*4+3]?tile.subarray(index*4,index*4+3):
    atlas.subarray((slot*atlasWidth+c)*4,(slot*atlasWidth+c)*4+3);
}

function sampledTexture(st) {
  const {slot,options}=st,c=layerChannels.indexOf(st.config.channel),res=options.res;
  const sourceTiles=paintTiles,atlas=layerPixels,cache=new Map();
  return (x,y)=>{
    if(options.view==='3d'){
      const coverage=st.coverage,surface=coverage?.projection?.surface;
      if(!surface)return null;const i=y*res+x;
      const uv=projectedUV(surface,surface.px[i]+st.screenOffset[0]*coverage.scale,surface.py[i]+st.screenOffset[1]*coverage.scale);
      if(!uv)return null;return sampleTexture(sourceTiles,atlas,slot,c,res,Math.floor(uv[0]*res),Math.floor(uv[1]*res),cache);
    }
    return sampleTexture(sourceTiles,atlas,slot,c,res,x+st.textureOffset[0],y+st.textureOffset[1],cache);
  };
}

function setupSampling(st,point,event) {
  const config=st.config;
  if(!['clone','smudge'].includes(config.tool)) return true;
  const uv=pickUV({...st.options,...point});
  if(!uv||uv.some(value=>value<0||value>1)) return false;
  if(config.tool==='clone') {
    if(event.ctrlKey) {
      clonePoint={slot:st.slot,documentId:config.documentId,uv,view:st.options.view,position:st.options.view==='3d'?pickSurface({...st.options,...point})?.position:null};
      cloneOffset=null;
      config.sampleSource?.();
      return false;
    }
    if(clonePoint?.slot!==st.slot||clonePoint.documentId!==config.documentId||clonePoint.view!==st.options.view) {
      config.error('CLONE_SOURCE_REQUIRED');
      return false;
    }
    let current;
    if(st.options.view==='3d'){
      const {state,width,height}=st.options,cam=camera(state,width/height),delta=sub(clonePoint.position,cam.eye),depth=dot(delta,unit(sub(state.target,cam.eye)));
      if(depth<=.005){config.error('CLONE_SOURCE_REQUIRED');return false;}
      const perspective=state.ortho?1:depth;
      const source=[(dot(delta,cam.x)*cam.projection[0]/perspective+1)*width/2,(1-dot(delta,cam.y)*cam.projection[5]/perspective)*height/2];
      const hit=pickSurface({...st.options,x:source[0],y:source[1]});
      if(!hit||Math.hypot(...sub(hit.position,clonePoint.position))>.01){config.error('CLONE_SOURCE_REQUIRED');return false;}
      current=[source[0]-point.x,source[1]-point.y];
      // Aligned offset is camera-specific; after navigation recalculate from the anchor.
      const key=JSON.stringify([state,width,height]);
      if(clonePoint.cameraKey!==key){clonePoint.cameraKey=key;cloneOffset=null;}
      if(config.cloneAligned)cloneOffset??=current;
      st.screenOffset=config.cloneAligned?cloneOffset:current;
    }else{
      current=uv.map((value,i)=>Math.round((clonePoint.uv[i]-value)*st.options.res));
      if(config.cloneAligned)cloneOffset??=current;
      st.textureOffset=config.cloneAligned?cloneOffset:current;
    }
    st.sample=sampledTexture(st);
  } else {
    st.smudgeStart=uv;st.smudgeScreen=[point.x,point.y];
  }
  st.values=st.values.map((value,i)=>layerChannels[i]===config.channel?value:null);
  return true;
}

function initSmudge(st,point) {
  if(!st.smudgeStart||st.sample) return;
  const uv=pickUV({...st.options,...point});
  if(!uv) return;
  const res=st.options.res;
  const delta=st.options.view==='3d'?[st.smudgeScreen[0]-point.x,st.smudgeScreen[1]-point.y]:st.smudgeStart.map((start,i)=>(start-uv[i])*res);
  const length=Math.hypot(...delta);
  if(length<1) return;
  const distance=Math.min(length*2,st.config.settings.size*.55,24);
  const offset=delta.map(value=>Math.round(value*distance/length));
  if(st.options.view==='3d')st.screenOffset=offset;else st.textureOffset=offset;
  st.sample=sampledTexture(st);
  for(const key of st.coverage?.tiles.keys()??[]) st.coverage.dirty.add(key);
}

function sampleBrush(brush,point,options) {
  const uv=pickUV({...options,...point});
  if(!uv||uv.some(v=>v<0||v>1)) return;
  const size=PAINT_TILE,columns=resolution/size;
  const [x,y]=uv.map(v=>Math.min(resolution-1,Math.floor(v*resolution)));
  const key=Math.floor(y/size)*columns+Math.floor(x/size),index=(y%size)*size+(x%size);
  if(brush.target==='mask') {
    const mask=paintTiles.maskTile(brush.layer.id,key);
    brush.pick(typeof mask==='number'?mask:mask[index]/255);
    return;
  }
  const c=layerChannels.indexOf(brush.channel);
  const value=sampleTexture(paintTiles,layerPixels,selected,c,resolution,x,y,new Map());
  brush.pick(Array.from(value,byte=>c===0||c===6?linearToSrgb(byte/255):byte/255));
}
function bindNavigation(canvas) {
  const uv=canvas.dataset.mesh==='uv',state=viewportState;
  let drag=null,cursor=null;
  const on=(name,fn,options)=>{
    canvas.addEventListener(name,fn,options);
    cleanup.push(()=>canvas.removeEventListener(name,fn,options));
  };
  const point=(event,rect)=>({x:event.clientX-rect.left,y:event.clientY-rect.top,
    pressure:event.pointerType==='pen'?Math.max(.01,event.pressure):1});
  const hideCursor=()=>{cursor?.remove();cursor=null;};
  const showCursor=event=>{
    if(!brush?.enabled||event.altKey||(!uv&&!gpu)) return hideCursor();
    if(!cursor) {
      cursor=document.createElement('div');
      cursor.className='brush-cursor';
      canvas.parentElement.append(cursor);
    }
    const rect=canvas.getBoundingClientRect(),parent=canvas.parentElement.getBoundingClientRect();
    Object.assign(cursor.style,{width:brush.settings.size+'px',height:brush.settings.size+'px',
      left:event.clientX-parent.left+'px',top:event.clientY-parent.top+'px'});
  };

  cleanup.push(hideCursor);
  on('pointerleave',hideCursor);
  on('contextmenu',e=>e.preventDefault());
  on('wheel',e=>{
    e.preventDefault();
    if(active) return;
    const f=Math.exp(clamp(e.deltaY,-150,150)*.002);
    if(uv) state.uvZoom=clamp(state.uvZoom/f,.15,20);
    else state.distance=clamp(state.distance*f,.12,100);
    requestDraw();
  },{passive:false});
  on('pointerdown',e=>{
    if(active||drag) return;
    if(e.button===0&&!e.altKey&&brush?.enabled&&(uv||gpu)) {
      if(pending) return;
      if(resolution>MAX_PAINT_RES||(!paintTiles.slots.has(selected)&&(paintTiles.slots.size+1)*resolution**2>paintPixelBudget(resolution))) {
        brush.error('BRUSH_RESOLUTION');
        return;
      }
      if(((brush.target==='mask'?brush.layer.mask.strokes:brush.layer.strokes)?.length??0)>=MAX_STROKES) {
        brush.error('BRUSH_LIMIT');
        return;
      }
      e.preventDefault();
      canvas.focus();
      const rect=canvas.getBoundingClientRect(),{width,height}=rect;
      const size=Math.min(width,height)*.82*state.uvZoom;
      const {yaw,pitch,distance,target,ortho,isolate}=state;
      const options={mesh:meshData,slot:selected,res:resolution,view:uv?'uv':'3d',width,height,symmetry:brush.symmetry?.axis?{...brush.symmetry}:null,stencil:brush.tool==='projection'?{...brush.stencil}:null,
        state:{yaw,pitch,distance,target:target.slice(),ortho,isolate:!!soloMask||isolate},settings:{...brush.settings},brushAlpha:brush.brushAlpha,
        uvRect:{x:(width-size)/2+state.uvPan[0]*width,y:(height-size)/2+state.uvPan[1]*height,s:size}};
      if(brush.tool==='picker') {
        sampleBrush(brush,point(e,rect),options);
        return;
      }
      active={canvas,pointer:e.pointerId,config:brush,slot:selected,id:brush.layer.id,tool:['polygon','projection','clone','smudge'].includes(brush.tool)?'brush':brush.tool,
        target:brush.target,value:brush.value,polygon:{...brush.polygon},options,
        values:brush.target==='mask'?maskValues(brush.value):brushValues(brush.layer,layerChannels),
        point:event=>point(event,rect),points:[],next:0};
      if(!setupSampling(active,point(e,rect),e)) {
        active=null;
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      enqueue(active,e);
      requestDraw();
      return;
    }
    if(!uv&&!e.altKey&&e.button===0) return;
    if(![0,1,2].includes(e.button)) return;
    e.preventDefault();
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,kind:uv||e.button===1?'pan':e.button===2?'dolly':'orbit'};
  });
  on('pointermove',e=>{
    showCursor(e);
    if(active?.canvas===canvas&&active.pointer===e.pointerId&&!active.ending) {
      if(active.config.tool==='polygon') return;
      const events=e.getCoalescedEvents?.();
      for(const sample of events?.length?events:[e]) {
        if(!active) break;
        enqueue(active,sample);
      }
      requestDraw();
      return;
    }
    if(drag?.id!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    drag.x=e.clientX;drag.y=e.clientY;
    if(uv) {
      state.uvPan[0]+=dx/Math.max(1,canvas.clientWidth);
      state.uvPan[1]+=dy/Math.max(1,canvas.clientHeight);
    } else if(drag.kind==='orbit') {
      state.yaw-=dx*.009;
      state.pitch=clamp(state.pitch+dy*.009,-Math.PI/2+.001,Math.PI/2-.001);
    } else if(drag.kind==='dolly') state.distance=clamp(state.distance*Math.exp(dy*.012),.12,100);
    else {
      const cam=camera(state,canvas.width/canvas.height),f=2*state.distance*Math.tan(Math.PI/8)/Math.max(1,canvas.clientHeight);
      state.target=add(state.target,add(mul(cam.x,-dx*f),mul(cam.y,dy*f)));
    }
    requestDraw();
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture']) on(name,e=>{
    if(active?.canvas===canvas&&active.pointer===e.pointerId&&!active.ending) {
      if(name==='pointerup') {
        // Pen-up pressure is zero. Keep the final position at the last contact pressure.
        const final=active.point(e);
        if(e.pointerType==='pen') final.pressure=active.points.at(-1).pressure;
        enqueue(active,{clientX:e.clientX,clientY:e.clientY,pointerType:'pen',pressure:final.pressure});
        if(active) active.ending=true;
        requestDraw();
      } else cancelStroke();
    }
    if(drag?.id===e.pointerId) drag=null;
  });
}
