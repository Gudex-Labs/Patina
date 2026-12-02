// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {createBakeSourcePreview} from './bake-source-preview.mjs';

const words = {
  en: {
    mode: 'Advanced projection', sources: 'Projection meshes', low: 'Low (object names)', high: 'High', cage: 'Cage', choose: 'Choose…',
    clear: 'Clear', preview: 'Source geometry', match: 'Match object names', lowSuffix: 'Low suffix', highSuffix: 'High suffix',
    normal: 'Tangent Y convention', frontDistance: 'Front distance', backDistance: 'Back distance', epsilon: 'Ray epsilon',
    backface: 'Ray faces', cull: 'Front faces', allow: 'Both sides', only: 'Back faces', supersampling: 'Samples per axis',
    automatic: 'Automatic', perMap: 'Map settings', perMapInfo: 'Use global settings', rays: 'Rays', rayDistance: 'Ray distance',
    coneDegrees: 'Thickness cone (°)', width: 'Edge width (px)', padding: 'Padding (px)',
    worldNormal: 'World-space normal', tangentNormal: 'Tangent normal', position: 'Position', id: 'Material ID',
    ao: 'Ambient occlusion', curvature: 'Curvature', thickness: 'Thickness',
    sourceError: 'Could not open the projection mesh.',
    sourceStale: 'The selected source changed on disk. Select it again.',
    sourceMismatch: 'The named low mesh does not match the project mesh.',
    cageError: 'Select a high mesh and a cage with the low mesh’s topology and face order.',
    projectionError: (misses, inside, unmatched, tangent, thickness) =>
      `Missing rays ${misses}, inward cage ${inside}, unmatched names ${unmatched}, invalid tangents ${tangent}, open thickness ${thickness}.`,
  },
  ru: {
    mode: 'Расширенная проекция', sources: 'Модели для проекции', low: 'Low (имена объектов)', high: 'High', cage: 'Cage', choose: 'Выбрать…',
    clear: 'Убрать', preview: 'Геометрия проекции', match: 'Сопоставлять имена объектов', lowSuffix: 'Суффикс Low', highSuffix: 'Суффикс High',
    normal: 'Направление Y нормалей', frontDistance: 'Дальность вперёд', backDistance: 'Дальность назад', epsilon: 'Смещение луча',
    backface: 'Стороны граней', cull: 'Лицевые', allow: 'Обе стороны', only: 'Обратные', supersampling: 'Сэмплов по оси',
    automatic: 'Авто', perMap: 'Параметры карты', perMapInfo: 'Общие параметры', rays: 'Лучи', rayDistance: 'Дальность луча',
    coneDegrees: 'Конус толщины (°)', width: 'Ширина ребра (пкс)', padding: 'Отступ (пкс)',
    worldNormal: 'Мировые нормали', tangentNormal: 'Касательные нормали', position: 'Координаты', id: 'ID материала',
    ao: 'Рассеянное затенение', curvature: 'Кривизна', thickness: 'Толщина',
    sourceError: 'Не удалось открыть модель для проекции.',
    sourceStale: 'Файл проекции изменился. Выберите его снова.',
    sourceMismatch: 'Именованная low-модель не совпадает с моделью проекта.',
    cageError: 'Выберите high-модель и cage с топологией и порядком граней low-модели.',
    projectionError: (misses, inside, unmatched, tangent, thickness) =>
      `Промахи лучей ${misses}, cage внутри ${inside}, имена без пары ${unmatched}, неверные касательные ${tangent}, открытая толщина ${thickness}.`,
  },
};
const roles = ['low', 'high', 'cage'];
const commonProjection = ['frontDistance', 'backDistance', 'epsilon', 'backface', 'supersampling'];
const advancedKinds = ['tangentNormal', 'thickness'];

function values(input) {
  if (input.value === '') return undefined;
  const key = input.dataset.overrideKey ?? input.name;
  return input.type === 'number' ? input.valueAsNumber : key === 'supersampling' ? Number(input.value) : input.value;
}

