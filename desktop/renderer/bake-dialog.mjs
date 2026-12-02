// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createBakedPreview, paintBakedUv} from './bake-preview.mjs';
import {advancedBakeMessage, attachAdvancedBake, projectionDiagnostic} from './bake-advanced.mjs';

const labels = {
  en: {
    title: 'Bake mesh maps', sets: 'Texture sets', maps: 'Maps', resolution: 'Resolution', padding: 'Padding (px)',
    rays: 'AO rays', distance: 'AO distance', auto: 'Automatic', curveWidth: 'Curvature width (px)',
    bake: 'Start bake', cancel: 'Cancel bake', close: 'Return to painting', ready: 'Ready',
    completed: 'Mesh maps baked', cancelling: 'Cancelling bake…', cancelled: 'Bake cancelled',
    worldNormal: 'World-space normal', position: 'World position', id: 'Material ID',
    ao: 'Ambient occlusion', curvature: 'Curvature', tangentNormal: 'Tangent normal',
    thickness: 'Thickness', projectionErrors: 'Projection errors',
    prepare: 'Preparing geometry', raster: 'Rasterizing UVs', sample: 'Sampling mesh', samples: 'Tracing projection rays',
    encode: 'Encoding maps', commit: 'Saving mesh maps',
    paddingStage: 'Padding UV islands', preview: 'Map preview', noPreview: 'Bake a map to preview it',
    rendererUnavailable: '3D preview unavailable. The UV map is still available.',
    choose: 'Select at least one texture set and map.',
    diagnostic: (covered, overlap, outside, degenerate) =>
      `Covered texels ${covered}, overlapping texels ${overlap}, faces outside 0–1 ${outside}, degenerate faces ${degenerate}.`,
    BAKE_BUDGET: 'Bake exceeds the memory or ray budget. Reduce resolution, map count, or rays.',
    BAKE_WORK_LIMIT: 'Ray testing exceeds the bake budget. Reduce the ray count or distance.',
    BAKE_STALE: 'The project changed during baking. Start a new bake.',
    BAKE_TIMEOUT: 'The bake timed out. Try a smaller bake.',
    BAKE_BUSY: 'A bake is already running.',
    INVALID_BAKE: 'Check the bake settings.',
    INVALID_BAKED_MAPS: 'The stored mesh map is damaged.',
    FILE_TOO_LARGE: 'Baked mesh maps exceed the project file limit.',
    failed: 'Could not bake mesh maps.', previewFailed: 'Could not load the mesh map.'
  },
  ru: {
    title: 'Запекание карт модели', sets: 'Наборы текстур', maps: 'Карты', resolution: 'Разрешение', padding: 'Отступ (пкс)',
    rays: 'Лучи AO', distance: 'Дальность AO', auto: 'Автоматически', curveWidth: 'Ширина кривизны (пкс)',
    bake: 'Начать запекание', cancel: 'Отменить запекание', close: 'Вернуться к рисованию', ready: 'Готово',
    completed: 'Карты модели запечены', cancelling: 'Отмена запекания…', cancelled: 'Запекание отменено',
    worldNormal: 'Мировые нормали', position: 'Мировые координаты', id: 'ID материала',
    ao: 'Рассеянное затенение', curvature: 'Кривизна', tangentNormal: 'Касательные нормали',
    thickness: 'Толщина', projectionErrors: 'Ошибки проекции',
    prepare: 'Подготовка геометрии', raster: 'Растеризация UV', sample: 'Обработка модели', samples: 'Трассировка лучей',
    encode: 'Кодирование карт', commit: 'Сохранение карт',
    paddingStage: 'Расширение UV-островов', preview: 'Предпросмотр карты', noPreview: 'Запеките карту для предпросмотра',
    rendererUnavailable: '3D-предпросмотр недоступен. UV-карта доступна.',
    choose: 'Выберите хотя бы один набор текстур и одну карту.',
    diagnostic: (covered, overlap, outside, degenerate) =>
      `Покрыто текселей ${covered}, с пересечениями ${overlap}, граней вне 0–1 ${outside}, вырожденных граней ${degenerate}.`,
    BAKE_BUDGET: 'Превышен бюджет памяти или лучей. Уменьшите разрешение, число карт или лучей.',
    BAKE_WORK_LIMIT: 'Превышен бюджет проверок лучей. Уменьшите число лучей или дальность.',
    BAKE_STALE: 'Проект изменился во время запекания. Запустите его заново.',
    BAKE_TIMEOUT: 'Истекло время запекания. Уменьшите объём задачи.',
    BAKE_BUSY: 'Запекание уже выполняется.',
    INVALID_BAKE: 'Проверьте настройки запекания.',
    INVALID_BAKED_MAPS: 'Сохранённая карта модели повреждена.',
    FILE_TOO_LARGE: 'Карты модели превысят допустимый размер файла проекта.',
    failed: 'Не удалось запечь карты модели.', previewFailed: 'Не удалось загрузить карту модели.'
  }
};
const supportedMaps = ['worldNormal', 'position', 'id', 'ao', 'curvature'];
const supportedResolutions = [128, 256, 512, 1024, 2048, 4096];

