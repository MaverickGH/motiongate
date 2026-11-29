'use strict';

const $ = (id) => document.getElementById(id);
const video = $('preview');
const source = $('source');
const sides = {left: 'слева', top: 'сверху', right: 'справа', bottom: 'снизу'};
let project;
let current;
let time = 0;
let profile = 'reels';
let sourceMode = false;
let busy = false;
let allIssues = null;

function message(text, error = false) {
  $('status').textContent = text;
  $('status').dataset.error = error;
}

function clock(seconds) {
  const min = String(Math.floor(seconds / 60)).padStart(2, '0');
  return min + ':' + (seconds % 60).toFixed(2).padStart(5, '0');
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-MotionGate-Token': project.token},
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function setBusy(value) {
  busy = value;
  for (const button of document.querySelectorAll('#play, #checkAll, #seek, #cue, #layer, #sourceMode, .apply')) button.disabled = value;
}

async function run(work) {
  if (busy) return;
  setBusy(true);
  try {
    await work();
  } catch (error) {
    message(error.message, true);
  } finally {
    setBusy(false);
  }
}

function activeItems() {
  if (!current) return [];
  const index = Math.max(0, Math.floor((time - current.start) * project.fps + 0.000001));
  return current.report.frames[Math.min(index, current.count - 1)] || [];
}

function option(value, label) {
  return new Option(label, value);
}

function syncCues(preserve) {
  const active = project.captions.findIndex((cue) => cue.start <= time && time < cue.end);
  const chosen = preserve ? $('cue').value : (active < 0 ? '' : String(active));
  $('cue').replaceChildren(option('', 'Выберите реплику'), ...project.captions.map((cue, index) =>
    option(index, `${clock(cue.start)}  ${cue.text}`)));
  $('cue').value = chosen;
  cueFields();
}

function cueFields() {
  const value = $('cue').value;
  const cue = value === '' ? null : project.captions[Number(value)];
  $('caption').hidden = !cue;
  if (!cue) return;
  $('words').replaceChildren(...cue.words.map((word, index) => inputField(`Слово ${index + 1}`, word.text, 'text')));
  $('captionSize').value = cue.size ?? '';
  $('captionBottom').value = cue.bottom ?? '';
}

function activeLayers() {
  const options = [];
  const items = new Set(activeItems().map((item) => item.id));
  if (items.has('source-crop')) options.push(option('source-crop', 'Кроп исходника · этот фрагмент'));
  project.timeline.effects.forEach((effect, index) => {
    if (effect.start > time || time >= effect.end) return;
    if (effect.type === 'panel' && items.has(`panel:${index}`)) {
      options.push(option(`panel:${index}`, effect.title || 'Плашка'));
    }
    if (effect.variant === 'presenter-stage') {
      for (const layer of effect.layers) {
        const key = `layer:${index}:${layer.id}`;
        if (items.has(key)) options.push(option(key, layer.kind === 'presenter' ? 'Кроп ведущего' : layer.text || layer.id));
      }
    }
  });
  return options;
}

function syncLayers(resetForm) {
  const selected = $('layer').value;
  const options = activeLayers();
  const newValue = options.some((entry) => entry.value === selected) ? selected : '';
  const keys = [...$('layer').options].slice(1).map((entry) => entry.value).join('|');
  if (resetForm || newValue !== selected || keys !== options.map((entry) => entry.value).join('|')) {
    $('layer').replaceChildren(option('', options.length ? 'Выберите слой' : 'Нет активных слоёв'), ...options);
    $('layer').value = newValue;
    layerFields();
  }
}

function layerSelection() {
  const key = $('layer').value;
  if (!key) return null;
  if (key === 'source-crop') {
    const item = activeItems().find((candidate) => candidate.id === key);
    return item ? {key, layer: {kind: 'presenter', crop: item.crop}, item} : null;
  }
  const [, indexText, ...parts] = key.split(':');
  const index = Number(indexText);
  const effect = project.timeline.effects[index];
  const layer = parts.length ? effect.layers.find((item) => item.id === parts.join(':')) : null;
  const item = activeItems().find((data) => data.id === key);
  return {key, index, effect, layer, item};
}

function inputField(labelText, value, type = 'number') {
  const label = document.createElement('label');
  label.textContent = labelText;
  const input = document.createElement('input');
  input.type = type;
  input.value = value;
  input.required = true;
  if (type === 'number') input.step = 'any';
  else input.maxLength = 70;
  label.append(input);
  return label;
}

function rounded(value) {
  return Math.round(value * 100) / 100;
}

function layerFields() {
  const selected = layerSelection();
  $('layerForm').hidden = !selected;
  const isCrop = selected?.layer?.kind === 'presenter';
  $('sourceMode').hidden = !isCrop;
  if (!isCrop) switchSource(false);
  if (!selected) {
    drawSelection();
    return;
  }
  const {index, effect, layer, item} = selected;
  let fields;
  if (!layer) {
    const [x, y, r, b] = project.panel_boxes[index];
    fields = [['X, px', x], ['Y, px', y], ['Ширина, px', r - x], ['Высота, px', b - y]];
  } else if (isCrop) {
    fields = ['Слева, %', 'Сверху, %', 'Справа, %', 'Снизу, %'].map((label, i) =>
      [label, rounded((layer.crop ?? [0, 0, 1, 1])[i] * 100)]);
  } else {
    fields = ['X, px', 'Y, px', 'Ширина, px', 'Высота, px'].map((label, i) => [label, rounded(item.box[i])]);
  }
  $('nameField').hidden = Boolean(layer && layer.kind !== 'text');
  $('layerTitle').value = (layer ? layer.text : effect.title) || '';
  $('fitField').hidden = !isCrop || selected.key === 'source-crop';
  $('cropHelp').hidden = !isCrop;
  $('fit').value = layer?.fit || 'cover';
  $('coordinates').replaceChildren(...fields.map(([label, value]) => inputField(label, value)));
  const form = $('layerForm');
  form.dataset.time = time;
  if (item?.box) {
    form.dataset.anchor = JSON.stringify(item.box);
    form.dataset.zoom = item.zoom;
  }
  drawSelection();
}

function place(node, box) {
  const [x, y, right, bottom] = box;
  Object.assign(node.style, {
    left: `${x / 10.8}%`, top: `${y / 19.2}%`,
    width: `${(right - x) / 10.8}%`, height: `${(bottom - y) / 19.2}%`
  });
}

function numbers() {
  return [...$('coordinates').querySelectorAll('input')].map((input) => input.valueAsNumber);
}

function drawSelection(draft = false) {
  const selected = layerSelection();
  const node = $('selection');
  if (!selected?.item) {
    node.hidden = true;
    return;
  }
  const {layer, item} = selected;
  let box = item.bounds;
  const isCrop = layer?.kind === 'presenter';
  if (sourceMode && isCrop) box = numbers().map((n, i) => n * (i % 2 ? 19.2 : 10.8));
  else if (draft && !isCrop) {
    const [x, y, w, h] = numbers();
    box = [x, y, x + w, y + h];
  }
  node.hidden = !box.every(Number.isFinite);
  $('move').hidden = isCrop && !sourceMode;
  if (!node.hidden) place(node, box);
}

function switchSource(active) {
  sourceMode = active;
  source.hidden = !active;
  video.hidden = active;
  $('sourceMode').setAttribute('aria-pressed', String(active));
  $('safe').hidden = active || profile === 'none';
  if (active) {
    video.pause();
    updatePlay();
    if (!source.getAttribute('src')) {
      source.preload = 'auto';
      source.src = '/source.mp4';
    }
    source.currentTime = time;
  }
  drawSelection();
}

function drawGuide() {
  const guide = project.profiles[profile];
  $('safe').hidden = !guide || sourceMode;
  if (guide) place($('safe'), guide.box);
}

function showIssues() {
  const issues = allIssues ?? current?.report.issues ?? [];
  const shown = issues.filter((issue) => ['frame', 'readability', profile].includes(issue.profile));
  const range = allIssues ? 'Весь ролик' : 'Текущий фрагмент';
  $('checkSummary').textContent = shown.length ? `${range} · ${shown.length} замечаний` : `${range} · Замечаний нет`;
  $('issues').replaceChildren(...shown.slice(0, 100).map((issue) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const name = issue.profile === 'frame' ? 'Край кадра' : issue.profile === 'readability' ? 'Мелкий CAPS' : project.profiles[issue.profile].name;
    button.textContent = [clock(issue.start), name, issue.label, issue.sides.map((side) => sides[side]).join(', ')].filter(Boolean).join(' · ');
    button.addEventListener('click', () => run(() => seek(issue.start)));
    li.append(button);
    return li;
  }));
}

