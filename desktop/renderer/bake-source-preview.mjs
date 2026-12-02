// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {bounds, clamp} from '../../packages/render/math.mjs';

const colors = {low: '#c7c9d0', high: '#87c4ac', cage: '#deac77'};
const roles = ['cage', 'high', 'low'];

function sampleTriangles(positions, cap) {
  const count = positions.length / 9;
  const samples = Math.min(cap, count);
  const result = new Float32Array(samples * 9);
  for (let index = 0; index < samples; index++) {
    const start = Math.floor(index * count / samples) * 9;
    result.set(positions.slice(start, start + 9), index * 9);
  }
  return result;
}

// Renders all three source meshes in the same low-poly coordinate space.
export function createBakeSourcePreview(canvas, canonicalLow, signal) {
  const context = canvas.getContext('2d');
  const {center, radius} = bounds(canonicalLow.positions);
  const sources = {low: sampleTriangles(canonicalLow.positions, 1800)};
  const visible = {low: true, high: true, cage: true};
  let yaw = .35, pitch = -.32, zoom = 1, drag = null;

  function draw() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const width = canvas.width, height = canvas.height, eye = [width / 2, height / 2];
    const fit = Math.min(width, height) / radius * .41 * zoom;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch), sinX = Math.sin(pitch);
    function project(points, offset) {
      const x = points[offset] - center[0], y = points[offset + 1] - center[1], z = points[offset + 2] - center[2];
      const across = x * cosY + z * sinY;
      const depth = z * cosY - x * sinY;
      const up = y * cosX - depth * sinX;
      return [eye[0] + across * fit, eye[1] - up * fit];
    }

    context.clearRect(0, 0, width, height);
    context.lineWidth = dpr;
    for (const role of roles) {
      const positions = sources[role];
      if (!positions || !visible[role]) continue;
      context.strokeStyle = colors[role];
      context.globalAlpha = role === 'low' ? .85 : .66;
      context.beginPath();
      for (let i = 0; i < positions.length; i += 9) {
        context.moveTo(...project(positions, i));
        context.lineTo(...project(positions, i + 3));
        context.lineTo(...project(positions, i + 6));
        context.closePath();
      }
      context.stroke();
    }
    context.globalAlpha = 1;
  }

  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  signal.addEventListener('abort', () => observer.disconnect(), {once: true});
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
    canvas.setPointerCapture(event.pointerId);
  }, {signal});
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    yaw += (event.clientX - drag.x) * .01;
    pitch = clamp(pitch - (event.clientY - drag.y) * .01, -1.5, 1.5);
    drag.x = event.clientX;
    drag.y = event.clientY;
    draw();
  }, {signal});
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {if (drag?.id === event.pointerId) drag = null;}, {signal});
  }
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    zoom = clamp(zoom * Math.exp(-clamp(event.deltaY, -150, 150) * .002), .25, 4);
    draw();
  }, {signal, passive: false});

  return {
    update(role, preview) {
      if (role === 'low') return;
      sources[role] = preview?.positions;
      draw();
    },
    toggle(role, show) {
      visible[role] = show;
      draw();
    },
    draw,
  };
}
