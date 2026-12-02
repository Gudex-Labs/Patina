// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {camera, clamp, frameDistance, normalizePositions} from '../../packages/render/math.mjs';

const vertexSource = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec2 uv;
uniform mat4 view, projection;
out vec2 texCoord;
void main() {
  texCoord = uv;
  gl_Position = projection * view * vec4(position, 1.);
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D baked;
in vec2 texCoord;
out vec4 color;
void main() {
  vec4 pixel = texture(baked, texCoord);
  color = vec4(mix(vec3(.12), pixel.rgb, pixel.a), 1.);
}`;

function compile(gl, type, source) {
  const object = gl.createShader(type);
  gl.shaderSource(object, source);
  gl.compileShader(object);
  if (gl.getShaderParameter(object, gl.COMPILE_STATUS)) return object;
  const message = gl.getShaderInfoLog(object);
  gl.deleteShader(object);
  throw Error(message);
}

function programFor(gl) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  let fragment;
  try {
    fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(message);
  } finally {
    gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
  }
}

export function paintBakedUv(canvas, {resolution, pixels}) {
  canvas.width = resolution;
  canvas.height = resolution;
  const context = canvas.getContext('2d');
  const image = context.createImageData(resolution, resolution);
  const row = resolution * 4;
  for (let y = 0; y < resolution; y++) {
    image.data.set(pixels.subarray(y * row, (y + 1) * row), (resolution - 1 - y) * row);
  }
  context.putImageData(image, 0, 0);
}

export function createBakedPreview(canvas, mesh, onUnavailable) {
  const gl = canvas.getContext('webgl2', {alpha: false, antialias: true});
  if (!gl) {
    onUnavailable?.();
    return null;
  }
  let program;
  try {
    program = programFor(gl);
  } catch {
    onUnavailable?.();
    return null;
  }
  const buffer = gl.createBuffer(), vao = gl.createVertexArray(), texture = gl.createTexture();
  const viewUniform = gl.getUniformLocation(program, 'view');
  const projectionUniform = gl.getUniformLocation(program, 'projection');
  const textureUniform = gl.getUniformLocation(program, 'baked');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  gl.bindVertexArray(null);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  for (const name of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
  gl.clearColor(.1, .1, .11, 1);

  const positions = normalizePositions(mesh.positions);
  const state = {yaw: .7, pitch: .42, distance: 4, target: [0, 0, 0], ortho: false};
  const listeners = new AbortController();
  let currentSlot = -1, vertices = 0, frame = 0, drag = null;
  function draw() {
    frame = 0;
    if (gl.isContextLost()) return;
    const rect = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr)), height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      state.distance = frameDistance(width / height);
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!vertices) return;
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const {view, projection} = camera(state, width / height);
    gl.uniformMatrix4fv(viewUniform, false, view);
    gl.uniformMatrix4fv(projectionUniform, false, projection);
    gl.uniform1i(textureUniform, 0);
    gl.drawArrays(gl.TRIANGLES, 0, vertices);
  }
  const invalidate = () => {if (!frame) frame = requestAnimationFrame(draw);};
  const observer = new ResizeObserver(invalidate);
  observer.observe(canvas);
  const options = {signal: listeners.signal};
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  }, options);
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    state.yaw -= (event.clientX - drag.x) * .008;
    state.pitch = clamp(state.pitch + (event.clientY - drag.y) * .008, -1.55, 1.55);
    drag.x = event.clientX;
    drag.y = event.clientY;
    invalidate();
  }, options);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, event => {if (drag?.id === event.pointerId) drag = null;}, options);
  }
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    state.distance = clamp(state.distance * Math.exp(clamp(event.deltaY, -100, 100) * .003), .8, 24);
    invalidate();
  }, {...options, passive: false});
  canvas.addEventListener('webglcontextlost', () => onUnavailable?.(), options);

  function setMap({resolution, pixels, slot}) {
    if (gl.isContextLost()) return;
    if (slot !== currentSlot) {
      const count = mesh.triangleSlots.reduce((total, value) => total + (value === slot ? 3 : 0), 0);
      const data = new Float32Array(count * 5);
      let offset = 0;
      for (let face = 0; face < mesh.triangleSlots.length; face++) {
        if (mesh.triangleSlots[face] !== slot) continue;
        for (let v = 0; v < 3; v++) {
          const p = face * 9 + v * 3, uv = face * 6 + v * 2;
          data[offset++] = positions[p];
          data[offset++] = positions[p + 1];
          data[offset++] = positions[p + 2];
          data[offset++] = mesh.uvs[uv];
          data[offset++] = mesh.uvs[uv + 1];
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      vertices = count;
      currentSlot = slot;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, resolution, resolution, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    invalidate();
  }

  function dispose() {
    listeners.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    if (gl.isContextLost()) return;
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  return {setMap, dispose};
}