function updateCounter() {
  $('counter').textContent = `${clock(time)} / ${clock(project.duration)}`;
  $('seek').value = time;
}

function updatePlay() {
  $('play').textContent = video.paused ? 'Смотреть' : 'Пауза';
}

async function seek(seconds, refresh = false) {
  time = Math.max(0, Math.min(project.duration - 1 / project.fps, seconds));
  video.pause();
  updatePlay();
  updateCounter();
  const chunk = Math.floor(time / project.chunk_seconds);
  if (refresh || !current || current.chunk !== chunk) {
    message(`Готовлю ${clock(chunk * project.chunk_seconds)}…`);
    const result = await api('/api/preview', {chunk});
    const report = await api(result.check);
    current = {...result, chunk, report};
    video.src = result.url;
    message(`${clock(result.start)}–${clock(result.end)} · ${result.cached ? 'из кэша' : `${result.count} кадров за ${result.seconds} с`}`);
  }
  video.currentTime = time - current.start;
  if (sourceMode) source.currentTime = time;
  syncCues(false);
  syncLayers(true);
  showIssues();
  drawSelection();
}

async function commit(edit) {
  const selectedCue = $('cue').value;
  message('Сохраняю правку…');
  const result = await api('/api/edit', {revision: project.revision, edit});
  project = await api('/api/project');
  if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
  allIssues = null;
  switchSource(false);
  await seek(time, true);
  if (edit.kind === 'caption') {
    $('cue').value = selectedCue;
    cueFields();
  }
  message(`Сохранено · ${$('status').textContent}`);
}

