// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {test} from 'node:test';import assert from 'node:assert/strict';
import {bounds,normalizePositions,camera,frameDistance,srgbToLinear,linearToSrgb,dot} from '../packages/render/math.mjs';import {radiance,cubeDirection,diffuse,specular,integrateBRDF,environmentData} from '../packages/render/environment.mjs';
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
test('render normalization preserves geometry aspect and source',()=>{const p=[100,200,300,104,200,300,100,202,300];const before=p.slice(),b=bounds(p),v=normalizePositions(p);assert.deepEqual(p,before);assert.deepEqual(b.center,[102,201,300]);near(Math.hypot(...v.slice(0,3)),1);near((v[3]-v[0])/(v[7]-v[1]),2);});
test('camera axes orthonormal, perspective and orthographic matrices finite',()=>{const s={yaw:.75,pitch:.42,distance:4,target:[1,2,3],ortho:false};const c=camera(s,1.3);near(dot(c.x,c.y),0);near(dot(c.x,c.x),1);near(dot(c.y,c.y),1);assert.equal(c.projection[11],-1);assert.equal(camera({...s,ortho:true},1.3).projection[15],1);assert.ok(c.view.every(Number.isFinite));});
test('frame distance adapts to narrow view',()=>{assert.ok(frameDistance(.5)>frameDistance(1));assert.equal(frameDistance(2),frameDistance(1));});
test('sRGB roundtrip and midgray linear conversion',()=>{near(srgbToLinear(.5),.21404114);for(const n of [0,.003,.04,.5,1])near(linearToSrgb(srgbToLinear(n)),n);});
test('HDR radiance has real values above 1; six cube face axes',()=>{assert.ok(Math.max(...radiance([-1/Math.sqrt(3.69),1.3/Math.sqrt(3.69),1/Math.sqrt(3.69)]))>5);assert.deepEqual(cubeDirection(0,0,0).map(x=>x||0),[1,0,0]);assert.deepEqual(cubeDirection(5,0,0).map(x=>x||0),[0,0,-1]);});
test('IBL integrators deterministic, finite, nonnegative',()=>{const n=[0,1,0];assert.deepEqual(diffuse(n),diffuse(n));assert.deepEqual(specular(n,0),radiance(n));for(const rough of [.1,.5,1])for(const v of [...specular(n,rough),...integrateBRDF(.3,rough)])assert.ok(Number.isFinite(v)&&v>=0);});
test('all prefiltered mip levels and LUT contain finite data',()=>{const d=environmentData();assert.deepEqual(d.levels.map(l=>l.size),[32,16,8,4,2,1]);for(const l of [...d.levels,d.irradiance]){assert.equal(l.faces.length,6);for(const p of l.faces){assert.equal(p.length,l.size*l.size*4);assert.ok(p.every(Number.isFinite));}}assert.equal(d.brdf.length,32*32*4);assert.ok(d.brdf.every(Number.isFinite));});