function appendStyles() {
  if (document.head.querySelector('[data-advanced-bake-styles]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = './bake-advanced.css';
  link.dataset.advancedBakeStyles = '';
  document.head.append(link);
}

export function advancedBakeMessage(locale, error) {
  const text = words[locale === 'en' ? 'en' : 'ru'];
  const message = String(error?.message ?? error);
  if (message.includes('BAKE_SOURCE_CHANGED')) return text.sourceStale;
  if (message.includes('BAKE_LOW_MISMATCH')) return text.sourceMismatch;
  if (message.includes('INVALID_BAKE_CAGE')) return text.cageError;
  return null;
}

export function projectionDiagnostic(locale, detail) {
  if (detail?.missingRaySamples === undefined) return null;
  const text = words[locale === 'en' ? 'en' : 'ru'];
  return text.projectionError(detail.missingRaySamples, detail.insideCageSamples, detail.unmatchedSamples,
    detail.invalidTangentSamples, detail.openThicknessSamples);
}

export function attachAdvancedBake(form, {api, project, locale, signal, onChange, onError, previewHost}) {
  if (!api) return null;
  appendStyles();
  const text = words[locale === 'en' ? 'en' : 'ru'];
  const state = {selected: {}, pending: false, busy: false};
  const options = {signal};
  const panel = document.createElement('section');
  panel.className = 'bake-advanced';
  const numeric = (name, low, high, step = 'any') =>
    `<input name="${name}" type="number" min="${low}" max="${high}" step="${step}" placeholder="${text.automatic}">`;
  const allFaces = label =>
    `<select name="backface">${label ? `<option value="">${label}</option>` : ''}
    <option value="cull">${text.cull}</option><option value="allow">${text.allow}</option><option value="only">${text.only}</option></select>`;
  const supersampling = label =>
    `<select name="supersampling">${label ? `<option value="">${label}</option>` : ''}
    ${[1, 2, 4].map(value => `<option>${value}</option>`).join('')}</select>`;
  const row = (name, content) => `<label class="fieldrow">${text[name]} ${content}</label>`;
  const modelRow = role => `
    <div class="bake-source-row">
      <span>${text[role]}</span>
      <span data-bake-source-label="${role}"></span>
      <button class="outline" type="button" data-bake-source="${role}">${text.choose}</button>
      <button class="outline" type="button" data-bake-clear="${role}">${text.clear}</button>
    </div>`;
  panel.innerHTML = `
    <label class="fieldrow"><input type="checkbox" data-advanced-mode> ${text.mode}</label>
    <div data-advanced-controls hidden>
      <fieldset><legend>${text.sources}</legend>${roles.map(modelRow).join('')}</fieldset>
      <fieldset data-global-projection>
        <label class="fieldrow"><input type="checkbox" name="matchByName"> ${text.match}</label>
        ${row('lowSuffix', '<input name="lowSuffix" maxlength="64" type="text" value="_low">')}
        ${row('highSuffix', '<input name="highSuffix" maxlength="64" type="text" value="_high">')}
        ${row('normal', '<select name="normalConvention"><option value="opengl">OpenGL +Y</option><option value="directx">DirectX −Y</option></select>')}
        ${row('frontDistance', numeric('frontDistance', 0, 1e10))}
        ${row('backDistance', numeric('backDistance', 0, 1e10))}
        ${row('epsilon', numeric('epsilon', 1e-12, 1e6))}
        ${row('backface', allFaces())}
        ${row('supersampling', supersampling())}
      </fieldset>
      <details><summary>${text.perMap}</summary>
        <select name="bakeOverrideKind" aria-label="${text.perMap}"></select>
        <div data-map-projection>
          ${row('frontDistance', numeric('frontDistance', 0, 1e10))}
          ${row('backDistance', numeric('backDistance', 0, 1e10))}
          ${row('epsilon', numeric('epsilon', 1e-12, 1e6))}
          ${row('backface', allFaces(text.perMapInfo))}
          ${row('supersampling', supersampling(text.perMapInfo))}
          ${row('padding', numeric('padding', 0, 64, 1))}
          ${row('rays', numeric('rays', 1, 64, 1))}
          ${row('rayDistance', numeric('rayDistance', 1e-12, 1e10))}
          ${row('coneDegrees', numeric('coneDegrees', 0, 75))}
          ${row('width', numeric('width', .5, 64))}
        </div>
      </details>
    </div>`;
  form.prepend(panel);

  const checkbox = panel.querySelector('[data-advanced-mode]');
  const settingsPanel = panel.querySelector('[data-advanced-controls]');
  const global = panel.querySelector('[data-global-projection]');
  const override = panel.querySelector('[data-map-projection]');
  const overridePicker = panel.querySelector('[name="bakeOverrideKind"]');
  global.querySelector('[name="normalConvention"]').value = project.metadata.normalConvention;
  const mapList = form.querySelector('.bake-map-list');
  const extraMaps = advancedKinds.map(kind => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'map';
    input.value = kind;
    input.disabled = true;
    label.hidden = true;
    label.className = 'bake-advanced-map';
    label.append(input, document.createTextNode(text[kind]));
    mapList.append(label);
    return input;
  });
  const overrides = {};
  let activeKind = '';
  const overrideInputs = [...override.querySelectorAll('input,select')];
  for (const input of overrideInputs) {
    input.dataset.overrideKey = input.name;
    input.name = 'advancedOverride_' + input.name;
  }

  const wire = document.createElement('details');
  wire.className = 'bake-source-preview';
  wire.hidden = true;
  wire.innerHTML = `
    <summary>${text.preview}</summary>
    <div>${roles.map(role => `<label data-source-color="${role}"><input type="checkbox" data-source-visible="${role}" checked> ${text[role]}</label>`).join('')}</div>
    <canvas data-bake-geometry aria-label="${text.preview}"></canvas>`;
  previewHost.append(wire);
  const preview = createBakeSourcePreview(wire.querySelector('canvas'), project.mesh, signal);

  function applySources() {
    for (const role of roles) {
      const source = state.selected[role];
      const label = panel.querySelector(`[data-bake-source-label="${role}"]`);
      label.textContent = source ? `${source.label} · ${source.previewFaces}/${source.triangles}` : '';
      label.title = source?.label ?? '';
      preview.update(role, source);
      wire.querySelector(`[data-source-visible="${role}"]`).disabled = role !== 'low' && !source;
    }
  }

  function mapKinds() {
    return [...mapList.querySelectorAll('input[name="map"]:checked')].map(input => input.value);
  }

  function activeOverrideKeys(kind) {
    const mapKeys = [...commonProjection, 'padding'];
    if (kind === 'ao' || kind === 'thickness') mapKeys.push('rays', 'rayDistance');
    if (kind === 'thickness') mapKeys.push('coneDegrees');
    if (kind === 'curvature') mapKeys.push('width');
    return mapKeys;
  }

  function saveOverride() {
    if (!activeKind) return;
    const saved = {};
    for (const input of overrideInputs) {
      const value = values(input);
      if (!input.parentElement.hidden && value !== undefined) saved[input.dataset.overrideKey] = value;
    }
    overrides[activeKind] = saved;
  }

  function loadOverride(kind) {
    activeKind = kind;
    const keys = activeOverrideKeys(kind);
    for (const input of overrideInputs) {
      input.parentElement.hidden = !keys.includes(input.dataset.overrideKey);
      input.value = overrides[kind]?.[input.dataset.overrideKey] ?? '';
    }
  }

  function refreshOverrides() {
    const kinds = mapKinds();
    if (kinds.join() !== [...overridePicker.options].map(option => option.value).join()) {
      saveOverride();
      overridePicker.replaceChildren(...kinds.map(kind => new Option(text[kind], kind)));
      if (kinds.includes(activeKind)) overridePicker.value = activeKind;
      loadOverride(overridePicker.value);
    }
    overridePicker.disabled = !kinds.length || state.busy || state.pending || !checkbox.checked;
  }

  function controls(busy) {
    state.busy = busy;
    const enabled = checkbox.checked;
    const locked = state.pending || busy;
    checkbox.disabled = locked;
    settingsPanel.hidden = !enabled;
    wire.hidden = !enabled;
    for (const input of extraMaps) {
      input.disabled = !enabled || locked;
      input.parentElement.hidden = !enabled;
    }
    for (const input of global.querySelectorAll('input,select')) {
      input.disabled = !enabled || locked || ((input.name === 'lowSuffix' || input.name === 'highSuffix') &&
        !global.querySelector('[name="matchByName"]').checked);
    }
    for (const role of roles) {
      panel.querySelector(`[data-bake-source="${role}"]`).disabled = locked || !enabled;
      panel.querySelector(`[data-bake-clear="${role}"]`).disabled = locked || !enabled || !state.selected[role];
    }
    refreshOverrides();
    for (const input of overrideInputs) input.disabled = input.parentElement.hidden || locked || !enabled;
  }

  function collect(request) {
    saveOverride();
    const settings = {
      maps: request.maps,
      padding: request.padding,
      normalConvention: global.querySelector('[name="normalConvention"]').value,
      matchByName: global.querySelector('[name="matchByName"]').checked,
      lowSuffix: global.querySelector('[name="lowSuffix"]').value,
      highSuffix: global.querySelector('[name="highSuffix"]').value,
      mapSettings: {},
    };
    for (const key of commonProjection) {
      const value = values(global.querySelector(`[name="${key}"]`));
      if (value !== undefined) settings[key] = value;
    }
    for (const kind of request.maps) {
      const configured = {...overrides[kind]};
      if (kind === 'ao' && request.ao) {
        configured.rays ??= request.ao.rays;
        if (request.ao.maxDistance !== undefined) configured.rayDistance ??= request.ao.maxDistance;
      }
      if (kind === 'curvature' && request.curvature) configured.width ??= request.curvature.width;
      settings.mapSettings[kind] = configured;
    }
    const {documentId, revision, resolution, slots} = request;
    return {documentId, revision, mode: 'advanced', resolution, slots, settings};
  }

  async function select(role, clear) {
    if (state.pending || state.busy) return;
    state.pending = true;
    onChange();
    try {
      const request = {documentId: project.id, role};
      if (clear) {
        await api.clear(request);
        delete state.selected[role];
      } else {
        const source = await api.choose(request);
        if (source) state.selected[role] = source;
      }
      if (!signal.aborted) applySources();
    } catch (error) {
      if (!signal.aborted) onError(advancedBakeMessage(locale, error) ?? text.sourceError);
    } finally {
      state.pending = false;
      if (!signal.aborted) onChange();
    }
  }

  checkbox.addEventListener('change', () => {
    for (const input of extraMaps) {
      if (!checkbox.checked) input.dataset.restore = String(input.checked);
      input.checked = checkbox.checked && (input.dataset.restore ? input.dataset.restore === 'true' : input.value === 'tangentNormal');
    }
    onChange();
  }, options);
  overridePicker.addEventListener('change', () => {
    saveOverride();
    loadOverride(overridePicker.value);
    onChange();
  }, options);
  wire.addEventListener('toggle', () => preview.draw(), options);
  for (const role of roles) {
    panel.querySelector(`[data-bake-source="${role}"]`).addEventListener('click', () => void select(role, false), options);
    panel.querySelector(`[data-bake-clear="${role}"]`).addEventListener('click', () => void select(role, true), options);
    wire.querySelector(`[data-source-visible="${role}"]`).addEventListener('change', event => preview.toggle(role, event.target.checked), options);
  }
  void Promise.resolve(api.describe(project.id)).then(result => {
    if (signal.aborted || state.pending) return;
    state.selected = result;
    applySources();
    onChange();
  }).catch(() => {});
  return {get active() {return checkbox.checked;}, get pending() {return state.pending;}, collect, controls};
}