$('caption').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = (id) => $(id).value === '' ? null : $(id).valueAsNumber;
  run(() => commit({kind: 'caption', index: Number($('cue').value),
    words: [...$('words').querySelectorAll('input')].map((input) => input.value.trim()),
    size: value('captionSize'), bottom: value('captionBottom')}));
});

$('layerForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const selected = layerSelection();
  if (!selected) return;
  const {index, layer, key} = selected;
  const title = $('layerTitle').value;
  const [x, y, w, h] = numbers();
  let edit;
  if (key === 'source-crop') edit = {kind: 'source-crop', chunk: current.chunk, crop: [x, y, w, h].map((n) => n / 100)};
  else if (!layer) edit = {kind: 'panel', index, title, box: [x, y, x + w, y + h]};
  else if (layer.kind === 'presenter') edit = {kind: 'crop', index, layer: layer.id, crop: [x, y, w, h].map((n) => n / 100), fit: $('fit').value};
  else {
    const [prevX, prevY, prevW, prevH] = JSON.parse($('layerForm').dataset.anchor);
    const zoom = Number($('layerForm').dataset.zoom);
    edit = {kind: 'layer', index, layer: layer.id, title,
      offset: [(x - prevX) / zoom, (y - prevY) / zoom], scale: [w / prevW, h / prevH]};
  }
  run(() => commit(edit));
});

