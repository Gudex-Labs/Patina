# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Linux-only EGL/GLES3 shader and draw smoke test, not a WebGL/Electron test."""
import ctypes as C, os, re, json, subprocess, math
from pathlib import Path
from PIL import Image
os.environ.setdefault('EGL_PLATFORM','surfaceless');os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE','1')
root=Path(__file__).resolve().parents[1]
E=C.CDLL('libEGL.so.1');G=C.CDLL('libGL.so.1');I=C.c_int;U=C.c_uint;P=C.c_void_p;F=C.c_float;B=C.c_ubyte

def fn(lib,n,r,*a):
 f=getattr(lib,n);f.restype=r;f.argtypes=list(a);return f
getdisplay=fn(E,'eglGetDisplay',P,P);init=fn(E,'eglInitialize',U,P,C.POINTER(I),C.POINTER(I));bind=fn(E,'eglBindAPI',U,U);choose=fn(E,'eglChooseConfig',U,P,C.POINTER(I),C.POINTER(P),I,C.POINTER(I));create=fn(E,'eglCreateContext',P,P,P,P,C.POINTER(I));surface=fn(E,'eglCreatePbufferSurface',P,P,P,C.POINTER(I));current=fn(E,'eglMakeCurrent',U,P,P,P,P)
d=getdisplay(None);a=I();b=I();assert init(d,C.byref(a),C.byref(b));assert bind(0x30A0)
def ints(*v):return (I*len(v))(*v)
cfg=P();n=I();assert choose(d,ints(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3025,24,0x3038),C.byref(cfg),1,C.byref(n)) and n.value
ctx=create(d,cfg,None,ints(0x3098,3,0x3038));w=h=512;surf=surface(d,cfg,ints(0x3057,w,0x3056,h,0x3038));assert ctx and surf and current(d,surf,surf,ctx)
g=lambda n,r,*args:fn(G,n,r,*args)
print('GLES renderer:',g('glGetString',C.c_char_p,U)(0x1F01).decode(),flush=True)
source=(root/'packages/render/viewport.mjs').read_text();vertex,frag=re.findall(r'const (?:vertex|fragment)=`([^`]+)`;',source)
create_shader=g('glCreateShader',U,U);shader_source=g('glShaderSource',None,U,I,C.POINTER(C.c_char_p),C.POINTER(I));compile_shader=g('glCompileShader',None,U);get_shader=g('glGetShaderiv',None,U,U,C.POINTER(I));shader_log=g('glGetShaderInfoLog',None,U,I,C.POINTER(I),P)
def shader(kind,src):
 s=create_shader(kind);p=C.c_char_p(src.encode());shader_source(s,1,C.byref(p),None);compile_shader(s);ok=I();get_shader(s,0x8B81,C.byref(ok));log=C.create_string_buffer(8192);shader_log(s,len(log),None,log);assert ok.value,log.value.decode();return s
v=shader(0x8B31,vertex);f=shader(0x8B30,frag);program=g('glCreateProgram',U)();attach=g('glAttachShader',None,U,U);attach(program,v);attach(program,f);g('glLinkProgram',None,U)(program);ok=I();g('glGetProgramiv',None,U,U,C.POINTER(I))(program,0x8B82,C.byref(ok));log=C.create_string_buffer(8192);g('glGetProgramInfoLog',None,U,I,C.POINTER(I),P)(program,len(log),None,log);assert ok.value,log.value.decode();g('glUseProgram',None,U)(program)
# Load actual importer, normalization, camera and environment generation from project modules.
js="""import {importMesh} from './packages/mesh/import.mjs';import {normalizePositions,camera} from './packages/render/math.mjs';import {environmentData} from './packages/render/environment.mjs';const {mesh}=await importMesh('assets/starter/mesh/two-material-cube.obj');const s={yaw:.75,pitch:.42,distance:3.3,target:[0,0,0],ortho:false};console.log(JSON.stringify({mesh,positions:Array.from(normalizePositions(mesh.positions)),camera:camera(s,1),env:environmentData()},(k,v)=>ArrayBuffer.isView(v)?Array.from(v):v))"""
data=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],cwd=root,text=True));mesh=data['mesh'];c=data['camera'];env=data['env']
def floats(a):return (F*len(a))(*a)
def new(name):n=U();g(name,None,I,C.POINTER(U))(1,C.byref(n));return n.value
vao=new('glGenVertexArrays');g('glBindVertexArray',None,U)(vao);bindbuf=g('glBindBuffer',None,U,U);bufdata=g('glBufferData',None,U,C.c_ssize_t,P,U);attrib=g('glVertexAttribPointer',None,U,I,U,B,I,P);enable=g('glEnableVertexAttribArray',None,U)
slots=[s for s in mesh['triangleSlots'] for _ in range(3)];bary=[v for _ in mesh['triangleSlots'] for v in [1,0,0,0,1,0,0,0,1]]
for i,(values,size) in enumerate([(data['positions'],3),(mesh['normals'],3),(mesh['uvs'],2),(slots,1),(bary,3)]):
 buf=new('glGenBuffers');bindbuf(0x8892,buf);a=floats(values);bufdata(0x8892,C.sizeof(a),a,0x88E4);enable(i);attrib(i,size,0x1406,0,0,None)