function setupStyle() {
  if (document.head.querySelector('[data-bake-styles]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = './bake.css';
  link.dataset.bakeStyles = '';
  document.head.append(link);
}

function choice(label, kind, value) {
  const field = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.name = kind;
  input.value = String(value);
  input.checked = true;
  field.append(input, document.createTextNode(label));
  return field;
}

function setOptions(select, options, preferred) {
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  if (options.some(([value]) => String(value) === String(preferred))) select.value = String(preferred);
}

export function createBakeDialog({dialog, api, locale, getProject, onCommitted}) {
  function open(initialSlot = 0) {
    const project = getProject().document;
    if (!project?.mesh || dialog.open) return false;
    setupStyle();
    const text = labels[locale() === 'en' ? 'en' : 'ru'];
    const defaultResolution = Math.min(1024, project.metadata.resolution);
    const listeners = new AbortController(), options = {signal: listeners.signal};
    let busy = false, committing = false, closed = false, record = null, selected = initialSlot, sequence = 0, preview3D = null;
    let advanced = null;
    let lastLogMarker = '', subscribeCleanup;

    dialog.classList.add('bake-dialog');
    dialog.innerHTML = `
      <div class="dialoghead" id="bake-heading">${text.title}</div>
      <div class="dialogbody">
        <form class="bake-settings" id="bake-settings">
          <label class="fieldrow">${text.resolution}<select name="resolution"></select></label>
          <label class="fieldrow">${text.padding}<input name="padding" type="number" value="8" min="0" max="64" step="1" required></label>
          <fieldset><legend>${text.sets}</legend><div class="bake-set-list"></div></fieldset>
          <fieldset class="bake-map-list"><legend>${text.maps}</legend></fieldset>
          <label class="fieldrow">${text.rays}<input name="rays" type="number" value="16" min="1" max="128" step="1" required></label>
          <label class="fieldrow">${text.distance}<input name="distance" type="number" min="0.000001" step="any" placeholder="${text.auto}"></label>
          <label class="fieldrow">${text.curveWidth}<input name="curvature" type="number" value="8" min=".5" max="64" step=".5" required></label>
        </form>
        <section class="bake-evidence" aria-label="${text.preview}">
          <div class="bake-preview-fields">
            <select name="preview-set" aria-label="${text.sets}" disabled></select>
            <select name="preview-map" aria-label="${text.maps}" disabled></select>
          </div>
          <div class="bake-previews">
            <figure><figcaption>3D</figcaption><canvas data-preview="3d" aria-label="3D"></canvas></figure>
            <figure><figcaption>UV</figcaption><canvas data-preview="uv" aria-label="UV"></canvas></figure>
          </div>
          <progress aria-label="${text.title}" value="0" max="1"></progress>
          <output class="notice" role="status">${text.ready}</output>
          <pre class="bake-log">${text.noPreview}</pre>
        </section>
      </div>
      <div class="dialogfoot">
        <button class="outline" type="button" data-bake-cancel disabled>${text.cancel}</button>
        <button class="primary" type="submit" form="bake-settings">${text.bake}</button>
        <button class="outline" type="button" data-bake-close>${text.close}</button>
      </div>`;
    dialog.setAttribute('aria-labelledby', 'bake-heading');
    const $ = selector => dialog.querySelector(selector);
    const form = $('#bake-settings'), fields = form.elements;
    const progress = $('progress'), log = $('.bake-log'), output = $('output');
    const runButton = $('button[type="submit"]'), cancelButton = $('[data-bake-cancel]'), closeButton = $('[data-bake-close]');
    const viewSlot = $('[name="preview-set"]'), viewMap = $('[name="preview-map"]');
    const canvas3d = $('[data-preview="3d"]'), canvasUv = $('[data-preview="uv"]');
    const names = project.textureSets.map(set => set.name);
    setOptions(fields.resolution, supportedResolutions.map(value => [value, `${value} × ${value}`]), defaultResolution);
    for (const set of project.textureSets) $('.bake-set-list').append(choice(set.name, 'slot', set.slot));
    for (const map of supportedMaps) $('.bake-map-list').append(choice(text[map], 'map', map));

    function report(message, error = false) {
      output.classList.toggle('error', error);
      output.textContent = message;
    }
    function appendLog(message) {
      const next = log.textContent.split('\n').filter(Boolean).slice(-23);
      next.push(message);
      log.textContent = next.join('\n');
      log.scrollTop = log.scrollHeight;
    }
    function controls() {
      for (const input of fields) input.disabled = busy;
      const enabled = name => !!form.querySelector(`input[name="map"][value="${name}"]:checked`);
      fields.rays.disabled ||= !enabled('ao');
      fields.distance.disabled ||= !enabled('ao');
      fields.curvature.disabled ||= !enabled('curvature');
      advanced?.controls(busy);
      runButton.disabled = busy || !!advanced?.pending;
      closeButton.disabled = busy;
      cancelButton.disabled = !busy || committing;
      viewSlot.disabled = !record;
      viewMap.disabled = !record;
    }
    async function previewMap() {
      if (!record || !viewMap.value) return;
      const request = ++sequence;
      try {
        const data = await api.preview({documentId: project.id, bakeHash: record.bakeHash, slot: Number(viewSlot.value), map: viewMap.value});
        if (closed || request !== sequence) return;
        paintBakedUv(canvasUv, data);
        if (preview3D === null) preview3D = createBakedPreview(canvas3d, project.mesh, () => appendLog(text.rendererUnavailable)) ?? false;
        preview3D?.setMap?.(data);
        const detail = record.sets.find(set => set.slot === data.slot)?.diagnostics;
        if (detail) {
          appendLog(text.diagnostic(detail.coveredTexels ?? 0, detail.overlapTexels ?? 0, detail.outside ?? 0, detail.degenerate ?? 0));
          const projection = projectionDiagnostic(locale(), detail);
          if (projection) appendLog(projection);
        }
      } catch {
        if (!closed && request === sequence) appendLog(text.previewFailed);
      }
    }
    function previewChoices() {
      const retained = viewMap.value;
      setOptions(viewSlot, record.sets.map(set => [set.slot, names[set.slot] ?? String(set.slot)]), selected);
      selected = Number(viewSlot.value);
      const set = record.sets.find(set => set.slot === selected);
      setOptions(viewMap, set.maps.map(map => [map, text[map] ?? map]), retained);
      controls();
      void previewMap();
    }
    function update(event) {
      if (closed || !busy || event.documentId !== project.id) return;
      const label = event.phase === 'padding' ? text.paddingStage : text[event.phase];
      if (!label) return;
      if (event.phase === 'commit') {
        committing = true;
        controls();
      }
      const total = event.total ?? event.passes, finished = event.finished ?? event.done ?? event.pass;
      if (Number.isFinite(total) && Number.isFinite(finished) && total > 0) {
        progress.max = total;
        progress.value = finished;
      } else progress.removeAttribute('value');
      const marker = `${event.phase}:${event.slot ?? ''}:${Math.floor((finished ?? 0) / (total ?? 1) * 5)}`;
      const line = total ? `${label} ${finished} / ${total}` : label;
      report(line);
      if (marker !== lastLogMarker) {
        lastLogMarker = marker;
        appendLog(line);
      }
    }
    async function cancel() {
      if (!busy || committing || cancelButton.disabled) return;
      cancelButton.disabled = true;
      report(text.cancelling);
      try { await api.cancel(); }
      catch { if (!closed && busy && !committing) cancelButton.disabled = false; }
    }
    async function launch(event) {
      event.preventDefault();
      if (busy || advanced?.pending) return;
      const slots = [...form.querySelectorAll('input[name="slot"]:checked')].map(input => Number(input.value));
      const maps = [...form.querySelectorAll('input[name="map"]:checked')].map(input => input.value);
      if (!slots.length || !maps.length) return report(text.choose, true);
      const state = getProject();
      if (state.document?.id !== project.id) return report(text.BAKE_STALE, true);
      const ao = {rays: fields.rays.valueAsNumber};
      if (fields.distance.value) ao.maxDistance = fields.distance.valueAsNumber;
      const request = {
        documentId: project.id, revision: state.revision, resolution: Number(fields.resolution.value),
        padding: fields.padding.valueAsNumber, slots, maps
      };
      if (maps.includes('ao')) request.ao = ao;
      if (maps.includes('curvature')) request.curvature = {width: fields.curvature.valueAsNumber};
      busy = true;
      committing = false;
      lastLogMarker = '';
      log.textContent = '';
      progress.removeAttribute('value');
      controls();
      report(text.raster);
      try {
        record = await api.start(advanced?.active ? advanced.collect(request) : request);
        if (closed) return;
        progress.max = progress.value = 1;
        report(text.completed);
        previewChoices();
        onCommitted?.(record);
      } catch (error) {
        if (closed) return;
        const code = String(error?.message).match(/BAKE_[A-Z_]+|INVALID_BAKE(?:D_MAPS)?|FILE_TOO_LARGE/)?.[0];
        report(code === 'BAKE_CANCELLED' ? text.cancelled : advancedBakeMessage(locale(), error) ?? text[code] ?? text.failed,
          code !== 'BAKE_CANCELLED');
        progress.max = 1;
        progress.value = 0;
      } finally {
        busy = false;
        committing = false;
        if (!closed) controls();
      }
    }
    form.addEventListener('submit', launch, options);
    form.addEventListener('change', controls, options);
    viewSlot.addEventListener('change', () => {selected = Number(viewSlot.value); previewChoices();}, options);
    viewMap.addEventListener('change', previewMap, options);
    cancelButton.addEventListener('click', cancel, options);
    closeButton.addEventListener('click', () => dialog.close(), options);
    dialog.addEventListener('cancel', event => {
      if (!busy) return;
      event.preventDefault();
      void cancel();
    }, options);
    dialog.addEventListener('close', () => {
      closed = true;
      listeners.abort();
      subscribeCleanup?.();
      preview3D?.dispose?.();
      dialog.classList.remove('bake-dialog');
      dialog.removeAttribute('aria-labelledby');
    }, {...options, once: true});
    advanced = attachAdvancedBake(form, {api: api.advanced, project, locale: locale(), signal: listeners.signal,
      onChange: controls, onError: message => report(message, true), previewHost: $('.bake-evidence')});
    subscribeCleanup = api.subscribe?.(update);
    controls();
    dialog.showModal();
    void Promise.resolve(api.describe(project.id)).then(value => {
      if (!closed && !busy && value) {
        record = value;
        previewChoices();
      }
    }).catch(() => {if (!closed && !busy) appendLog(text.previewFailed);});
    return true;
  }

  return {open};
}