function moveDraft(deltaX, deltaY, original) {
  const [x, y, w, h] = original;
  let moved = [x + deltaX, y + deltaY, w, h];
  if (sourceMode) {
    const dx = Math.min(100 - w, Math.max(-x, deltaX));
    const dy = Math.min(100 - h, Math.max(-y, deltaY));
    moved = [x + dx, y + dy, w + dx, h + dy];
  }
  $('coordinates').querySelectorAll('input').forEach((input, i) => { input.value = rounded(moved[i]); });
  drawSelection(true);
}

let drag;
$('move').addEventListener('pointerdown', (event) => {
  if (busy) return;
  video.pause();
  updatePlay();
  drag = {x: event.clientX, y: event.clientY, values: numbers()};
  event.target.setPointerCapture(event.pointerId);
});
$('move').addEventListener('pointermove', (event) => {
  if (!drag) return;
  const box = $('portrait').getBoundingClientRect();
  moveDraft((event.clientX - drag.x) / box.width * (sourceMode ? 100 : 1080),
    (event.clientY - drag.y) / box.height * (sourceMode ? 100 : 1920), drag.values);
});
for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  $('move').addEventListener(eventName, () => { drag = null; });
}
$('move').addEventListener('keydown', (event) => {
  const directions = {ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1]};
  if (!directions[event.key] || busy) return;
  event.preventDefault();
  const step = sourceMode ? 1 : 10;
  const [x, y] = directions[event.key];
  moveDraft(x * step, y * step, numbers());
});

$('coordinates').addEventListener('input', () => drawSelection(true));
$('sourceMode').addEventListener('click', () => switchSource(!sourceMode));
$('layer').addEventListener('change', () => {
  video.pause();
  updatePlay();
  layerFields();
});
$('cue').addEventListener('change', () => {
  const value = $('cue').value;
  if (value === '') return cueFields();
  run(async () => {
    await seek(project.captions[Number(value)].start);
    $('cue').value = value;
    cueFields();
  });
});
$('seek').addEventListener('input', () => {
  $('counter').textContent = `${clock($('seek').valueAsNumber)} / ${clock(project.duration)}`;
});
$('seek').addEventListener('change', () => run(() => seek($('seek').valueAsNumber)));
$('play').addEventListener('click', () => run(async () => {
  if (sourceMode) switchSource(false);
  if (video.paused) await video.play();
  else video.pause();
  updatePlay();
}));
video.addEventListener('timeupdate', () => {
  if (!current || video.paused) return;
  time = current.start + video.currentTime;
  updateCounter();
  syncLayers(false);
  drawSelection();
});
video.addEventListener('ended', () => {
  updatePlay();
  if (!current || current.end >= project.duration) return;
  run(async () => {
    await seek(current.end);
    await video.play();
    updatePlay();
  });
});

for (const button of document.querySelectorAll('[data-guide]')) {
  button.addEventListener('click', () => {
    profile = button.dataset.guide;
    for (const peer of document.querySelectorAll('[data-guide]')) peer.setAttribute('aria-pressed', String(peer === button));
    if (project) {
      drawGuide();
      showIssues();
    }
  });
}

$('checkAll').addEventListener('click', () => run(async () => {
  const total = Math.ceil(project.duration / project.chunk_seconds);
  const issues = [];
  video.pause();
  updatePlay();
  for (let chunk = 0; chunk < total; chunk++) {
    message(`Проверка ролика · ${chunk + 1} из ${total}`);
    const result = await api('/api/preview', {chunk});
    const report = await api(result.check);
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    issues.push(...report.issues);
  }
  allIssues = issues;
  showIssues();
  message(`Проверка завершена · ${total} фрагментов`);
}));

run(async () => {
  project = await api('/api/project');
  $('seek').max = project.duration - 1 / project.fps;
  $('seek').step = 'any';
  drawGuide();
  await seek(0);
});