loc=g('glGetUniformLocation',I,U,C.c_char_p);u=lambda k:loc(program,k.encode());ui=g('glUniform1i',None,I,I);uf=g('glUniform1f',None,I,F);u3=g('glUniform3fv',None,I,I,P);mat=g('glUniformMatrix4fv',None,I,I,B,P)
for k in ['view','projection']:mat(u(k),1,0,floats(c[k]))
u3(u('eye'),1,floats(c['eye']));u3(u('cameraDir'),1,floats(c['eye']));u3(u('base'),1,floats([.448,.448,.477]));uf(u('rough'),.42);uf(u('metal'),.15);uf(u('rotation'),0);uf(u('exposure'),0)
for k,v in [('selected',0),('wire',0),('isolate',0),('ortho',0)]:ui(u(k),v)
bindt=g('glBindTexture',None,U,U);active=g('glActiveTexture',None,U);param=g('glTexParameteri',None,U,U,I);image=g('glTexImage2D',None,U,I,I,I,I,I,U,U,P)
def tex(unit,target,k,levels):
 t=new('glGenTextures');active(0x84C0+unit);bindt(target,t);ui(u(k),unit)
 for i,l in enumerate(levels):
  for j,values in enumerate(l['faces']):image(0x8515+j if target==0x8513 else target,i,0x881A,l['size'],l['size'],0,0x1908,0x1406,floats(values))
 for name,value in [(0x2801,0x2703 if len(levels)>1 else 0x2601),(0x2800,0x2601),(0x2802,0x812F),(0x2803,0x812F),(0x813D,len(levels)-1)]:param(target,name,value)
 if target==0x8513:param(target,0x8072,0x812F)
tex(0,0x8513,'specularMap',env['levels']);tex(1,0x8513,'irradianceMap',[env['irradiance']]);tex(2,0x0DE1,'brdfMap',[{'size':env['size'],'faces':[env['brdf']]}]);ui(u('layerAtlas'),3);ui(u('spatialMaps'),4);ui(u('spatialEnabled'),0);active(0x84C4);spatial_tex=new('glGenTextures');bindt(0x8C1A,spatial_tex);image3=g('glTexImage3D',None,U,I,I,I,I,I,I,U,U,P);image3(0x8C1A,0,0x8058,1,1,1,0,0x1908,0x1401,None);param(0x8C1A,0x2801,0x2601);param(0x8C1A,0x2800,0x2601);ui(u('layered'),0);ui(u('directX'),0);err=g('glGetError',U);assert err()==0
viewport=g('glViewport',None,I,I,I,I);viewport(0,0,w,h);g('glEnable',None,U)(0x0B71);g('glClearColor',None,F,F,F,F)(.095,.095,.105,1);clear=g('glClear',None,U);draw=g('glDrawArrays',None,U,I,I);read=g('glReadPixels',None,I,I,I,I,U,U,P)
def render(mode):
 ui(u('mode'),mode);clear(0x4000|0x100);draw(4,0,len(slots));p=(B*(w*h*4))();read(0,0,w,h,0x1908,0x1401,p);assert err()==0;return Image.frombytes('RGBA',(w,h),bytes(p)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
material=render(0);assert len(material.getcolors(w*h))>10;rough=render(2);checker=render(9);assert material.tobytes()!=rough.tobytes()!=checker.tobytes();assert rough.getpixel((256,256))[:3] in [(107,107,107),(108,108,108)];assert len(checker.getcolors(w*h))>=3
uf(u('exposure'),2);bright=render(0);assert sum(bright.getpixel((256,256))[:3])>sum(material.getpixel((256,256))[:3]);uf(u('exposure'),0);uf(u('metal'),1);uf(u('rough'),.15);metallic=render(0);assert metallic.tobytes()!=material.tobytes();ui(u('isolate'),1);solo=render(9);assert solo.tobytes()!=checker.tobytes();ui(u('isolate'),0);ui(u('wire'),1);assert render(9).tobytes()!=checker.tobytes();material.save(root/'screenshots/04-shader-egl-material.png');checker.save(root/'screenshots/04-shader-egl-checker.png');print('PASS: original GLSL ES 3 shaders compile/link, actual fixture draw, material/roughness/checker pixels, exposure, metal, solo and wire, GL_NO_ERROR. Software GLES, not WebGL/Electron.')
# Execute the actual layer GLSL with the operation stream generated by the production JS.
comp=(root/'packages/paint-engine/compositor.mjs').read_text();cv,cf=re.findall(r'export const comp(?:Vertex|Fragment)=`([^`]+)`;',comp);cp=g('glCreateProgram',U)();attach(cp,shader(0x8B31,cv));attach(cp,shader(0x8B30,cf));g('glLinkProgram',None,U)(cp);g('glGetProgramiv',None,U,U,C.POINTER(I))(cp,0x8B82,C.byref(ok));g('glGetProgramInfoLog',None,U,I,C.POINTER(I),P)(cp,len(log),None,log);assert ok.value,log.value.decode()
js2="""import {makeLayer} from './packages/document/layers.mjs';import {operations,initialAtlas,compositeCPU} from './packages/paint-engine/compositor.mjs';const a=makeLayer('fill','Copper','a'),b=makeLayer('fill','Coating','b'),c=makeLayer('fill','Overlay','c'),group=makeLayer('group','Group','g');a.channels.baseColor.value=[.9,.35,.15];a.channels.metallic.value=[.85,.85,.85];a.channels.roughness.value=[.3,.3,.3];b.channels.baseColor.value=[.1,.4,.7];c.channels.baseColor.value=[.4,.8,.2];c.channels.baseColor.blend='multiply';c.channels.baseColor.opacity=.6;c.channels.roughness.enabled=false;group.children=[c];group.channels.baseColor.opacity=.8;const s=[[group,a],[b]];console.log(JSON.stringify({initial:Array.from(initialAtlas(s)),expected:Array.from(compositeCPU(s)),ops:operations(s)}));"""
layer=json.loads(subprocess.check_output(['node','--input-type=module','-e',js2],cwd=root,text=True));cu=lambda k:loc(cp,k.encode());use=g('glUseProgram',None,U);use(cp);g('glBindVertexArray',None,U)(new('glGenVertexArrays'));g('glDisable',None,U)(0x0B71);g('glDisable',None,U)(0x0BD0);g('glDisable',None,U)(0x0BE2);active(0x84C3);ts=[new('glGenTextures'),new('glGenTextures')];initial=(B*len(layer['initial']))(*layer['initial']);
for i,t in enumerate(ts):
 bindt(0x0DE1,t);image(0x0DE1,0,0x8058,9,2,0,0x1908,0x1401,initial if i==0 else None)
 for k in [0x2801,0x2800]:param(0x0DE1,k,0x2600)
fbo=new('glGenFramebuffers');fb=g('glBindFramebuffer',None,U,U);fb(0x8D40,fbo);attachtex=g('glFramebufferTexture2D',None,U,U,U,U,I);viewport(0,0,9,2);ui(cu('previous'),3);src=0
for op in layer['ops']:
 dest=1-src;attachtex(0x8D40,0x8CE0,0x0DE1,ts[dest],0);assert g('glCheckFramebufferStatus',U,U)(0x8D40)==0x8CD5;bindt(0x0DE1,ts[src]);ui(cu('slot'),op['slot']);u3(cu('values[0]'),8,floats(sum(op['values'],[])));g('glUniform1fv',None,I,I,P)(cu('alpha[0]'),8,floats(op['alpha']));g('glUniform1iv',None,I,I,P)(cu('modes[0]'),8,ints(*op['mode']));draw(4,0,3);src=dest
out=(B*72)();read(0,0,9,2,0x1908,0x1401,out);assert err()==0;assert max(abs(a-b) for a,b in zip(out,layer['expected']))<=1,(list(out),layer['expected'])
fb(0x8D40,0);use(program);g('glBindVertexArray',None,U)(vao);bindt(0x0DE1,ts[src]);ui(u('layerAtlas'),3);ui(u('layered'),1);ui(u('wire'),0);ui(u('isolate'),0);viewport(0,0,w,h);g('glEnable',None,U)(0x0B71);colored=render(1);pixels=colored.getcolors(w*h);assert len(pixels)>=3;assert colored.tobytes()!=render(2).tobytes();colored.save(root/'screenshots/05-layer-egl-basecolor.png');render(0).save(root/'screenshots/05-layer-egl-material.png');print('PASS: GPU compositor GLSL ping-pong 8 channels x 2 sets, CPU reference within 1 byte; viewport samples actual output atlas. Software GLES, not Electron.')
# Spatial compositor: actual brush mask generated by production code, GPU compared with CPU.
sp=(root/'packages/paint-engine/spatial.mjs').read_text();sf=re.search(r'export const spatialFragment=`([^`]+)`;',sp).group(1);spg=g('glCreateProgram',U)();attach(spg,shader(0x8B31,cv));attach(spg,shader(0x8B30,sf));g('glLinkProgram',None,U)(spg);g('glGetProgramiv',None,U,U,C.POINTER(I))(spg,0x8B82,C.byref(ok));g('glGetProgramInfoLog',None,U,I,C.POINTER(I),P)(spg,len(log),None,log);assert ok.value,log.value.decode()
js3="""import {makeLayer} from './packages/document/layers.mjs';import {strokeMask} from './packages/paint-engine/brush.mjs';import {paintSource,initialSpatial,compositeSpatial} from './packages/paint-engine/spatial.mjs';const r=256,l=makeLayer('paint','Paint','x');l.strokes=[{tool:'brush',values:[[1,.08,.04],null,null,null,null,null,null,null],runs:strokeMask({slot:0,view:'uv',res:r,width:r,height:r,uvRect:{x:0,y:0,s:r},points:[{x:30,y:200,pressure:1},{x:225,y:45,pressure:1}],settings:{size:38,flow:.7,hardness:.65,spacing:.2,opacity:.8}})}];l.channels.baseColor.opacity=.85;console.log(JSON.stringify({initial:Array.from(initialSpatial(0,r)),source:Array.from(paintSource(l,0,r)),expected:Array.from(compositeSpatial([l],0,r))}));"""
sdata=json.loads(subprocess.check_output(['node','--input-type=module','-e',js3],cwd=root,text=True));r=256;use(spg);su=lambda k:loc(spg,k.encode());g('glBindVertexArray',None,U)(new('glGenVertexArrays'));g('glDisable',None,U)(0x0B71);g('glDisable',None,U)(0x0BD0);g('glDisable',None,U)(0x0BE2);st=[new('glGenTextures') for _ in range(3)]
for i,t in enumerate(st):
 active(0x84C5+(i==2));bindt(0x0DE1,t);raw=sdata['initial'] if i==0 else sdata['source'] if i==2 else None;image(0x0DE1,0,0x8058,r,r,0,0x1908,0x1401,(B*len(raw))(*raw) if raw is not None else None);param(0x0DE1,0x2801,0x2600);param(0x0DE1,0x2800,0x2600)
fb(0x8D40,fbo);attachtex(0x8D40,0x8CE0,0x0DE1,st[1],0);assert g('glCheckFramebufferStatus',U,U)(0x8D40)==0x8CD5;active(0x84C5);bindt(0x0DE1,st[0]);ui(su('previous'),5);ui(su('sourceMap'),6);ui(su('painted'),1);ui(su('channel'),0);ui(su('mode'),0);uf(su('alpha'),.85);viewport(0,0,r,r);draw(4,0,3);out=(B*(r*r*4))();read(0,0,r,r,0x1908,0x1401,out);assert err()==0;delta=max(abs(a-b) for a,b in zip(out,sdata['expected']));assert delta<=1,delta
Image.frombytes('RGBA',(r,r),bytes(out)).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(root/'screenshots/06-spatial-egl-map.png')
# Copy the composited map into array layer 0; fill the remaining seven layers with defaults.
active(0x84C4);bindt(0x8C1A,spatial_tex);image3(0x8C1A,0,0x8058,r,r,8,0,0x1908,0x1401,None);g('glCopyTexSubImage3D',None,U,I,I,I,I,I,I,I,I)(0x8C1A,0,0,0,0,0,0,r,r);sub3=g('glTexSubImage3D',None,U,I,I,I,I,I,I,I,U,U,P)
for i,v in enumerate([[128,128,128],[0,0,0],[128,128,255],[0,0,0],[255,255,255],[0,0,0],[255,255,255]],1):
 raw=bytes(v+[255])*(r*r);sub3(0x8C1A,0,0,0,i,r,r,1,0x1908,0x1401,(B*len(raw)).from_buffer_copy(raw))
fb(0x8D40,0);use(program);g('glBindVertexArray',None,U)(vao);active(0x84C3);bindt(0x0DE1,ts[src]);ui(u('layerAtlas'),3);ui(u('layered'),1);ui(u('spatialEnabled'),1);ui(u('spatialMaps'),4);g('glUniform1iv',None,I,I,P)(u('paintedSlots[0]'),128,ints(0,*([-1]*127)));viewport(0,0,w,h);g('glEnable',None,U)(0x0B71);painted=render(1);assert painted.tobytes()!=colored.tobytes();assert any(rr>gg*1.5 and rr>bb*1.5 for rr,gg,bb,aa in painted.getdata());painted.save(root/'screenshots/06-brush-egl-basecolor.png');render(0).save(root/'screenshots/06-brush-egl-material.png');print('PASS: spatial GLSL blend, CPU tolerance <=1 byte, copy to texture array, PBR viewport samples painted maps (software GLES).')
