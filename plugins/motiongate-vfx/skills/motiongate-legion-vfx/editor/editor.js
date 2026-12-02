'use strict';

const $ = (id) => document.getElementById(id);
const video = $('preview');
const source = $('source');
const plurals = new Intl.PluralRules('ru');
const sides = {left: 'слева', top: 'сверху', right: 'справа', bottom: 'снизу'};
let project;
let current;
let time = 0;
let profile = 'reels';
let sourceMode = false;
let busy = false;
let allIssues = null;
let allHead = null;
let beforeMode = false;
let selectedEffect = null;
let exporting = false;
let packing = false;
let placement = null;
let animateInFrame = false;
let keyGesture;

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
  for (const button of document.querySelectorAll('#checkAll, #seek, #cue, #layer, #showcaseEffect')) button.disabled = value;
  for (const button of document.querySelectorAll('#play, #sourceMode, .apply, #splitCue, #mergeCue, #moveBoundary')) {
    button.disabled = value || beforeMode;
  }
  $('showcaseFields').disabled = value || beforeMode;
  for (const id of ['pickGraphic', 'pasteGraphic', 'uploadSource', 'uploadOrigin', 'uploadGraphic']) {
    $(id).disabled = value || beforeMode;
  }
  $('generationHint').hidden = project?.image_generation === true;
  $('generateGraphic').disabled = value || beforeMode || !project?.image_generation;
  $('generatePrompt').disabled = $('generateGraphic').disabled;
  $('addEdge').disabled = value || beforeMode || $('edgeRows').children.length >= 24;
  $('undo').disabled = value || !project?.undo_available;
  for (const control of document.querySelectorAll('.vfx-library button, #vfxScreens')) {
    control.disabled = value || beforeMode;
  }
  syncKeyActions();
  $('redo').disabled = value || !project?.redo_available;
  $('focusFields').disabled = value || beforeMode;
  for (const marker of $('timelineKeys').querySelectorAll('.focus-marker')) marker.disabled = value || beforeMode;
  $('focusFile').disabled = value || beforeMode;
  $('metricFields').disabled = value || beforeMode;
  $('lookTools').disabled = value || beforeMode;
  $('brandTools').disabled = value || beforeMode;
  $('creatorFilterTools').disabled = value || beforeMode;
  $('gradeFields').disabled = value || beforeMode;
  $('capsLookFields').disabled = value || beforeMode;
  $('graphicsFontTools').disabled = value || beforeMode;
  $('clipTools').disabled = value || beforeMode;
  $('clipInspector').disabled = value || beforeMode;
  $('audioTools').disabled = value || beforeMode;
  $('exportMp4').disabled = exporting || value || !project;
  $('packProject').disabled = packing || value || !project;
  $('recoverProject').disabled = value || beforeMode || !$('checkpoint').value;
  $('checkpoint').disabled = value || beforeMode;
  for (const id of ['addEffect', 'deleteEffect', 'duplicateEffect', 'effectPreset']) {
    $(id).disabled = value || beforeMode;
  }
  $('compare').disabled = value || !current?.has_before;
  trimButtons();
  referenceControls();
  drawCapsHandle();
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
  highlightCue();
  const cue = value === '' ? null : project.captions[Number(value)];
  updateCapsSpecimen(cue);
  $('caption').hidden = !cue;
  $('phraseTools').hidden = !cue;
  if (!cue) return;
  $('words').replaceChildren(...cue.words.map((word, index) => inputField(`Слово ${index + 1}`, word.text, 'text')));
  $('captionSize').value = cue.size ?? '';
  $('captionBottom').value = cue.bottom ?? '';
  $('compactCue').checked = cue.compact === true;
  $('splitRow').hidden = cue.words.length < 2;
  $('splitAfter').replaceChildren(...cue.words.slice(0, -1).map((word, index) =>
    option(index + 1, `После «${word.text}»`)));
  const next = project.captions[Number(value) + 1];
  $('mergeRow').hidden = !next;
  if (next) {
    $('cueBoundary').value = rounded(next.start);
    $('cueBoundary').title = `Следующая реплика: ${next.text}`;
  }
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
    if (effect.variant === 'signal-flow' || effect.variant === 'icon-strip') {
      const diagram = effect.variant === 'signal-flow';
      const group = diagram ? effect.nodes : effect.items;
      group.forEach((graphic, slot) => {
        const key = `${diagram ? 'node' : 'glyph'}:${index}:${slot}`;
        if (items.has(key)) options.push(option(key, graphic.label));
      });
      if (diagram) options.push(option(`edges:${index}`, 'Связи схемы'));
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
  const [kind, indexText, ...parts] = key.split(':');
  const index = Number(indexText);
  const effect = project.timeline.effects[index];
  if (kind === 'edges') return {key, index, effect, edges: true};
  const slot = Number(parts[0]);
  const graphic = kind === 'node' ? effect.nodes[slot] : kind === 'glyph' ? effect.items[slot] : null;
  const layer = kind === 'layer' ? effect.layers.find((item) => item.id === parts.join(':')) : null;
  const item = activeItems().find((data) => data.id === key);
  return {key, index, effect, layer, item, graphic, slot};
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

function showcaseEffects() {
  return project.timeline.effects.flatMap((effect, index) => {
    const phones = effect.type === 'browser' && effect.variant === 'phone-showcase';
    const address = effect.type === 'cta' && effect.variant === 'address-hold';
    return phones || address ? [{index, effect, phones}] : [];
  });
}

function showcaseSelection() {
  const value = $('showcaseEffect').value;
  return showcaseEffects().find(({index}) => String(index) === value);
}

function syncShowcase(refresh = false) {
  const entries = showcaseEffects();
  $('showcase').hidden = entries.length === 0;
  if (!entries.length) return;
  const selected = entries.find(({index}) => String(index) === $('showcaseEffect').value);
  if (selected && !refresh) return;
  const active = entries.find(({effect}) => effect.start <= time && time < effect.end);
  $('showcaseEffect').replaceChildren(option('', 'Выберите эффект'), ...entries.map(({index, effect, phones}) =>
    option(index, `${clock(effect.start)} · ${phones ? effect.title || 'Телефоны' : effect.url}`)));
  $('showcaseEffect').value = (selected ?? active)?.index ?? '';
  showcaseFields();
}

function phoneRows() {
  return [...$('phoneOrder').children];
}

function updatePhoneControls() {
  const rows = phoneRows();
  rows.forEach((row, slot) => {
    row.querySelector('label > span').textContent = `Телефон ${slot + 1}`;
    for (const button of row.querySelectorAll('button')) {
      const direction = Number(button.dataset.direction);
      button.disabled = !rows[slot + direction];
      button.setAttribute('aria-label',
        `Телефон ${slot + 1}: ${direction < 0 ? 'раньше' : 'позже'}`);
    }
  });
}

function phoneRow(screen, index) {
  const row = document.createElement('li');
  row.dataset.screen = index;
  const label = inputField('', screen.label, 'text');
  label.querySelector('input').maxLength = 44;
  const heading = document.createElement('span');
  label.prepend(heading);
  row.append(label);
  for (const direction of [-1, 1]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.direction = direction;
    button.textContent = direction < 0 ? '↑' : '↓';
    button.addEventListener('click', () => {
      const rows = phoneRows();
      const adjacent = rows[rows.indexOf(row) + direction];
      if (!adjacent) return;
      adjacent.insertAdjacentElement(direction < 0 ? 'beforebegin' : 'afterend', row);
      updatePhoneControls();
      if (button.disabled) label.querySelector('input').focus();
      else button.focus();
    });
    row.append(button);
  }
  const replacement = document.createElement('label');
  replacement.className = 'phone-replacement';
  replacement.textContent = 'Заменить снимок экрана';
  const image = document.createElement('input');
  image.type = 'file';
  image.accept = 'image/png,image/jpeg,image/webp';
  replacement.append(image);
  row.append(replacement);
  return row;
}

function addressDuration() {
  const effect = showcaseSelection()?.effect;
  if (!effect || effect.variant !== 'address-hold') return;
  const hold = effect.end - $('showcaseStart').valueAsNumber - (effect.intro_seconds ?? .28);
  $('addressHold').textContent = Number.isFinite(hold) ?
    `Адрес неподвижен ${Math.max(0, hold).toFixed(2)} с · минимум 2 с` : '';
}

function showcaseFields() {
  const selection = showcaseSelection();
  $('showcaseForm').hidden = !selection;
  $('showcasePhones').hidden = !selection?.phones;
  $('showcaseAddress').hidden = !selection || selection.phones;
  $('showcasePhones').disabled = $('showcasePhones').hidden;
  $('showcaseAddress').disabled = $('showcaseAddress').hidden;
  if (!selection) return;
  const {effect, phones} = selection;
  if (phones) {
    $('showcaseTitle').value = effect.title ?? '';
    $('phoneOrder').replaceChildren(...effect.screens.map(phoneRow));
    updatePhoneControls();
  } else {
    $('showcaseUrl').value = effect.url;
    $('showcaseSubtitle').value = effect.subtitle ?? '';
    $('showcaseStart').value = effect.start;
    addressDuration();
  }
}

$('showcaseStart').addEventListener('input', addressDuration);
$('showcaseEffect').addEventListener('change', () => run(async () => {
  showcaseFields();
  const effect = showcaseSelection()?.effect;
  if (effect) {
    await seek(effect.start + .45);
  }
}));
$('showcaseForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (beforeMode) return;
  const selection = showcaseSelection();
  if (!selection) return;
  const {index, effect, phones} = selection;
  const edit = phones ? {
    kind: 'showcase-phones', index, title: $('showcaseTitle').value,
    screens: phoneRows().map((row) => ({screen: Number(row.dataset.screen),
      label: row.querySelector('input').value}))
  } : {
    kind: 'showcase-address', index, url: $('showcaseUrl').value,
    subtitle: $('showcaseSubtitle').value, start: $('showcaseStart').valueAsNumber
  };
  const start = edit.start ?? effect.start;
  const target = start <= time && time < effect.end ? time : start + .45;
  run(async () => {
    if (phones) {
      for (const [slot,row] of phoneRows().entries()) {
        const replacement = row.querySelector('input[type=file]').files[0];
        if (replacement) edit.screens[slot].image = (await uploadScreen(replacement)).image;
      }
    }
    await commit(edit, target);
  });
});

const graphicIcons = {
  map:'Карта', target:'Цель', page:'Документ', code:'Код', folder:'Папка',
  layers:'Слои', remix:'Ремикс', prompt:'Терминал', spark:'Импульс', browser:'Браузер', arrow:'Стрелка'
};

function graphicSourceFields() {
  $('graphicOriginGroup').hidden = !$('graphicImage').value.trim();
}

function updateGraphicFields(selected) {
  const graphic = selected?.graphic;
  $('graphicFields').hidden = !graphic;
  $('graphicFields').disabled = !graphic;
  if (!graphic) return;
  const defaultAt = selected.effect.start + (selected.key.startsWith('glyph:') ? selected.slot*.12 : 0);
  $('graphicAt').value = graphic.at ?? defaultAt;
  $('graphicDetail').value = graphic.detail ?? '';
  $('graphicIcon').replaceChildren(option('', 'Без пиктограммы'),
    ...Object.entries(graphicIcons).map(([key, label]) => option(key, label)));
  $('graphicIcon').value = graphic.icon ?? '';
  $('graphicImage').value = graphic.image ?? '';
  $('graphicOrigin').value = graphic.origin ?? '';
  $('graphicSource').value = graphic.source ?? '';
  graphicSourceFields();
}

function imageBytes(file) {
  if (!file || file.size < 1 || file.size > 8 * 1024 * 1024) {
    throw new Error('Выберите изображение до 8 МБ.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result.split(',', 2)[1]), {once: true});
    reader.addEventListener('error', () => reject(new Error('Не удалось прочитать файл.')), {once: true});
    reader.readAsDataURL(file);
  });
}

async function attachGraphic(action, getInput) {
  const selection = layerSelection();
  const edit = layerEdit();
  if (!selection?.graphic || !edit || busy || beforeMode || !$('layerForm').reportValidity()) return;
  video.pause();
  updatePlay();
  const at = Math.min(selection.effect.end - 1/project.fps, Math.max(time, edit.at + .26));
  await run(async () => {
    const input = await getInput();
    await commit(edit, at, `/api/graphics/${action}`, input);
    if (action === 'generate') $('generatePrompt').value = '';
  });
}

function uploadGraphic(file, filename = file?.name) {
  return attachGraphic('upload', async () => ({
    filename: filename || 'Скриншот из буфера',
    origin: $('uploadOrigin').value,
    source: $('uploadSource').value,
    image: await imageBytes(file)
  }));
}

$('pickGraphic').addEventListener('click', () => $('uploadGraphic').click());
$('uploadGraphic').addEventListener('change', (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) uploadGraphic(file);
});
$('pasteGraphic').addEventListener('paste', (event) => {
  const file = [...event.clipboardData.files].find((entry) => entry.type.startsWith('image/'));
  if (!file) return message('Скопируйте изображение и нажмите ⌘V или Ctrl+V на этой кнопке.', true);
  event.preventDefault();
  uploadGraphic(file, 'Скриншот из буфера');
});
$('pasteGraphic').addEventListener('click', async () => {
  try {
    const entries = await navigator.clipboard.read();
    for (const entry of entries) {
      const format = entry.types.find((type) => ['image/png', 'image/webp', 'image/jpeg'].includes(type));
      if (format) {
        await uploadGraphic(await entry.getType(format), 'Скриншот из буфера');
        return;
      }
    }
  } catch (_) {
    // Some browsers require the user to paste directly into the focused control.
  }
  message('Скопируйте изображение и нажмите ⌘V или Ctrl+V на кнопке «Вставить скриншот».');
});
$('generateGraphic').addEventListener('click', () => {
  const prompt = $('generatePrompt').value.trim();
  if (!prompt) return message('Опишите, какую иконку сгенерировать.', true);
  attachGraphic('generate', async () => ({prompt}));
});
$('generatePrompt').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  $('generateGraphic').click();
});

function edgeRow(effect, edge, index) {
  const row = document.createElement('div');
  row.className = 'edge-row';
  if (index !== undefined) row.dataset.edge = index;
  const endpoints = document.createElement('div');
  endpoints.className = 'fields';
  for (const [field, label] of [['from','Откуда'], ['to','Куда']]) {
    const wrap = document.createElement('label');
    wrap.textContent = label;
    const select = document.createElement('select');
    select.name = field;
    select.replaceChildren(...effect.nodes.map((node, slot) => option(slot, node.label)));
    select.value = edge[field];
    wrap.append(select);
    endpoints.append(wrap);
  }
  const timing = document.createElement('div');
  timing.className = 'fields';
  for (const [name, label, value, type] of [
    ['label','Подпись связи',edge.label ?? '', 'text'],
    ['at','Импульс, с',edge.at ?? effect.start+.2,'number'],
    ['seconds','Длительность, с',edge.seconds ?? .55,'number']]) {
    const field = inputField(label, value, type);
    const input = field.querySelector('input');
    input.name = name;
    if (type === 'text') input.required = false;
    timing.append(field);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Удалить связь';
  remove.addEventListener('click', () => {
    if (busy || beforeMode) return;
    row.remove();
    $('addEdge').disabled = false;
  });
  row.append(endpoints, timing, remove);
  return row;
}

$('graphicImage').addEventListener('input', graphicSourceFields);
$('addEdge').addEventListener('click', () => {
  const selection = layerSelection();
  if (!selection?.edges || busy || beforeMode) return;
  const effect = selection.effect;
  const rows = $('edgeRows');
  rows.append(edgeRow(effect, {from:0, to:1, at:effect.start,
    seconds:Math.min(.55, effect.end-effect.start)}));
  $('addEdge').disabled = rows.children.length >= 24;
  rows.lastElementChild.querySelector('select').focus();
});
$('edgeForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const selection = layerSelection();
  if (!selection?.edges || beforeMode) return;
  const edges = [...$('edgeRows').children].map((row) => {
    const field = (key) => row.querySelector(`[name="${key}"]`);
    return {edge: row.dataset.edge === undefined ? null : Number(row.dataset.edge),
      from: Number(field('from').value), to: Number(field('to').value),
      label: field('label').value, at: field('at').valueAsNumber, seconds: field('seconds').valueAsNumber};
  });
  run(() => commit({kind:'diagram-edges', index: selection.index, edges}));
});

function layerFields() {
  const selected = layerSelection();
  $('layerForm').hidden = !selected || Boolean(selected.edges);
  $('edgeForm').hidden = !selected?.edges;
  updateGraphicFields(selected);
  if (selected?.edges) {
    const effect = selected.effect;
    $('edgeRows').replaceChildren(...(effect.edges ?? []).map((edge, i) => edgeRow(effect, edge, i)));
    $('addEdge').disabled = busy || beforeMode || $('edgeRows').children.length >= 24;
  }
  const isCrop = selected?.layer?.kind === 'presenter';
  $('sourceMode').hidden = !isCrop;
  if (!isCrop) switchSource(false);
  if (!selected || selected.edges) {
    drawSelection();
    return;
  }
  const {index, effect, layer, item, graphic} = selected;
  let fields;
  if (!layer) {
    const [x, y, r, b] = graphic ? item.base_bounds ?? item.bounds : project.panel_boxes[index];
    fields = [['X, px', x], ['Y, px', y], ['Ширина, px', r - x], ['Высота, px', b - y]];
  } else if (isCrop) {
    fields = ['Слева, %', 'Сверху, %', 'Справа, %', 'Снизу, %'].map((label, i) =>
      [label, rounded((layer.crop ?? [0, 0, 1, 1])[i] * 100)]);
  } else {
    fields = ['X, px', 'Y, px', 'Ширина, px', 'Высота, px'].map((label, i) => [label, rounded(item.box[i])]);
  }
  $('nameField').hidden = Boolean(layer && layer.kind !== 'text');
  $('layerNameLabel').textContent = graphic ? 'Подпись' : 'Текст плашки';
  $('layerTitle').value = (graphic ? graphic.label : layer ? layer.text : effect.title) || '';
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

function drawHead() {
  const item = activeItems().find((entry) => entry.id === 'presenter-head');
  $('headBox').hidden = beforeMode || sourceMode || !$('showHead').checked || !item;
  if (!$('headBox').hidden) place($('headBox'), item.bounds);
}

function drawSelection(draft = false) {
  drawHead();
  drawCapsHandle();
  const selected = layerSelection();
  const node = $('selection');
  if (beforeMode || !selected?.item) {
    node.hidden = true;
    return;
  }
  const {layer, item} = selected;
  let box = item.bounds;
  let angle = -(item.angle ?? 0);
  const isCrop = layer?.kind === 'presenter';
  if (item.base_bounds) {
    const [left,top,right,bottom] = item.base_bounds;
    const [bx,by,w,h] = draft ? numbers() : [left,top,right-left,bottom-top];
    const [x,y,scale,rotation] = effectPose(selected.effect,time);
    const [ox,oy] = effectAnchor(selected.effect);
    const [cx,cy] = turn((bx+w/2-ox)*scale,(by+h/2-oy)*scale,rotation);
    box = [x+cx-w*scale/2,y+cy-h*scale/2,x+cx+w*scale/2,y+cy+h*scale/2];
    angle = rotation;
  } else if (sourceMode && isCrop) box = numbers().map((n, i) => n * (i % 2 ? 19.2 : 10.8));
  else if (!isCrop && (draft || item.box)) {
    const [x, y, w, h] = draft ? numbers() : item.box;
    box = [x, y, x + w, y + h];
  }
  node.hidden = !box.every(Number.isFinite);
  node.classList.toggle('pending', item.visible === false);
  $('move').hidden = isCrop && !sourceMode;
  for (const handle of node.querySelectorAll('.corner')) handle.hidden = isCrop;
  node.style.transform = !isCrop && angle ? `rotate(${angle}deg)` : '';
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
    if (source.getAttribute('src') !== `/source.mp4?revision=${project.revision}`) {
      source.preload = 'auto';
      source.src = `/source.mp4?revision=${project.revision}`;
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
  const names = {frame:'Край кадра', readability:'Мелкий CAPS', 'head-crop':'Кроп головы',
    'head-source':'Край исходника', 'face-overlap':'Закрыто лицо', 'face-allowed':'Перекрытие разрешено'};
  const shown = issues.filter((issue) => names[issue.profile] || issue.profile === profile);
  const count = shown.filter((issue) => issue.profile !== 'face-allowed').length;
  const range = allIssues ? 'Весь ролик' : 'Текущий фрагмент';
  const unit = {one:'замечание', few:'замечания', many:'замечаний'}[plurals.select(count)] || 'замечания';
  $('checkSummary').textContent = count ? `${range} · ${count} ${unit}` : `${range} · Замечаний нет`;
  const head = allHead ?? current?.report.head;
  $('headSummary').textContent = head ?
    `Голова · ${head.tracked} кадров проверено · ${head.missing} без уверенного трека · ${head.cutaway} без ведущего` :
    'Проверка головы доступна с треком исходника.';
  $('issues').replaceChildren(...shown.slice(0, 100).map((issue) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const name = names[issue.profile] || project.profiles[issue.profile].name;
    button.textContent = [clock(issue.start), name, issue.label, issue.sides.map((side) => sides[side]).join(', ')].filter(Boolean).join(' · ');
    button.addEventListener('click', () => run(async () => {
      await seek(issue.start);
      const key = issue.id.startsWith('front:') ? issue.id.replace('front:', 'panel:') : issue.id;
      if (key.startsWith('cta:')) {
        $('showcaseEffect').value = key.slice(4);
        showcaseFields();
      } else chooseLayer(key);
    }));
    li.append(button);
    if (issue.target) {
      const action = document.createElement('button');
      const allowed = issue.profile !== 'face-allowed';
      action.textContent = allowed ? 'Разрешить перекрытие' : 'Снова проверять';
      action.className = 'allow-face';
      action.addEventListener('click', () => run(() =>
        commit({kind:'face-overlap', ...issue.target, allowed}, issue.start)));
      li.append(action);
    }
    return li;
  }));
}

function combineIssues(issues) {
  const previous = new Map();
  const combined = [];
  for (const issue of issues) {
    const key = JSON.stringify([issue.id, issue.profile, issue.sides]);
    const adjacent = previous.get(key);
    if (adjacent && Math.abs(adjacent.end - issue.start) < 0.001) adjacent.end = issue.end;
    else {
      const copied = {...issue};
      combined.push(copied);
      previous.set(key, copied);
    }
  }
  return combined;
}

let mediaDuration = 0;

async function uploadMedia(file, endpoint = '/api/media/upload') {
  if (!file || file.size < 1 || file.size > 250*1024*1024) throw new Error('Выберите файл до 250 МБ.');
  const extension = file.name.split('.').at(-1).toLowerCase();
  const response = await fetch(endpoint, {method:'POST',
    headers:{'Content-Type':'application/octet-stream','X-MotionGate-Extension':extension,
      'X-MotionGate-Token':project.token}, body:file});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось загрузить файл.');
  return result;
}

function mediaButton(text, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', action);
  return button;
}

let selectedClip = null;
let recoverNoticeShown = false;

function workspaceTab(name, focus = false) {
  const tab = $(`tab-${name}`);
  for (const peer of tab.parentElement.children) {
    const active = peer === tab;
    peer.setAttribute('aria-selected', String(active));
    peer.tabIndex = active ? 0 : -1;
    $(peer.getAttribute('aria-controls')).hidden = !active;
  }
  if (focus) tab.focus();
  if (tab.parentElement.closest('.workspace-inspector') && name !== 'effect') closeFocusStage();
  if (tab.parentElement.closest('.workspace-inspector')) $('lookTools').hidden = !['look','caps'].includes(name);
  drawCapsHandle();
  drawReferenceMarks();
}

for (const tab of document.querySelectorAll('[data-workspace-tab]')) {
  tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
  tab.addEventListener('click', () => workspaceTab(tab.dataset.workspaceTab));
  tab.addEventListener('keydown', (event) => {
    const tabs = [...tab.parentElement.children];
    const current = tabs.indexOf(tab);
    const destinations = {ArrowLeft:(current+tabs.length-1)%tabs.length,
      ArrowRight:(current+1)%tabs.length, Home:0, End:tabs.length-1};
    if (!(event.key in destinations)) return;
    event.preventDefault();
    workspaceTab(tabs[destinations[event.key]].dataset.workspaceTab, true);
  });
}

$('openExport').addEventListener('click', () => $('exportDialog').showModal());
$('viewerPrev').addEventListener('click', () => $('previousFrame').click());
$('viewerNext').addEventListener('click', () => $('nextFrame').click());

for (const button of document.querySelectorAll('[data-mixer]')) {
  button.addEventListener('click', () => {
    if (!project || busy) return;
    $('audioRole').value = button.dataset.mixer;
    syncTracks();
    workspaceTab('audio');
  });
}

function clipSelection(id, open = false) {
  selectedClip = id;
  for (const node of document.querySelectorAll('#mediaBin [data-clip], #montageClips [data-clip]')) {
    const active = node.dataset.clip === id;
    node.classList.toggle('selected-clip', active);
    (node.matches('button') ? node : node.querySelector('.clip-face')).setAttribute('aria-pressed', String(active));
  }
  for (const row of $('clipList').children) row.hidden = row.dataset.clip !== id;
  $('clipInspectorEmpty').hidden = id !== null;
  $('editClipLook').hidden = id === null;
  if (open) {
    lookScope = id || '';
    syncLookForms();
    workspaceTab('clip');
  }
  trimButtons();
}

function syncMediaBin() {
  $('mediaCount').textContent = montageClips.length;
  $('mediaBin').replaceChildren(...montageClips.map((clip) => {
    const row = document.createElement('li');
    const button = mediaButton('', () => {
      if (busy) return;
      clipSelection(clip.id, true);
      frameClick(clip.start);
    });
    const name = document.createElement('strong');
    name.textContent = clip.label;
    name.title = clip.label;
    const data = document.createElement('span');
    data.textContent = `${clock((clip.end-clip.start)/project.fps)} · ${clip.end-clip.start} кадр.`;
    button.dataset.clip = clip.id;
    button.append(name, data);
    row.append(button);
    return row;
  }));
}

function clipToolsState() {
  const clip = montageClips.find((item) => item.id === selectedClip);
  const frame = cursorFrame();
  $('splitSelected').disabled = busy || beforeMode || !clip || frame <= clip.start || frame >= clip.end;
  $('removeSelected').disabled = busy || beforeMode || !clip || montageClips.length < 2;
  $('viewerPrev').disabled = $('previousFrame').disabled;
  $('viewerNext').disabled = $('nextFrame').disabled;
}

$('splitSelected').addEventListener('click', () => {
  const clip = montageClips.find((item) => item.id === selectedClip);
  run(() => commit({kind:'clip-split', id:clip.id, at_frame:clip.in+cursorFrame()-clip.start}, time));
});
$('removeSelected').addEventListener('click', () => {
  const clip = montageClips.find((item) => item.id === selectedClip);
  run(() => commit({kind:'clip-delete', id:clip.id}, clip.start/project.fps));
});

function moveClip(id, target) {
  const ordered = [...montageClips];
  const index = ordered.findIndex((clip) => clip.id === id);
  if (index === target) return;
  const [clip] = ordered.splice(index, 1);
  ordered.splice(target, 0, clip);
  const start = ordered.slice(0, target).reduce((sum, item) => sum+item.end-item.start, 0);
  clipSelection(id, true);
  run(() => commit({kind:'clip-move', id, index:target}, start/project.fps));
}

function clipFace(clip, index) {
  const face = mediaButton(clip.label, () => {
    if (busy || wasDrag) return;
    clipSelection(clip.id, true);
    const cursor = cursorFrame();
    if (cursor < clip.start || cursor >= clip.end) frameClick(clip.start);
  });
  face.className = 'clip-face';
  let gesture;
  let wasDrag = false;
  function clear() {
    gesture = null;
    $('snapGuide').hidden = true;
    face.classList.remove('is-moving');
  }
  face.addEventListener('pointerdown', (event) => {
    if (busy || beforeMode || event.button !== 0 || montageClips.length < 2) return;
    gesture = {x:event.clientX, boundary:index};
    face.setPointerCapture(event.pointerId);
  });
  face.addEventListener('pointermove', (event) => {
    if (!gesture || Math.abs(event.clientX-gesture.x) < 5 && !gesture.moved) return;
    gesture.moved = true;
    video.pause();
    updatePlay();
    face.classList.add('is-moving');
    const frame = frameFromPointer(event);
    const boundary = montageClips.findIndex((item) => frame < (item.start+item.end)/2);
    gesture.boundary = boundary < 0 ? montageClips.length : boundary;
    $('snapGuide').style.left = framePercent(montageClips[gesture.boundary]?.start ?? montageFrames());
    $('snapGuide').hidden = false;
  });
  face.addEventListener('pointerup', () => {
    const drop = gesture;
    clear();
    if (!drop?.moved) return;
    wasDrag = true;
    setTimeout(() => { wasDrag = false; }, 0);
    moveClip(clip.id, drop.boundary-(drop.boundary > index ? 1 : 0));
  });
  face.addEventListener('pointercancel', clear);
  face.addEventListener('lostpointercapture', clear);
  return face;
}

function selectCue(index) {
  workspaceTab('caps');
  const cue = project.captions[index];
  run(async () => {
    await seek(cue.start);
    $('cue').value = String(index);
    cueFields();
    highlightCue();
  });
}

function highlightCue() {
  for (const cue of $('montageCaps').children) {
    cue.setAttribute('aria-pressed', String(cue.dataset.cue === $('cue').value));
  }
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !project || busy || $('exportDialog').open || event.metaKey ||
      event.ctrlKey || event.altKey || event.target.closest('input,textarea,select,[contenteditable],[role=tab],summary')) return;
  if (event.key === 'Delete' && $('scope-clip').hidden) return;
  const actions = {ArrowLeft:'previousFrame', ArrowRight:'nextFrame', s:'splitSelected', Delete:'removeSelected'};
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const id = key === ' ' && !event.target.closest('button,a') ? 'play' : actions[key];
  if (!id || $(id).disabled) return;
  event.preventDefault();
  $(id).click();
});

const audioWaves = {voice:'waveVoice', music:'waveMusic', sfx:'waveSfx'};
let draftEdge;
let audioAnalysis;
let audioRequest = 0;
let audioReady;
let montageClips = [];
let snapPoints = [];
const montageScale = $('montageScale');
const montageScroll = $('montageScroll');

function montageFrames() {
  return Math.round(project.duration*project.fps);
}

function frameAt(seconds) {
  return Math.round(seconds*project.fps);
}

function cursorFrame() {
  return Math.min(montageFrames()-1, frameAt(time));
}

function framePercent(frame) {
  return `${100*frame/montageFrames()}%`;
}

function seekFrame(frame) {
  const target = Math.max(0, Math.min(montageFrames()-1, frame));
  return seek(target/project.fps);
}

function montageCursor() {
  const frame = cursorFrame();
  montageScale.style.setProperty('--montage-cursor', framePercent(frame));
  if (document.activeElement !== $('montageFrame')) $('montageFrame').value = frame;
}

function trimButtons() {
  if (!project) return;
  const frame = cursorFrame();
  $('previousFrame').disabled = busy || frame === 0;
  $('nextFrame').disabled = busy || frame === montageFrames()-1;
  $('montageFrame').disabled = busy;
  $('checkPeaks').disabled = busy || Boolean(audioReady);
  for (const grip of $('montageClips').querySelectorAll('.precision-edge')) grip.disabled = busy || beforeMode;
  clipToolsState();
}

function frameClick(frame) {
  run(async () => {
    await seekFrame(frame);
    const left = frame / montageFrames() * montageScale.clientWidth;
    if (left < montageScroll.scrollLeft || left > montageScroll.scrollLeft+montageScroll.clientWidth-2) {
      montageScroll.scrollLeft = left-montageScroll.clientWidth/2;
    }
  });
}

function rulerTicks() {
  const ruler = $('montageRuler');
  const pieces = document.createDocumentFragment();
  const rough = montageFrames() * 75 / Math.max(1,montageScale.clientWidth);
  const order = 10 ** Math.floor(Math.log10(Math.max(1,rough)));
  const step = ([1,2,5,10].find((n) => n*order >= rough) || 1) * order;
  for (let frame = 0; frame < montageFrames(); frame += step) {
    const tick = document.createElement('span');
    tick.className = 'precision-tick';
    tick.style.left = framePercent(frame);
    tick.textContent = step < project.fps ? `${frame} к` : clock(frame/project.fps);
    pieces.append(tick);
  }
  ruler.replaceChildren(pieces);
  drawReferenceMarks();
}

function rangeBlock(className, start, end) {
  const element = document.createElement('div');
  element.className = className;
  element.style.left = framePercent(start);
  element.style.width = framePercent(end-start);
  return element;
}

function syncPrecision() {
  $('trimStatus').textContent = '';
  let offset = 0;
  montageClips = project.media.clips.map((clip) => {
    const entry = {...clip, start:offset, end:offset+clip.out-clip.in};
    offset = entry.end;
    return entry;
  });
  const boundary = (seconds) => Math.ceil(seconds*project.fps-1e-7);
  const cues = project.captions.map((cue) => ({...cue, start:boundary(cue.start), end:boundary(cue.end)}));
  snapPoints = [
    ...montageClips.map(({start}) => ({frame:start, label:'Склейка'})), {frame:offset, label:'Конец монтажа'},
    ...cues.flatMap(({start,end}) => [{frame:start,label:'Начало CAPS'}, {frame:end,label:'Конец CAPS'}])
  ];
  $('montageClips').replaceChildren(...montageClips.map((clip,index) => {
    const bar = rangeBlock('precision-clip', clip.start, clip.end);
    bar.dataset.clip = clip.id;
    bar.dataset.look = Boolean(clip.look || clip.brand);
    const lookLabel = clip.look || clip.brand ? ' · своё оформление' : '';
    bar.title = `${clip.label} · кадры исходника ${clip.in}–${clip.out-1}${lookLabel}`;
    bar.append(clipFace(clip,index));
    for (const [edge,label] of [['in','Вход'], ['out','Выход']]) {
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'precision-edge';
      grip.dataset.edge = edge;
      grip.title = `${label} · ${clip[edge]} кадр исходника`;
      grip.setAttribute('aria-label', `${label} клипа ${clip.label}`);
      grip.addEventListener('pointerdown', (event) => beginTrim(event, clip, edge));
      grip.addEventListener('keydown', (event) => stepTrim(event, clip, edge));
      grip.addEventListener('click', (event) => event.stopPropagation());
      bar.append(grip);
    }
    return bar;
  }));
  $('montageCaps').replaceChildren(...cues.map((cue,index) => {
    const element = mediaButton(cue.text, () => { if (!busy) selectCue(index); });
    element.className = 'precision-cue';
    element.dataset.cue = index;
    element.title = cue.text;
    element.style.left = framePercent(cue.start);
    element.style.width = framePercent(Math.max(1,cue.end-cue.start));
    return element;
  }));
  syncMediaBin();
  clipSelection(montageClips.some(({id}) => id === selectedClip) ? selectedClip : montageClips[0]?.id ?? null);
  $('sequenceInfo').textContent = `9:16 · ${project.fps} fps`;
  $('workspaceName').textContent = project.name;
  highlightCue();
  $('montageFrame').max = montageFrames()-1;
  rulerTicks();
  loadWaves();
}

function frameFromPointer(event) {
  const rect = montageScale.getBoundingClientRect();
  return Math.round((event.clientX-rect.left)/rect.width*montageFrames());
}

function trimBounds(clip, edge) {
  return edge === 'in' ? [0, clip.out-1] : [clip.in+1, clip.frames];
}

function beginTrim(event, clip, edge) {
  if (busy || beforeMode || event.button !== 0) return;
  event.preventDefault();
  const grip = event.currentTarget;
  video.pause();
  updatePlay();
  draftEdge = {clip, edge, pointer:event.pointerId, x:event.clientX, original:clip[edge], target:clip[edge]};
  grip.setPointerCapture(event.pointerId);
}

function trimMove(event) {
  const draft = draftEdge;
  if (!draft || event.pointerId !== draft.pointer) return;
  const {clip, edge, original, x} = draft;
  const scale = montageFrames()/montageScale.clientWidth;
  if (Math.abs(event.clientX-x) < 2 && !draft.moved) return;
  draft.moved = true;
  const delta = Math.round((event.clientX-x)*scale);
  const timelineEdge = edge === 'in' ? clip.start : clip.end;
  const [low,high] = trimBounds(clip, edge);
  const candidate = Math.max(low, Math.min(high, original+delta));
  const cursor = timelineEdge+candidate-original;
  const threshold = scale*8;
  const points = [{frame:cursorFrame(),label:'Курсор'}, ...snapPoints];
  const snap = $('montageSnap').checked && !event.altKey ? points.reduce((best, point) => {
    const distance = Math.abs(point.frame-cursor);
    const source = original+point.frame-timelineEdge;
    if (distance > threshold || source < low || source > high) return best;
    return !best || distance < best.distance ? {...point, distance, source} : best;
  }, null) : null;
  draft.target = snap?.source ?? candidate;
  $('snapGuide').hidden = false;
  $('snapGuide').style.left = framePercent(Math.max(0, Math.min(montageFrames(), timelineEdge+draft.target-original)));
  $('trimStatus').textContent = `${edge === 'in' ? 'Вход' : 'Выход'} · кадр исходника ${draft.target}${snap ? ` · ${snap.label}` : ''}`;
}

function saveTrim(clip, edge, target, keepFocus = false) {
  const edit = {kind:'clip-trim', id:clip.id, in_frame:clip.in, out_frame:clip.out};
  edit[`${edge}_frame`] = target;
  const nextCut = edge === 'in' ? clip.start : clip.start+target-clip.in;
  run(async () => {
    await commit(edit, nextCut/project.fps);
    $('trimStatus').textContent = `${edge === 'in' ? 'Вход' : 'Выход'} · кадр исходника ${target}`;
    if (keepFocus) {
      const grip = $('montageClips').querySelector(`[data-clip="${CSS.escape(clip.id)}"] [data-edge="${edge}"]`);
      grip.disabled = false;
      grip.focus({preventScroll:true});
    }
  });
}

function endTrim(event) {
  const draft = draftEdge;
  if (!draft || event.pointerId !== draft.pointer) return;
  draftEdge = null;
  $('snapGuide').hidden = true;
  if (event.type === 'pointerup' && draft.target !== draft.original) saveTrim(draft.clip, draft.edge, draft.target);
  else $('trimStatus').textContent = '';
}

function stepTrim(event, clip, edge) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  if (busy || beforeMode) return;
  const [low,high] = trimBounds(clip, edge);
  const target = Math.max(low, Math.min(high, clip[edge]+(event.key === 'ArrowLeft' ? -1 : 1)));
  if (target !== clip[edge]) saveTrim(clip,edge,target,true);
}

montageScale.addEventListener('pointermove', trimMove);
for (const name of ['pointerup','pointercancel','lostpointercapture']) montageScale.addEventListener(name, endTrim);
const montageRuler = $('montageRuler');
let rulerPointer;

function scrubFrame(event) {
  const frame = Math.max(0, Math.min(montageFrames()-1, frameFromPointer(event)));
  return frame / project.fps;
}

montageRuler.addEventListener('pointerdown', (event) => {
  if (busy || !project || event.button !== 0) return;
  rulerPointer = {id:event.pointerId, start:time};
  montageRuler.setPointerCapture(event.pointerId);
  video.pause();
  updatePlay();
});
montageRuler.addEventListener('pointermove', (event) => {
  if (rulerPointer?.id !== event.pointerId) return;
  time = scrubFrame(event);
  updateCounter();
  if (!beforeMode && current && time >= current.start && time < current.end) {
    video.currentTime = time-current.start;
  }
});
montageRuler.addEventListener('pointerup', (event) => {
  if (rulerPointer?.id !== event.pointerId) return;
  rulerPointer = null;
  frameClick(frameAt(scrubFrame(event)));
});
montageRuler.addEventListener('lostpointercapture', () => {
  if (!rulerPointer) return;
  const {start} = rulerPointer;
  rulerPointer = null;
  run(() => seek(start));
});
montageScale.addEventListener('click', (event) => {
  if (!busy && project && event.target !== montageRuler && !event.target.closest('button')) frameClick(frameFromPointer(event));
});
$('previousFrame').addEventListener('click', () => frameClick(cursorFrame()-1));
$('nextFrame').addEventListener('click', () => frameClick(cursorFrame()+1));
$('montageFrame').addEventListener('change', (event) => {
  if (event.target.validity.valid && Number.isInteger(event.target.valueAsNumber)) frameClick(event.target.valueAsNumber);
  else event.target.value = cursorFrame();
});
$('montageZoom').addEventListener('change', () => {
  montageScale.style.width = `${100*Number($('montageZoom').value)}%`;
  montageScroll.scrollLeft = cursorFrame()/montageFrames()*montageScale.clientWidth-montageScroll.clientWidth/2;
  rulerTicks();
  drawWaves();
});

function drawWaves() {
  if (!project) return;
  const left = montageScroll.scrollLeft;
  const width = montageScroll.clientWidth;
  const fullWidth = montageScale.clientWidth;
  if (!width || !fullWidth) return;
  for (const [role,id] of Object.entries(audioWaves)) {
    const canvas = $(id);
    // Paint only the viewport so a zoomed timeline never allocates a huge canvas.
    canvas.style.width = `${width}px`;
    canvas.style.transform = `translateX(${left}px)`;
    canvas.width = width;
    canvas.height = canvas.clientHeight;
    const context = canvas.getContext('2d');
    const center = canvas.height/2;
    context.fillStyle = '#393548';
    context.fillRect(0,center,width,1);
    if (!audioAnalysis) continue;
    const {bins} = audioAnalysis.tracks[role];
    const step = project.duration/audioAnalysis.step/fullWidth;
    for (let x = 0; x < width; x++) {
      let peak = 0;
      const begin = Math.floor((left+x)*step);
      const end = Math.min(bins.length, Math.ceil((left+x+1)*step));
      for (let i = begin; i < end; i++) peak = Math.max(peak,bins[i]);
      if (!peak) continue;
      const height = Math.max(1, Math.min(1,peak)*(center-1));
      context.fillStyle = peak >= 1 ? '#ff846f' : '#a79ce7';
      context.fillRect(x,center-height,1,2*height);
    }
  }
}

function dbLabel(peak) {
  return peak === null ? '−∞ dBFS' : `${peak.toFixed(2)} dBFS`;
}

function loadWaves() {
  const request = ++audioRequest;
  const revision = project.revision;
  audioAnalysis = null;
  drawWaves();
  $('firstPeak').hidden = true;
  $('trackPeaks').textContent = '';
  $('peakStatus').textContent = 'Читаю звук…';
  $('peakStatus').dataset.over = 'false';
  $('checkPeaks').disabled = true;
  audioReady = api('/api/audio-analysis', {revision}).then((analysis) => {
    if (request !== audioRequest || analysis.revision !== project.revision) return;
    audioAnalysis = analysis;
    drawWaves();
    $('peakStatus').textContent = 'Звуковые волны готовы';
  }).catch((error) => {
    if (request === audioRequest) $('peakStatus').textContent = error.message;
  }).finally(() => {
    if (request !== audioRequest) return;
    audioReady = null;
    trimButtons();
  });
  return audioReady;
}

$('checkPeaks').addEventListener('click', async () => {
  if (!audioAnalysis) await loadWaves();
  if (!audioAnalysis) return;
  const {master,voice,music,sfx} = audioAnalysis.tracks;
  $('peakStatus').dataset.over = String(master.over_bins > 0);
  $('peakStatus').textContent = `Микс до лимитера · ${dbLabel(master.peak_db)} · ${master.over_bins ? 'есть перегруз' : 'без перегруза'}`;
  $('trackPeaks').textContent = `Речь ${dbLabel(voice.peak_db)} · музыка ${dbLabel(music.peak_db)} · эффекты ${dbLabel(sfx.peak_db)}`;
  $('firstPeak').hidden = master.over_bins === 0;
});
$('firstPeak').addEventListener('click', () => {
  const index = audioAnalysis?.tracks.master.first_over;
  if (Number.isInteger(index)) frameClick(Math.floor(index*audioAnalysis.step*project.fps));
});
montageScroll.addEventListener('scroll', drawWaves);
new ResizeObserver(() => {
  if (!project) return;
  rulerTicks();
  drawWaves();
}).observe(montageScroll);

let reference;
let referencePlan;
let referenceAttempt = 0;
const referenceVideo = $('referenceVideo');
const referenceKinds = {'dip-dark':'Через чёрный', 'dip-light':'Через белый',
  zoom:'Зум', phone:'Вертикальная карточка', panel:'Графическая плашка'};

function referenceControls() {
  for (const [id,key] of [['takeColor','color'],['takeCaps','caps']]) {
    $(id).disabled = busy || beforeMode || !reference?.look?.[key];
  }
  $('applyReferenceLook').disabled = busy || beforeMode ||
    !['takeColor','takeCaps'].some(id => $(id).checked && !$(id).disabled);
  $('referenceLookScope').disabled = busy || beforeMode || !project;
  $('scanReference').disabled = busy || !project;
  $('applyReference').disabled = busy || beforeMode || referencePlan?.revision !== project?.revision ||
    !(referencePlan?.frames.length || referencePlan?.effects.length || referencePlan?.caption_change || referencePlan?.legion_brand);
}

function detectedCuts() {
  const threshold = .75-Number($('referenceSensitivity').value);
  const dips = reference.events.filter(({kind}) => kind.startsWith('dip-'));
  const strongest = reference.candidates.filter(({at,score}) => score >= threshold &&
    !dips.some((dip) => dip.start <= at && at <= dip.end)).sort((a,b) => b.score-a.score);
  const chosen = reference.manual.map(at => ({at}));
  for (const cut of strongest) {
    if (chosen.length >= 60) break;
    if (chosen.every(({at}) => Math.abs(cut.at-at) >= .25)) chosen.push(cut);
  }
  return chosen.sort((a,b) => a.at-b.at);
}

function chosenReferenceCuts() {
  return detectedCuts().filter(({at}) => !reference.excluded.has(at)).map(({at}) => at);
}

function chosenReferenceEvents() {
  return reference.events.filter((_event, index) => !reference.excludedEvents.has(index));
}

function viewReferenceAt(at) {
  if (!referenceVideo.readyState) return;
  referenceVideo.pause();
  referenceVideo.currentTime = at;
}

function renderReferenceEvents() {
  const heading = $('referenceEventsHeading');
  heading.hidden = !reference.events.length;
  $('referenceScreensLabel').hidden = !reference.events.some(({kind}) => kind === 'phone');
  const planned = referencePlan?.effects ?? [];
  const focused = document.activeElement?.dataset.referenceEvent;
  $('referenceEvents').replaceChildren(...reference.events.map((item,index) => {
    const row = document.createElement('li');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.dataset.referenceEvent = index;
    toggle.checked = !reference.excludedEvents.has(index);
    toggle.setAttribute('aria-label', `Перенести: ${referenceKinds[item.kind]} ${clock(item.start)}`);
    toggle.addEventListener('change', () => {
      if (toggle.checked) reference.excludedEvents.delete(index);
      else reference.excludedEvents.add(index);
      refreshReferencePlan();
    });
    const source = mediaButton(`${referenceKinds[item.kind]} · ${clock(item.start)}`, () => viewReferenceAt(item.start));
    source.title = item.kind === 'zoom' ? `Масштаб по движению: ${Math.round(item.scale*100)}%` : 'Визуальный кандидат. Проверьте по видео.';
    const match = planned.find(event => event.kind === item.kind && event.source_start === item.start);
    const target = match ? mediaButton(clock(match.start), () => frameClick(frameAt(match.start))) : document.createElement('span');
    row.append(toggle,source,target);
    return row;
  }));
  if (focused) $('referenceEvents').querySelector(`[data-reference-event="${focused}"]`)?.focus({preventScroll:true});
}

function drawReferenceMarks() {
  const ruler = $('montageRuler');
  for (const marker of ruler.querySelectorAll('.reference-mark, .reference-interval')) marker.remove();
  if ($('scope-reference').hidden || !referencePlan || !project) return;
  for (const frame of referencePlan.frames) {
    const marker = document.createElement('span');
    marker.className = 'reference-mark';
    marker.style.left = framePercent(frame);
    ruler.append(marker);
  }
  for (const effect of referencePlan.effects) {
    const interval = document.createElement('span');
    interval.className = 'reference-interval';
    interval.dataset.kind = effect.kind;
    interval.style.left = framePercent(frameAt(effect.start));
    interval.style.width = framePercent(frameAt(effect.end)-frameAt(effect.start));
    ruler.append(interval);
  }
}

function renderReferenceCuts() {
  const planned = new Map((referencePlan?.rows ?? []).map(row=>[row.at,row]));
  const focusedCut = document.activeElement?.dataset.referenceCut;
  $('referenceCuts').replaceChildren(...detectedCuts().map(({at,score})=>{
    const row = document.createElement('li');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.dataset.referenceCut = at;
    toggle.checked = !reference.excluded.has(at);
    toggle.setAttribute('aria-label', `Использовать склейку ${clock(at)}`);
    toggle.addEventListener('change', () => {
      if (toggle.checked) reference.excluded.delete(at);
      else reference.excluded.add(at);
      refreshReferencePlan();
    });
    const view = mediaButton(clock(at), () => viewReferenceAt(at));
    view.title = score === undefined ? 'Ручная отметка' : `Скачок изображения · ${Math.round(score*100)}%`;
    const match = planned.get(at);
    const status = document.createElement('span');
    if (match?.status === 'skipped') status.textContent = ({opening:'Первый план', pace:'Пауза между планами', caption:'Занято CAPS'})[match.reason] || 'Пропуск';
    else if (match) {
      const jump = mediaButton(clock(match.frame/project.fps), () => frameClick(match.frame));
      jump.title = match.status === 'existing' ? 'Уже есть склейка' :
        match.status === 'adjusted' ? 'Сдвиг по темпу или таймингу CAPS' : 'Новая склейка';
      status.append(jump);
    }
    row.append(toggle,view,status);
    return row;
  }));
  if (focusedCut) $('referenceCuts').querySelector(`[data-reference-cut="${focusedCut}"]`)?.focus({preventScroll:true});
  drawReferenceMarks();
}

function setBrandFields(prefix, values, inherited = null) {
  for (const [field, choices] of Object.entries(project.legion_brand_options)) {
    const select = $(prefix + (field === 'logo' ? 'Logo' : 'Background'));
    const entries = Object.entries(choices).map(([id,label]) => option(id,label));
    if (inherited) entries.unshift(option('', 'Из проекта · ' + choices[inherited[field]]));
    select.replaceChildren(...entries);
    select.value = values[field] ?? '';
  }
}

function brandSelection(prefix) {
  return {background:$(prefix+'Background').value, logo:$(prefix+'Logo').value};
}

$('brandForm').addEventListener('submit', event => {
  event.preventDefault();
  const clip = targetClip();
  const values = brandSelection('projectBrand');
  if (clip) {
    const brand = Object.fromEntries(Object.entries(values).filter(([,value]) => value));
    brand.fade = Number($('brandFade').value);
    run(() => commit({kind:'clip-brand', clip:clip.id, brand}, lookPreviewTime(false)));
  } else {
    run(() => commit({kind:'legion-brand', legion_brand:values}));
  }
});

$('watchBrandJoin').addEventListener('click', () => {
  const clip = targetClip();
  if (!clip || !clip.start) return;
  run(async () => {
    switchSource(false);
    await seek(Math.max(0, clip.start / project.fps - 0.4));
    await video.play();
    updatePlay();
  });
});

function legionReferenceSettings() {
  if ($('referencePreset').value !== 'legion') return {};
  return {preset:'legion', legion_brand:brandSelection('referenceBrand'), opening_hold:Number($('legionOpeningHold').value),
    opening_min:Number($('legionOpeningMin').value), shot_min:Number($('legionShotMin').value),
    transitions:$('legionReferenceTransitions').checked, sound:$('legionReferenceSound').checked,
    large_caps:$('legionReferenceCaps').checked, beats:reference.audio_onsets || []};
}

async function refreshReferencePlan() {
  const attempt = ++referenceAttempt;
  referencePlan = null;
  referenceControls();
  if (!reference) return;
  const cuts = chosenReferenceCuts();
  const events = chosenReferenceEvents();
  const revision = project.revision;
  const summary = $('referenceSummary');
  renderReferenceCuts();
  renderReferenceEvents();
  const settings = legionReferenceSettings();
  if (!cuts.length && !events.length && !settings.large_caps && !settings.legion_brand) {
    summary.textContent = 'Выберите приём или добавьте склейку.';
    return;
  }
  summary.textContent = 'Распределяю склейки и приёмы по монтажу…';
  try {
    const plan = await api('/api/reference/plan', {revision, reference_duration:reference.duration, cuts, events, ...settings});
    if (attempt !== referenceAttempt || plan.revision !== project.revision) return;
    referencePlan = plan;
    const adjusted = plan.rows.filter(row=>row.status === 'adjusted').length;
    const skipped = plan.rows.filter(row=>row.status === 'skipped').length;
    summary.textContent = `Новых склеек: ${plan.frames.length} · приёмов: ${plan.effects.length} · сдвинуто: ${adjusted} · пропущено: ${skipped}`;
    if (plan.accents) {
      summary.textContent += ` · переходов Легиона: ${plan.accents.filter(a=>a.transition).length} · звуков: ${plan.accents.filter(a=>a.sound).length}`;
      if (plan.legion_brand) summary.textContent += ' · оформление Легиона';
      if (plan.caption_change) summary.textContent += ' · крупные CAPS';
    }
    renderReferenceCuts();
    renderReferenceEvents();
  } catch (error) {
    if (attempt === referenceAttempt) summary.textContent = error.message;
  } finally {
    if (attempt === referenceAttempt) referenceControls();
  }
}

$('referenceUpload').addEventListener('submit', (event) => {
  event.preventDefault();
  const file = $('referenceFile').files[0];
  run(async () => {
    const label = $('referenceStatus');
    label.textContent = 'Разбираю склейки, движение, цвет и CAPS…';
    try {
      const analyzed = await uploadMedia(file, '/api/reference/scan');
      if (referenceVideo.src.startsWith('blob:')) URL.revokeObjectURL(referenceVideo.src);
      $('referencePreviewError').hidden = true;
      referenceVideo.hidden = false;
      referenceVideo.src = URL.createObjectURL(file);
      reference = {...analyzed, manual:[], excluded:new Set(), excludedEvents:new Set()};
      $('referenceScreens').value = '';
      $('takeColor').checked = Boolean(reference.look?.color);
      $('takeCaps').checked = Boolean(reference.look?.caps);
      const caps = reference.look?.caps;
      $('referenceLookStatus').textContent = [
        reference.look?.color ? 'Цвет измерен.' : 'Цвет не удалось измерить.',
        caps ? `CAPS · ${caps.style === 'editorial' ? 'плашка' : 'контур'} · ${caps.size} px · ${caps.text} / ${caps.accent}.` :
          'Устойчивые CAPS в кадре не найдены.'
      ].join(' ');
      $('referenceResult').hidden = false;
      $('referenceSeconds').max = Math.max(.01, Math.floor((reference.duration-.001)*100)/100);
      label.textContent = `${clock(reference.duration)} · ${reference.width} × ${reference.height} · звуковых пиков: ${reference.audio_onsets?.length ?? 0}` +
        (reference.vision ? '' : ' · Для зума и графики нужен OpenCV.');
      await refreshReferencePlan();
    } catch (error) {
      label.textContent = error.message;
      throw error;
    }
  });
});
$('referencePreset').addEventListener('change', () => {
  const active = $('referencePreset').value === 'legion';
  $('legionReferenceOptions').hidden = !active;
  $('referenceZoom').checked = active;
  if (active && project?.legion_reference_preset && !$('legionOpeningHold').dataset.initialized) {
    const defaults = project.legion_reference_preset;
    setBrandFields('referenceBrand', project.timeline.legion_brand || defaults.legion_brand);
    $('legionOpeningHold').value = defaults.opening_hold;
    $('legionOpeningMin').value = defaults.opening_min;
    $('legionShotMin').value = defaults.shot_min;
    $('legionOpeningHold').dataset.initialized = 'true';
  }
  refreshReferencePlan();
});
for (const id of ['legionOpeningHold','legionOpeningMin','legionShotMin','legionReferenceTransitions','legionReferenceSound','legionReferenceCaps','referenceBrandBackground','referenceBrandLogo']) {
  $(id).addEventListener('change', () => refreshReferencePlan());
}
$('referenceSensitivity').addEventListener('change', () => refreshReferencePlan());
$('referenceManual').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!reference) return;
  const input = $('referenceSeconds');
  const at = six(input.valueAsNumber);
  if (at <= 0 || at >= reference.duration || reference.manual.length >= 60) return;
  if (!reference.manual.includes(at)) reference.manual.push(at);
  reference.excluded.delete(at);
  input.value = '';
  refreshReferencePlan();
});
referenceVideo.addEventListener('error', () => {
  referenceVideo.hidden = true;
  $('referencePreviewError').hidden = false;
});
referenceVideo.addEventListener('seeked', () => {
  if (referenceVideo.currentTime > 0 && referenceVideo.currentTime < reference?.duration) {
    $('referenceSeconds').value = six(referenceVideo.currentTime);
  }
});
$('applyReference').addEventListener('click', () => {
  if ($('applyReference').disabled) return;
  const {frames,effects,accents,caption_change} = referencePlan;
  const at = Math.min(frames[0] === undefined ? Infinity : frames[0]/project.fps, effects[0]?.start ?? Infinity);
  const settings = legionReferenceSettings();
  const cuts = chosenReferenceCuts(), events = chosenReferenceEvents();
  run(async () => {
    const files = effects.some(({kind}) => kind === 'phone') ? [...$('referenceScreens').files] : [];
    if (files.length > 3) throw new Error('Для телефонов выберите до трёх скриншотов.');
    const screens = [];
    for (const file of files) {
      screens.push(await uploadScreen(file));
    }
    await commit({kind:'reference-rhythm', reference_duration:reference.duration, cuts, events, screens,
      zoom:$('referenceZoom').checked ? (project.legion_reference_preset?.zoom ?? 1.12) : 1, ...settings}, Number.isFinite(at) ? at : 0);
    const transitions = accents?.filter(a=>a.transition).length ?? 0;
    const sounds = accents?.filter(a=>a.sound).length ?? 0;
    $('referenceStatus').textContent = `Склеек: ${frames.length} · приёмов: ${effects.length + transitions} · звуков: ${sounds}${caption_change ? ' · крупные CAPS' : ''}. Можно отменить одним действием.`;
  });
});

for (const id of ['takeColor','takeCaps']) $(id).addEventListener('change',referenceControls);
$('applyReferenceLook').addEventListener('click', () => run(async () => {
  const takeColor = $('takeColor').checked && reference.look?.color;
  const takeCaps = $('takeCaps').checked && reference.look?.caps;
  const look = {};
  const clip = targetClip();
  if (takeColor) {
    const result = await api('/api/reference/color', {revision:project.revision,color:takeColor,clip:clip?.id});
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    look.color_grade = result.grade;
  }
  if (takeCaps) look.caption_look = {...capsSettings(),...takeCaps};
  workspaceTab(takeCaps ? 'caps' : 'look');
  await commitLook(look, Boolean(takeCaps));
}));

function clipRow(clip, index, offset) {
  const row = document.createElement('li');
  row.dataset.clip = clip.id;
  const duration = (clip.out-clip.in)/project.fps;
  const title = mediaButton(`${clock(offset)}–${clock(offset+duration)}  ${clip.label}`, () => run(() => seek(offset)));
  title.title = `Реплик CAPS в исходнике: ${clip.caption_count}`;
  title.className = 'media-clip-title';
  const details = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Обрезка и склейки';
  details.open = true;
  details.append(heading);
  const form = document.createElement('form');
  const fields = document.createElement('div');
  fields.className = 'fields';
  fields.append(inputField('Вход исходника, с', six(clip.in/project.fps)), inputField('Выход исходника, с', six(clip.out/project.fps)));
  const buttons = document.createElement('div');
  buttons.className = 'timeline-actions';
  const apply = document.createElement('button');
  apply.textContent = 'Применить обрезку';
  const move = (target) => moveClip(clip.id, target);
  const earlier = mediaButton('↑ Раньше', () => move(index-1));
  earlier.disabled = index === 0;
  const later = mediaButton('↓ Позже', () => move(index+1));
  later.disabled = index === project.media.clips.length-1;
  const split = mediaButton('Разрезать у курсора', () => run(() => commit({kind:'clip-split', id:clip.id,
    at_frame:clip.in+cursorFrame()-frameAt(offset)}, time)));
  const remove = mediaButton('Удалить клип', () => run(() => commit({kind:'clip-delete', id:clip.id}, offset)));
  remove.disabled = project.media.clips.length === 1;
  buttons.append(apply, earlier, later, split, remove);
  form.append(fields, buttons);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const [left,right] = [...fields.querySelectorAll('input')].map((input) => input.valueAsNumber);
    run(() => commit({kind:'clip-trim', id:clip.id, in:left, out:right}, offset));
  });
  details.append(form);
  const framing = document.createElement('form');
  framing.className = 'reference-manual';
  const zoom = inputField('Приближение, %', six((clip.zoom ?? 1)*100));
  const zoomInput = zoom.querySelector('input');
  zoomInput.min = 100;
  zoomInput.max = 140;
  const saveFraming = document.createElement('button');
  saveFraming.textContent = 'Применить';
  framing.append(zoom, saveFraming);
  framing.addEventListener('submit', (event) => {
    event.preventDefault();
    run(() => commit({kind:'clip-framing', id:clip.id, zoom:zoomInput.valueAsNumber/100},
      time >= offset && time < offset+duration ? time : offset));
  });
  row.append(title, details, framing);
  return row;
}

function six(n) {
  return Number(n.toFixed(6));
}

function syncMedia() {
  const latest = project.duration;
  const exportEnd = $('exportEnd').valueAsNumber;
  if (!Number.isFinite(exportEnd) || exportEnd >= mediaDuration-1e-6 || exportEnd > latest) $('exportEnd').value = latest;
  $('seek').max = latest-1/project.fps;
  mediaDuration = latest;
  let offset = 0;
  $('clipList').replaceChildren(...project.media.clips.map((clip, i) => {
    const row = clipRow(clip, i, offset);
    offset += (clip.out-clip.in)/project.fps;
    return row;
  }));
  syncTracks();
  syncPrecision();
  if (reference) refreshReferencePlan();
}

$('addClip').addEventListener('submit', (event) => {
  event.preventDefault();
  const file = $('clipFile').files[0], mask = $('clipMask').files[0], caps = $('clipCaps').files[0];
  run(async () => {
    message('Загружаю клип…');
    if (caps?.size > 1.5*1024*1024) throw new Error('CAPS JSON должен занимать до 1,5 МБ.');
    let captions = [];
    if (caps) {
      try { captions = JSON.parse(await caps.text()); }
      catch (_) { throw new Error('Не удалось прочитать CAPS JSON.'); }
    }
    const media = await uploadMedia(file);
    const matte = mask ? (await uploadMedia(mask)).file : null;
    await commit({kind:'clip-add', file:media.file, label:file.name.slice(0,160), mask:matte, captions}, project.duration);
    clipSelection(montageClips.at(-1).id, true);
    $('addClip').reset();
  });
});

function syncTracks() {
  const role = $('audioRole').value;
  const track = project.media.tracks[role];
  $('trackGain').value = track.gain_db;
  $('trackMute').checked = track.mute;
  $('audioList').replaceChildren(...track.items.map((item) => audioRow(role, item)));
}

function audioRow(role, item) {
  const row = document.createElement('li');
  const heading = document.createElement('summary');
  heading.textContent = `${item.label} · ${item.at.toFixed(2)} с`;
  const details = document.createElement('details');
  const form = document.createElement('form');
  const fields = document.createElement('div');
  fields.className = 'fields';
  for (const [key,label] of [['at','Старт, с'],['in','Вход, с'],['out','Выход, с'],
    ['gain_db','Уровень, дБ'],['fade_in','Вход звука, с'],['fade_out','Выход звука, с']]) {
    const field = inputField(label, six(item[key]));
    field.querySelector('input').name = key;
    fields.append(field);
  }
  const clipLabel = document.createElement('label');
  clipLabel.textContent = 'Привязка старта';
  const clip = document.createElement('select');
  clip.replaceChildren(option('', 'Время монтажа'), ...project.media.clips.map((entry) => option(entry.id, entry.label)));
  clip.value = item.clip ?? '';
  clipLabel.append(clip);
  const buttons = document.createElement('div');
  buttons.className = 'timeline-actions';
  const apply = document.createElement('button');
  apply.textContent = 'Применить аудио';
  const remove = mediaButton('Удалить аудио', () => run(() => commit({kind:'audio-delete', track:role, id:item.id})));
  buttons.append(apply, remove);
  form.append(clipLabel, fields, buttons);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const values = Object.fromEntries([...fields.querySelectorAll('input')].map((input) => [input.name,input.valueAsNumber]));
    run(() => commit({kind:'audio-edit', track:role, id:item.id, label:item.label, clip:clip.value, ...values}));
  });
  details.append(heading, form);
  row.append(details);
  return row;
}

$('audioRole').addEventListener('change', syncTracks);
$('trackMix').addEventListener('submit', (event) => {
  event.preventDefault();
  run(() => commit({kind:'audio-track', track:$('audioRole').value,
    gain_db:$('trackGain').valueAsNumber, mute:$('trackMute').checked}));
});
$('addAudio').addEventListener('submit', (event) => {
  event.preventDefault();
  const file = $('audioFile').files[0], track = $('audioRole').value;
  run(async () => {
    message('Загружаю звук…');
    const info = await uploadMedia(file);
    await commit({kind:'audio-add', track, file:info.file, label:file.name.slice(0,160), at:time});
    $('addAudio').reset();
  });
});

const keyNames = ['x','y','scale','angle','opacity'];
const keyInputs = ['keyX','keyY','keyScale','keyAngle','keyOpacity'];

function canAnimate(effect) {
  return Boolean(effect && (['panel','diagram','cta'].includes(effect.type) || ['phone-showcase','source-zoom','editorial-stat'].includes(effect.variant)));
}

function effectAnchor(effect) {
  if (effect.transform_anchor) return effect.transform_anchor;
  if (effect.box) return [(effect.box[0]+effect.box[2])/2, (effect.box[1]+effect.box[3])/2];
  if (effect.variant === 'signal-flow') {
    const boxes = effect.nodes.map((node) => node.box);
    return [(Math.min(...boxes.map((box) => box[0]))+Math.max(...boxes.map((box) => box[2])))/2,
      (Math.min(...boxes.map((box) => box[1]))+Math.max(...boxes.map((box) => box[3])))/2];
  }
  return ({'phone-showcase':[540,824],editorial:[540,1209],'icon-strip':[540,1220],
    'address-hold':[540,1162]})[effect.variant] ?? (effect.type === 'panel' ? [540,1230] : [540,960]);
}

function effectPose(effect, at) {
  const keys = effect.transform_keys ?? [];
  if (!keys.length) return [...effectAnchor(effect), 1, 0, 1];
  const right = keys.findIndex((key) => key.at > at);
  if (right < 0) return keyNames.map((name) => keys.at(-1)[name]);
  const a = keys[Math.max(0, right-1)], b = keys[right];
  const p = a === b ? 0 : (at-a.at)/(b.at-a.at);
  let shaped = p;
  if (a.ease === 'ease-in') shaped = p*p*p;
  if (a.ease === 'ease-out') shaped = 1-(1-p)*(1-p)*(1-p);
  if (a.ease === 'ease-in-out') shaped = p*p*(3-2*p);
  const amount = p+(shaped-p)*(a.ease_strength ?? 1);
  return keyNames.map((name) => a[name]+(b[name]-a[name])*amount);
}

function activeKeyEffect() {
  const effect = project?.timeline.effects[selectedEffect];
  return canAnimate(effect) && time >= effect.start-1e-6 && time < effect.end ? effect : null;
}

let selectedKey;
const keyTolerance = 1e-6;

function exactKey(effect, at) {
  return effect?.transform_keys?.find((key) => Math.abs(key.at-at) < keyTolerance);
}

function keyOnTrack(effect) {
  return selectedKey?.index === selectedEffect ? exactKey(effect, selectedKey.at) : undefined;
}

function keyPosition(effect, seconds) {
  const lastFrame = Math.ceil(effect.end*project.fps-keyTolerance)-1;
  return six(Math.max(effect.start, Math.min(lastFrame/project.fps, Math.round(seconds*project.fps)/project.fps)));
}

function keyTime(effect) {
  return exactKey(effect,time)?.at ?? keyPosition(effect,time);
}

function relocateKey(index, source, target, copy) {
  const effect = project.timeline.effects[index];
  if (Math.abs(source-target) < keyTolerance) return;
  if (exactKey(effect,target)) {
    message('В этой позиции уже есть ключ.', true);
    return;
  }
  selectedEffect = index;
  run(async () => {
    try {
      await commit({kind:copy ? 'keyframe-copy' : 'keyframe-move', index, at:source, to:target}, target);
      selectedKey = {index, at:target};
      workspaceTab('effect');
      syncKeyActions();
      $('keyTrackStatus').textContent = `${copy ? 'Копия ключа' : 'Ключ перенесён'} · ${clock(target)}`;
    } catch (error) {
      syncKeyActions();
      throw error;
    }
  }).then(() => {
    const marker = $('timelineKeys').querySelector(`[data-at="${target}"]`);
    marker?.focus({preventScroll:true});
  });
}

function keyMarker(effect, index, key) {
  const marker = document.createElement('button');
  marker.type = 'button';
  marker.className = 'vfx-key';
  marker.dataset.at = key.at;
  marker.style.left = `${100*key.at/project.duration}%`;
  marker.title = `Ключ ${clock(key.at)} · Alt/Option — копия`;
  marker.setAttribute('aria-label', `Ключ VFX ${clock(key.at)}`);
  let drag, suppressClick = false;
  marker.addEventListener('pointerdown', (event) => {
    if (busy || beforeMode || event.button !== 0) return;
    drag = {x:event.clientX, target:key.at};
    marker.setPointerCapture(event.pointerId);
    video.pause();
    updatePlay();
  });
  marker.addEventListener('pointermove', (event) => {
    if (!drag || (Math.abs(event.clientX-drag.x) < 3 && !drag.moved)) return;
    drag.moved = true;
    const seconds = key.at + (event.clientX-drag.x)*project.duration/montageScale.clientWidth;
    drag.target = keyPosition(effect, seconds);
    if ($('montageSnap').checked && time >= effect.start && time < effect.end &&
        Math.abs(seconds-time)*montageScale.clientWidth/project.duration <= 8) {
      drag.target = keyTime(effect);
    }
    marker.style.left = `${100*drag.target/project.duration}%`;
    $('keyTrackStatus').textContent = `${event.altKey ? 'Копия' : 'Ключ'} · ${clock(drag.target)}`;
  });
  function clear() {
    drag = null;
    marker.style.left = `${100*key.at/project.duration}%`;
    $('keyTrackStatus').textContent = '';
  }
  marker.addEventListener('pointerup', (event) => {
    const drop = drag;
    clear();
    if (!drop?.moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    relocateKey(index,key.at,drop.target,event.altKey);
  });
  marker.addEventListener('pointercancel', clear);
  marker.addEventListener('lostpointercapture', () => { if (drag) clear(); });
  marker.addEventListener('click', () => {
    if (suppressClick || busy || beforeMode) return;
    selectedKey = {index, at:key.at};
    workspaceTab('effect');
    run(() => seek(key.at));
  });
  marker.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    if (busy || beforeMode) return;
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    const frame = Math.round(key.at*project.fps)+step;
    relocateKey(index,key.at,keyPosition(effect,frame/project.fps),event.altKey);
  });
  return marker;
}

function drawKeyTrack(effect) {
  const row = $('timelineKeys');
  const focus = focusSlots(effect);
  if (focus.length) {
    row.replaceChildren(...focus.flatMap(slot => ['start','end'].map(edge => focusMarker(effect,slot,edge))));
    selectedKey = null;
    return;
  }
  if (!canAnimate(effect)) {
    row.replaceChildren();
    selectedKey = null;
    return;
  }
  const span = document.createElement('span');
  span.className = 'key-track-span';
  span.style.left = `${100*effect.start/project.duration}%`;
  span.style.width = `${100*(effect.end-effect.start)/project.duration}%`;
  row.replaceChildren(span,...(effect.transform_keys ?? []).map((key) => keyMarker(effect,selectedEffect,key)));
  if (!keyOnTrack(effect)) selectedKey = null;
}

$('copyKeyToCursor').addEventListener('click', () => {
  const effect = activeKeyEffect();
  const source = keyOnTrack(effect);
  if (source) relocateKey(selectedEffect,source.at,keyTime(effect),true);
});
$('keyEase').addEventListener('change', () => syncKeyActions());

function syncKeyActions() {
  const effect = activeKeyEffect();
  const editable = Boolean(effect) && !busy && !beforeMode;
  $('keyDrag').disabled = !editable;
  $('saveKey').disabled = !editable;
  const at = effect && keyTime(effect);
  const source = keyOnTrack(effect);
  $('deleteKey').disabled = !editable || !exactKey(effect,at);
  $('copyKeyToCursor').disabled = !editable || !source || Boolean(exactKey(effect,at));
  $('keyStrength').disabled = !editable || $('keyEase').value === 'linear';
  for (const marker of $('timelineKeys').querySelectorAll('button')) {
    marker.disabled = busy || beforeMode;
    marker.setAttribute('aria-pressed', String(Number(marker.dataset.at) === source?.at));
  }
}

function keyAnchor(position) {
  const marker = $('keyAnchor');
  marker.hidden = !position;
  if (position) {
    marker.style.left = `${position[0]/10.8}%`;
    marker.style.top = `${position[1]/19.2}%`;
  }
}

function syncKeys() {
  const effect = project?.timeline.effects[selectedEffect];
  $('keyEditor').hidden = !canAnimate(effect);
  syncKeyActions();
  if (!canAnimate(effect)) {
    keyAnchor(null);
    return;
  }
  const active = activeKeyEffect();
  $('keyForm').hidden = !active;
  for (const id of ['keyAngle','keyOpacity']) $(id).closest('label').hidden = effect.variant === 'source-zoom';
  if (!active) {
    keyAnchor(null);
    return;
  }
  const at = keyTime(effect);
  $('keyTime').textContent = clock(at);
  const key = exactKey(effect,at);
  $('keyEase').value = key?.ease ?? 'linear';
  $('keyStrength').value = 100*(key?.ease_strength ?? 1);
  syncKeyActions();
  const [x,y,scale,angle,opacity] = effectPose(effect, at);
  const values = [x,y,scale*100,angle,opacity*100];
  keyInputs.forEach((id,i) => { $(id).value = six(values[i]); });
  keyAnchor(animateInFrame && !beforeMode ? values : null);
}

function saveKey(at, values, index = selectedEffect, easing = {}) {
  const [x,y,scale,angle,opacity] = values;
  return commit({kind:'keyframe-save', index, at, x,y,scale,angle,opacity, ...easing}, at);
}

$('keyDrag').addEventListener('click', () => {
  if (!activeKeyEffect()) return;
  animateInFrame = !animateInFrame;
  $('keyDrag').setAttribute('aria-pressed', String(animateInFrame));
  $('portrait').dataset.keying = animateInFrame;
  syncKeys();
});
$('keyForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const effect = activeKeyEffect();
  if (!effect || beforeMode) return;
  const [x,y,scale,angle,opacity] = keyInputs.map((id) => $(id).valueAsNumber);
  const ease = $('keyEase').value;
  const ease_strength = ease === 'linear' ? 1 : $('keyStrength').valueAsNumber/100;
  run(() => saveKey(keyTime(effect), [x,y,scale/100,angle,opacity/100], selectedEffect, {ease,ease_strength}));
});
$('deleteKey').addEventListener('click', () => {
  const effect = activeKeyEffect();
  if (effect) run(() => commit({kind:'keyframe-delete', index:selectedEffect, at:keyTime(effect)}));
});

function arm(preset, files = []) {
  video.pause();
  updatePlay();
  placement = {preset, files};
  $('vfxPlacement').hidden = false;
  $('portrait').dataset.placing = 'true';
}

function cancelPlacement() {
  placement = null;
  $('vfxPlacement').hidden = true;
  $('portrait').dataset.placing = 'false';
}
$('cancelPlacement').addEventListener('click', cancelPlacement);
for (const button of document.querySelectorAll('[data-vfx-preset]')) {
  button.addEventListener('click', () => {
    const preset = button.dataset.vfxPreset;
    $('phoneAssets').hidden = preset !== 'phones';
    $('focusAssets').hidden = preset !== 'focus';
    if (preset === 'phones' || preset === 'focus') cancelPlacement();
    else arm(preset);
  });
}
$('armPhones').addEventListener('click', () => {
  const files = [...$('vfxScreens').files];
  if (files.length < 1 || files.length > 3) return message('Выберите от одного до трёх скриншотов.', true);
  arm('phones', files);
});

$('addFocus').addEventListener('click', () => {
  const file = $('focusFile').files[0];
  if (!file) return message('Загрузите скриншот или графику.',true);
  run(() => insertVfx({preset:'focus',files:[file]},undefined));
});

async function uploadScreen(file) {
  const image = await imageBytes(file);
  const stored = await api('/api/vfx/image', {revision:project.revision, filename:file.name, image});
  return {image:stored.image,label:file.name.replace(/\.[^.]+$/, '').slice(0,44) || 'Экран'};
}

async function insertVfx(request, position) {
  const minimum = request.preset === 'phones' ? .96*(request.files.length-1)+1.46 : request.preset === 'focus' ? 1.2 : .85;
  const start = six(time);
  const remaining = project.duration-start;
  if (remaining < minimum-1e-6) throw new Error('Поставьте курсор раньше, чтобы эффект успел появиться.');
  const length = Math.min(remaining, ['phones','focus'].includes(request.preset) ? 4.8 : 3.2);
  const screens = [];
  for (const file of request.files) {
    message('Загружаю скриншот…');
    screens.push(await uploadScreen(file));
  }
  const previous = selectedEffect;
  selectedEffect = project.timeline.effects.length;
  try {
    await commit({kind:'effect-add', preset:request.preset, position, start, end:start+length, screens}, start);
    workspaceTab('effect');
  } catch (error) {
    selectedEffect = previous;
    throw error;
  }
}

function effectLabel(effect) {
  if (effect.variant === 'source-zoom') return 'Зум';
  if (effect.type === 'transition') return referenceKinds[effect.variant] ?? 'Графический вайп';
  return effect.title || effect.url || effect.nodes?.[0]?.label || effect.type;
}

let focusDraft;
let focusMode;
let focusDrag;

function focusSlots(effect) {
  return effect?.type === 'browser' && !effect.variant && Array.isArray(effect.shots) ?
    effect.shots.flatMap((shot,i) => i>0 && shot.transition === 'focus' ? [i] : []) : [];
}

function closeFocusStage() {
  focusMode = null;
  focusDrag = null;
  $('focusStage').hidden = true;
  $('focusClose').hidden = true;
}

function readFocus(effect, slot) {
  const shot = effect.shots[slot];
  return {index:selectedEffect,shot:slot,wide:effect.shots[slot-1].crop ?? null,detail:shot.crop ?? null,
    at:shot.at,seconds:shot.transition_seconds ?? .32,ease:shot.focus_ease ?? 'ease-in-out'};
}

function syncFocusFields(effect) {
  closeFocusStage();
  const slots = focusSlots(effect);
  $('focusForm').hidden = !slots.length;
  if (!slots.length) {
    focusDraft = null;
    return;
  }
  const slot = focusDraft?.index === selectedEffect && slots.includes(focusDraft.shot) ? focusDraft.shot : slots[0];
  const list = $('focusPair');
  list.replaceChildren(...slots.map(i => option(i, `${clock(effect.shots[i].at)} · ${effect.shots[i].label || 'Деталь'}`)));
  list.value = slot;
  focusDraft = readFocus(effect,slot);
  $('focusAt').value = focusDraft.at;
  $('focusSeconds').value = focusDraft.seconds;
  $('focusEase').value = focusDraft.ease;
  $('focusHint').textContent = 'Для выбора области откройте «Общий план» или «Деталь».';
}

function showFocusStage(mode) {
  if (!focusDraft || beforeMode || busy) return;
  video.pause();
  updatePlay();
  const {index,shot} = focusDraft;
  focusMode = mode;
  $('focusStage').hidden = false;
  $('focusClose').hidden = false;
  $('focusHint').textContent = mode === 'wide' ? 'Выделите общий план. Пунктир показывает видимую часть.' : 'Выделите деталь. Пунктир показывает видимую часть.';
  const src = `/focus-image/${index}/${shot}?revision=${project.revision}`;
  if ($('focusImage').getAttribute('src') !== src) $('focusImage').src = src;
  else drawFocusRegion(focusDraft[mode]);
}

function focusImageArea() {
  const image = $('focusImage'), rect = $('focusStage').getBoundingClientRect();
  if (!image.complete || !image.naturalWidth) return null;
  const scale = Math.min(rect.width/image.naturalWidth,rect.height/image.naturalHeight);
  return {rect,scale,x:(rect.width-image.naturalWidth*scale)/2,y:(rect.height-image.naturalHeight*scale)/2,
    width:image.naturalWidth,height:image.naturalHeight};
}

function drawFocusRegion(crop) {
  const region = $('focusRectangle'), effective = $('focusEffective'), area = focusImageArea();
  region.hidden = !area || !focusMode;
  effective.hidden = region.hidden;
  if (region.hidden) return;
  const {scale,x,y,width,height} = area;
  const [l,t,r,b] = crop ?? [0,0,width,height];
  const placeBox = (node,left,top,w,h) => Object.assign(node.style,{
    left:`${x+left*scale}px`,top:`${y+top*scale}px`,width:`${w*scale}px`,height:`${h*scale}px`});
  placeBox(region,l,t,r-l,b-t);
  const effect = project.timeline.effects[focusDraft.index];
  const [vx,vy,vr,vb] = effect.box ?? [60,224,1020,1360];
  const aspect = (vr-vx-36)/(vb-vy-258);
  const w = Math.min(r-l,(b-t)*aspect), h = w/aspect;
  placeBox(effective,(l+r-w)/2,(t+b-h)/2,w,h);
}

function focusPoint(event) {
  const area = focusImageArea();
  if (!area) return null;
  const clampPixel = (n,limit) => Math.round(Math.max(0,Math.min(limit,n)));
  return [clampPixel((event.clientX-area.rect.left-area.x)/area.scale,area.width),
    clampPixel((event.clientY-area.rect.top-area.y)/area.scale,area.height)];
}

function draftRegion(from,to) {
  return [Math.min(from[0],to[0]),Math.min(from[1],to[1]),Math.max(from[0],to[0]),Math.max(from[1],to[1])];
}

$('focusStage').addEventListener('pointerdown', event => {
  event.stopPropagation();
  if (!focusMode || busy || beforeMode || event.button !== 0) return;
  const point = focusPoint(event);
  if (!point) return;
  focusDrag = {id:event.pointerId,from:point};
  $('focusStage').setPointerCapture(event.pointerId);
});
$('focusStage').addEventListener('pointermove', event => {
  if (focusDrag?.id === event.pointerId) {
    const point = focusPoint(event);
    if (point) drawFocusRegion(draftRegion(focusDrag.from,point));
  }
});
$('focusStage').addEventListener('pointerup', event => {
  if (focusDrag?.id !== event.pointerId) return;
  const point = focusPoint(event);
  if (point) {
    const region = draftRegion(focusDrag.from,point);
    if (region[2]-region[0]>=16 && region[3]-region[1]>=16) focusDraft[focusMode] = region;
  }
  focusDrag = null;
  drawFocusRegion(focusDraft[focusMode]);
});
$('focusStage').addEventListener('pointercancel', () => {
  focusDrag = null;
  if (focusMode) drawFocusRegion(focusDraft[focusMode]);
});
$('focusImage').addEventListener('load', () => { if (focusMode) drawFocusRegion(focusDraft[focusMode]); });
$('focusImage').addEventListener('error', () => { if (focusMode) message('Исходное изображение недоступно.',true); });
new ResizeObserver(() => { if (focusMode) drawFocusRegion(focusDraft[focusMode]); }).observe($('focusStage'));
$('focusWide').addEventListener('click', () => showFocusStage('wide'));
$('focusDetail').addEventListener('click', () => showFocusStage('detail'));
$('focusClose').addEventListener('click', closeFocusStage);
$('focusPair').addEventListener('change', () => {
  const effect = project.timeline.effects[selectedEffect];
  const slot = Number($('focusPair').value);
  focusDraft = readFocus(effect,slot);
  syncFocusFields(effect);
});
$('focusForm').addEventListener('submit', event => {
  event.preventDefault();
  if (!focusDraft || beforeMode) return;
  const at=$('focusAt').valueAsNumber, seconds=$('focusSeconds').valueAsNumber;
  const ease=$('focusEase').value, changes={...focusDraft,at,seconds,ease};
  run(() => commit({kind:'focus-update',...changes},at+seconds/2));
});

function focusMarker(effect, slot, edge) {
  const shot = effect.shots[slot];
  const start = shot.at, duration = shot.transition_seconds ?? .32;
  const at = edge === 'start' ? start : start+duration;
  const marker = document.createElement('button');
  marker.type = 'button';
  marker.className = 'focus-marker';
  marker.dataset.edge = edge;
  marker.dataset.shot = slot;
  marker.textContent = edge === 'start' ? '⇥' : '⇤';
  marker.setAttribute('aria-label', `${edge === 'start' ? 'Начало' : 'Конец'} приближения ${clock(at)}`);
  marker.style.left = `${100*at/project.duration}%`;
  const previous = effect.shots[slot-1].at;
  const next = effect.shots[slot+1]?.at ?? effect.end;
  const constrained = value => {
    const frame = 1/project.fps;
    return edge === 'start' ?
      Math.max(previous+frame,Math.min(next-duration-frame,value)) :
      Math.max(start+.1,Math.min(next-frame,start+3,value));
  };
  const submit = to => {
    if (Math.abs(to-at)<1e-6) return;
    const draft = focusDraft?.index === selectedEffect && focusDraft.shot === slot ?
      {...focusDraft,ease:$('focusEase').value} : readFocus(effect,slot);
    const newStart = edge === 'start' ? to : start;
    const seconds = edge === 'end' ? to-start : duration;
    focusDraft = {...draft,at:six(newStart),seconds:six(seconds)};
    run(async () => {
      try {
        await commit({kind:'focus-update',...focusDraft},newStart+seconds/2);
      } catch (error) {
        syncFocusFields(effect);
        drawKeyTrack(effect);
        throw error;
      }
    }).then(() => {
      $('timelineKeys').querySelector(`.focus-marker[data-shot="${slot}"][data-edge="${edge}"]`)?.focus({preventScroll:true});
    });
  };
  let drag, skipClick = false;
  marker.addEventListener('pointerdown', event => {
    if (busy || beforeMode || event.button !== 0) return;
    marker.setPointerCapture(event.pointerId);
    drag = {x:event.clientX, to:at};
  });
  marker.addEventListener('pointermove', event => {
    if (!drag || (!drag.moved && Math.abs(event.clientX-drag.x)<3)) return;
    drag.moved = true;
    const seconds = at+(event.clientX-drag.x)*project.duration/montageScale.clientWidth;
    drag.to = constrained(Math.round(seconds*project.fps)/project.fps);
    marker.style.left = `${100*drag.to/project.duration}%`;
  });
  const reset = () => { drag=null; marker.style.left=`${100*at/project.duration}%`; };
  marker.addEventListener('pointerup', () => {
    const drop = drag;
    reset();
    if (!drop?.moved) return;
    skipClick = true;
    setTimeout(() => {skipClick=false;},0);
    submit(drop.to);
  });
  marker.addEventListener('pointercancel',reset);
  marker.addEventListener('lostpointercapture',reset);
  marker.addEventListener('click', () => {
    if (skipClick || busy || beforeMode) return;
    focusDraft = readFocus(effect,slot);
    syncFocusFields(effect);
    workspaceTab('effect');
    run(() => seek(edge === 'start' ? start : start+duration));
  });
  marker.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key) || busy || beforeMode) return;
    event.preventDefault();
    event.stopPropagation();
    submit(constrained(at+(event.key === 'ArrowLeft' ? -1 : 1)/project.fps));
  });
  return marker;
}

function effectFields() {
  const effect = project.timeline.effects[selectedEffect];
  $('effectForm').hidden = !effect;
  syncGraphicsFont(effect);
  syncFocusFields(effect);
  const metric = effect?.variant === 'editorial-stat';
  $('metricForm').hidden = !metric;
  if (metric) {
    const fields = $('metricForm').elements;
    const item = effect.items[0];
    fields.namedItem('title').value = effect.title;
    fields.namedItem('source_label').value = effect.source_label;
    fields.namedItem('value').value = item.value;
    fields.namedItem('unit').value = item.unit ?? '';
    fields.namedItem('theme').value = effect.theme ?? 'graphite';
    fields.namedItem('approximate').checked = item.approximate ?? false;
  }
  drawKeyTrack(effect);
  syncKeys();
  if (!effect) return;
  $('effectStart').value = effect.start;
  $('effectEnd').value = effect.end;
  $('effectOrder').value = effect.z_index ?? 0;
  $('effectPlane').value = effect.plane ?? (effect.type === 'spotlight' ? 'behind' : 'front');
  $('effectPlane').disabled = ['orbit', 'spotlight'].includes(effect.type) || ['source-zoom','dip-dark','dip-light'].includes(effect.variant);
  $('effectTransitionLabel').hidden = effect.type !== 'transition';
  $('effectTransition').value = ['dip-dark','dip-light'].includes(effect.variant) ? effect.variant : 'wipe';
  for (const button of $('timelineTracks').querySelectorAll('[data-effect]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.effect) === selectedEffect));
  }
}

function effectBar(effect, index, track) {
  const label = effectLabel(effect);
  const bar = document.createElement('button');
  bar.type = 'button';
  bar.textContent = label;
  bar.className = 'vfx-clip';
  bar.dataset.effect = index;
  bar.style.left = `${100*effect.start/project.duration}%`;
  bar.style.width = `${100*(effect.end-effect.start)/project.duration}%`;
  bar.title = `${clock(effect.start)}–${clock(effect.end)} · ${label}`;
  let origin;
  let moved = false;
  let draftStart = effect.start;
  let ignoreClick = false;
  bar.addEventListener('pointerdown', (event) => {
    if (busy || beforeMode || event.button !== 0) return;
    video.pause();
    updatePlay();
    origin = event.clientX;
    draftStart = effect.start;
    moved = false;
    bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener('pointermove', (event) => {
    if (origin === undefined) return;
    const dx = event.clientX - origin;
    if (!moved && Math.abs(dx) < 4) return;
    moved = true;
    const duration = effect.end - effect.start;
    const snapped = Math.round((effect.start + dx*project.duration/track.clientWidth)*project.fps)/project.fps;
    draftStart = Math.min(project.duration-duration, Math.max(0, snapped));
    bar.style.left = `${100*draftStart/project.duration}%`;
    bar.title = `${clock(draftStart)} · ${label}`;
  });
  bar.addEventListener('pointerup', () => {
    origin = undefined;
    if (!moved) return;
    ignoreClick = true;
    selectedEffect = index;
    run(async () => {
      try {
        await commit({kind:'effect-timing', index, start:draftStart,
          end:draftStart+effect.end-effect.start}, draftStart);
      } catch (error) {
        syncTimeline();
        throw error;
      }
    });
    setTimeout(() => { ignoreClick = false; }, 0);
  });
  bar.addEventListener('pointercancel', () => {
    origin = undefined;
    syncTimeline();
  });
  bar.addEventListener('click', () => {
    if (ignoreClick || busy || beforeMode) return;
    selectedEffect = index;
    workspaceTab('effect');
    effectFields();
    run(async () => {
      const cursor = time >= effect.start && time < effect.end ? time : effect.start;
      await seek(cursor);
      const layer = activeLayers().find(({value}) => value.split(':')[1] === String(index));
      if (layer) chooseLayer(layer.value);
    });
  });
  return bar;
}

function syncTimeline() {
  const effects = project.timeline.effects;
  if (selectedEffect !== null && selectedEffect >= effects.length) selectedEffect = null;
  $('emptyTimeline').hidden = effects.length > 0;
  const lanes = [];
  const endTimes = [];
  const ordered = effects.map((effect,index) => ({effect,index})).sort((a,b) => a.effect.start-b.effect.start);
  for (const {effect,index} of ordered) {
    let position = endTimes.findIndex((end) => end <= effect.start);
    if (position < 0) {
      position = lanes.length;
      const lane = document.createElement('li');
      lane.className = 'vfx-lane';
      lanes.push(lane);
    }
    endTimes[position] = effect.end;
    const lane = lanes[position];
    lane.append(effectBar(effect,index,lane));
  }
  $('timelineTracks').replaceChildren(...lanes);
  $('montage').style.setProperty('--vfx-lanes', Math.max(1, lanes.length));
  effectFields();
}

function effectEdit(event) {
  event.preventDefault();
  if (beforeMode || selectedEffect === null) return;
  const start = $('effectStart').valueAsNumber;
  const end = $('effectEnd').valueAsNumber;
  const transition = $('effectTransitionLabel').hidden ? {} : {transition_variant:$('effectTransition').value};
  run(() => commit({kind:'effect-timing', index:selectedEffect, start, end,
    plane:$('effectPlane').value, z_index:$('effectOrder').valueAsNumber, ...transition}, start));
}

$('effectForm').addEventListener('submit', effectEdit);
$('metricForm').addEventListener('submit', event => {
  event.preventDefault();
  const effect = project.timeline.effects[selectedEffect];
  if (beforeMode || effect?.variant !== 'editorial-stat') return;
  const fields = event.currentTarget.elements;
  const at = time >= effect.start && time < effect.end ? time : effect.start;
  run(() => commit({kind:'metric-content',index:selectedEffect,
    title:fields.namedItem('title').value, value:fields.namedItem('value').valueAsNumber,
    unit:fields.namedItem('unit').value, source_label:fields.namedItem('source_label').value,
    theme:fields.namedItem('theme').value, approximate:fields.namedItem('approximate').checked}, at));
});

$('addEffect').addEventListener('click', () => {
  const preset = $('effectPreset').value;
  const length = Math.min(project.duration, preset === 'address' ? 3 : 2.5);
  const start = Math.max(0, Math.min(time, project.duration-length));
  const previous = selectedEffect;
  selectedEffect = project.timeline.effects.length;
  run(async () => {
    try { await commit({kind:'effect-add', preset, start, end:start+length}, start); }
    catch (error) { selectedEffect = previous; throw error; }
  });
});
$('deleteEffect').addEventListener('click', () => {
  const index = selectedEffect;
  if (index === null) return;
  run(() => commit({kind:'effect-delete', index}));
});
$('duplicateEffect').addEventListener('click', () => {
  const index = selectedEffect;
  const effect = project.timeline.effects[index];
  if (!effect) return;
  const length = effect.end-effect.start;
  const start = Math.max(0, Math.min(effect.end, project.duration-length));
  selectedEffect = project.timeline.effects.length;
  run(async () => {
    try { await commit({kind:'effect-duplicate', index, start, end:start+length}, start); }
    catch (error) { selectedEffect = index; throw error; }
  });
});

function syncProjectTools() {
  const formatter = new Intl.DateTimeFormat('ru', {dateStyle:'short', timeStyle:'medium'});
  const checkpoints = project.checkpoints ?? [];
  const current = checkpoints.find((item) => item.revision === project.revision);
  $('autosaveStatus').textContent = [
    project.recovered ? 'Проект открыт из автосохранения' : 'Автосохранение включено',
    `версия ${project.revision}`,
    current ? formatter.format(new Date(current.saved_at*1000)) : ''
  ].filter(Boolean).join(' · ');
  const selected = $('checkpoint').value;
  const older = checkpoints.filter((item) => item.revision < project.revision);
  $('checkpoint').replaceChildren(option('', older.length ? 'Выберите версию' : 'Предыдущих версий пока нет'),
    ...older.map((item) => option(item.revision,
      `Версия ${item.revision} · ${formatter.format(new Date(item.saved_at*1000))}`)));
  $('checkpoint').value = older.some((item) => String(item.revision) === selected) ? selected : '';
  $('recoverProject').disabled = busy || beforeMode || !$('checkpoint').value;
  const archive = $('archiveDownload');
  if (!archive.hidden && Number(archive.dataset.revision) !== project.revision) {
    $('archiveStatus').textContent = `ZIP готов · версия ${archive.dataset.revision}`;
  }
}

$('checkpoint').addEventListener('change', () => {
  $('recoverProject').disabled = busy || beforeMode || !$('checkpoint').value;
});
$('recoverProject').addEventListener('click', () => {
  if (!$('checkpoint').value || beforeMode) return;
  const checkpoint = Number($('checkpoint').value);
  run(async () => {
    const result = await api('/api/recover', {revision:project.revision, checkpoint});
    project = await api('/api/project');
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    current = null;
    allIssues = null;
    allHead = null;
    $('checkpoint').value = '';
    switchSource(false);
    await seek(time, true);
    message(`Восстановлена версия ${checkpoint} · ${$('status').textContent}`);
  });
});

$('packProject').addEventListener('click', async () => {
  if (packing || !project) return;
  packing = true;
  $('packProject').disabled = true;
  const link = $('archiveDownload');
  const label = $('archiveStatus');
  link.hidden = true;
  label.textContent = 'Собираю проект…';
  try {
    let job = await api('/api/archive', {revision:project.revision});
    while (job.status === 'rendering') {
      label.textContent = `ZIP · ${job.progress}%`;
      await new Promise((resolve) => setTimeout(resolve, 750));
      job = await api(`/api/archive/${job.key}`);
    }
    if (job.status !== 'ready') throw new Error(job.error || 'ZIP не собран.');
    link.href = job.url;
    link.dataset.revision = job.revision;
    link.hidden = false;
    label.textContent = `ZIP готов · версия ${job.revision}`;
  } catch (error) {
    label.textContent = error.message;
  } finally {
    packing = false;
    $('packProject').disabled = busy;
  }
});

function syncAudio() {
  const link = $('exportDownload');
  if (!link.hidden && Number(link.dataset.revision) !== project.revision) {
    $('exportStatus').textContent = `MP4 готов · версия ${link.dataset.revision}`;
  }
  const audio = project.timeline.source_audio ?? {};
  $('sourceGain').value = audio.gain_db ?? 0;
  $('sourceMute').checked = audio.mute ?? false;
}

$('sourceAudio').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!beforeMode) run(() => commit({kind:'source-audio', gain_db:$('sourceGain').valueAsNumber,
    mute:$('sourceMute').checked}));
});

$('exportMp4').addEventListener('click', async () => {
  if (exporting || !project) return;
  exporting = true;
  $('exportMp4').disabled = true;
  $('exportDownload').hidden = true;
  const label = $('exportStatus');
  label.textContent = 'Готовлю экспорт…';
  try {
    const start = $('exportStart').valueAsNumber;
    const end = $('exportEnd').valueAsNumber;
    if (![start, end].every(Number.isFinite)) throw new Error('Укажите начало и конец экспорта.');
    let job = await api('/api/export', {revision:project.revision, width:Number($('exportWidth').value), start, end});
    while (job.status === 'rendering') {
      label.textContent = `Экспорт · ${job.progress}%`;
      await new Promise((resolve) => setTimeout(resolve, 750));
      job = await api(`/api/export/${job.key}`);
    }
    if (job.status !== 'ready') throw new Error(job.error || 'Экспорт не завершён.');
    $('exportDownload').href = job.url;
    $('exportDownload').dataset.revision = job.revision;
    $('exportDownload').hidden = false;
    const width = job.settings.width;
    label.textContent = job.revision === project.revision ? `MP4 готов · ${width} × ${width*16/9}` :
      `MP4 готов · версия ${job.revision}`;
  } catch (error) {
    label.textContent = error.message;
  } finally {
    exporting = false;
    $('exportMp4').disabled = busy;
  }
});

function updateCounter() {
  $('counter').textContent = `${clock(time)} / ${clock(project.duration)}`;
  $('seek').value = time;
  montageCursor();
  trimButtons();
}

function updatePlay() {
  $('playLabel').textContent = video.paused ? 'Смотреть' : 'Пауза';
  $('play').dataset.playing = String(!video.paused);
  drawCapsHandle();
}

async function seek(seconds, refresh = false) {
  closeFocusStage();
  if (refresh || !mediaDuration) syncMedia();
  time = Math.max(0, Math.min((montageFrames()-1)/project.fps, seconds));
  video.pause();
  updatePlay();
  updateCounter();
  const chunk = Math.floor((time + 1e-8) / project.chunk_seconds);
  if (beforeMode) setComparison(false);
  if (refresh || !current || current.chunk !== chunk) {
    message(`Готовлю ${clock(chunk * project.chunk_seconds)}…`);
    const result = await api('/api/preview', {chunk});
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    const report = await api(result.check);
    current = {...result, chunk, report};
    video.src = result.url;
    message(`${clock(result.start)}–${clock(result.end)} · ${result.cached ? 'из кэша' : `${result.count} кадров за ${result.seconds} с`}`);
  }
  video.currentTime = time - current.start;
  if (sourceMode) source.currentTime = time;
  syncCues(false);
  syncLayers(true);
  syncShowcase(refresh);
  syncKeys();
  if (refresh || !$('timelineTracks').dataset.ready) {
    syncTimeline();
    syncAudio();
    syncLookForms();
    syncProjectTools();
    if (project.recovered && !recoverNoticeShown) {
      $('projectTools').open = true;
      workspaceTab('project');
      recoverNoticeShown = true;
    }
    $('timelineTracks').dataset.ready = 'true';
  }
  showIssues();
  drawSelection();
}

function chooseLayer(key) {
  if (![...$('layer').options].some((entry) => entry.value === key)) return false;
  $('layer').value = key;
  layerFields();
  return true;
}

function setComparison(active) {
  closeFocusStage();
  beforeMode = active;
  $('compare').setAttribute('aria-pressed', String(active));
  $('viewLabel').hidden = !active;
  if (!active && current && video.getAttribute('src') !== current.url) video.src = current.url;
  drawSelection();
  syncKeys();
}

$('compare').addEventListener('click', () => run(async () => {
  video.pause();
  updatePlay();
  if (sourceMode) switchSource(false);
  if (beforeMode) setComparison(false);
  else {
    const earlier = await api('/api/preview', {chunk: current.chunk, view:'before'});
    if (earlier.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    video.src = earlier.url;
    setComparison(true);
  }
  video.currentTime = time - current.start;
  message(beforeMode ? `До правки · ${clock(time)}` : `После правки · ${clock(time)}`);
}));

function restoreHistory(action) {
  if (!project?.[`${action}_available`]) return;
  run(async () => {
    const result = await api(`/api/${action}`, {revision:project.revision});
    project = await api('/api/project');
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    const [start,end] = result.interval;
    allIssues = null;
    allHead = null;
    await seek(start === end || (time >= start && time < end) ? time : start, true);
    message(`${action === 'redo' ? 'Повторено' : 'Отменено'} · ${$('status').textContent}`);
  });
}

$('undo').addEventListener('click', () => restoreHistory('undo'));
$('redo').addEventListener('click', () => restoreHistory('redo'));
document.addEventListener('keydown', (event) => {
  const typing = event.target.closest('input, textarea, select, [contenteditable]');
  const action = event.shiftKey ? 'redo' : 'undo';
  if (!typing && !busy && (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === 'z' && project?.[`${action}_available`]) {
    event.preventDefault();
    restoreHistory(action);
  }
});

async function commit(edit, at = time, endpoint = '/api/edit', input = {}) {
  const selectedCue = $('cue').value;
  message(endpoint.endsWith('/generate') ? 'Генерирую иконку…' : 'Сохраняю правку…');
  const result = await api(endpoint, {...input, revision: project.revision, edit});
  project = await api('/api/project');
  if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
  allIssues = null;
  allHead = null;
  switchSource(false);
  await seek(at, true);
  if (edit.kind === 'caption') {
    $('cue').value = selectedCue;
    cueFields();
  }
  message(`Сохранено · ${$('status').textContent}`);
}

const neutralGrade = {exposure:0,contrast:1,saturation:1,warmth:0,tint:0};
const creatorGrades = {
  'legion-bright':{exposure:4,contrast:1.115,saturation:1.23,warmth:3,tint:1},
  'soft-light':{exposure:10,contrast:.94,saturation:1.05,warmth:2,tint:0},
  'cool-contrast':{exposure:1,contrast:1.18,saturation:1.11,warmth:-8,tint:1}
};

$('creatorFilterAmount').addEventListener('input', event => {
  $('creatorFilterAmountLabel').value = `${event.target.value}%`;
});
$('creatorFilterForm').addEventListener('submit', event => {
  event.preventDefault();
  if (beforeMode) return;
  const preset = creatorGrades[$('creatorFilter').value];
  const amount = $('creatorFilterAmount').valueAsNumber/100;
  const color_grade = Object.fromEntries(Object.entries(neutralGrade).map(([field, neutral]) =>
    [field, Math.round((neutral+(preset[field]-neutral)*amount)*1000)/1000]));
  run(() => !$('creatorFilterAllLabel').hidden && $('creatorFilterAll').checked ?
    commit({kind:'project-grade-all',color_grade}) : commitLook({color_grade}));
});

const defaultCaps = {style:'editorial',font_role:'ubuntu-bold',size:96,bottom:1690,
  text:'#fff9ed',accent:'#ff6559',plate_color:'#0c0e13',plate_alpha:225};

const loadedFaces = new Map();
let fontEffect = null;

function fillTypefaceMenu(select, inheritLabel = '') {
  if (select.options.length && select.dataset.inherit === inheritLabel) return;
  const choices = Object.entries(project.typefaces).map(([id, face]) => option(id, face.label));
  if (inheritLabel) choices.unshift(option('', inheritLabel));
  select.replaceChildren(...choices);
  select.dataset.inherit = inheritLabel;
}

async function showTypeface(sample, id, words) {
  const face = project?.typefaces[id];
  if (!face) return;
  sample.textContent = words;
  sample.dataset.font = id;
  const family = 'MotionGate-' + id;
  if (!loadedFaces.has(id)) {
    const font = new FontFace(family, `url("/fonts/${id}")`, {weight: String(face.weight)});
    loadedFaces.set(id, font.load().then(loaded => document.fonts.add(loaded)));
  }
  try {
    await loadedFaces.get(id);
    if (sample.dataset.font === id) {
      sample.style.fontFamily = family;
      sample.style.fontWeight = face.weight;
    }
  } catch {
    loadedFaces.delete(id);
    if (sample.dataset.font === id) sample.textContent = 'Не удалось загрузить образец';
  }
}

function updateCapsSpecimen(cue) {
  if (!project) return;
  const selected = $('cue').value;
  const text = cue?.text || (selected && project.captions[Number(selected)]?.text);
  showTypeface($('capsFontSample'), $('capsTypeface').value, text || 'СЪЁМКА КРУПНЫМ ПЛАНОМ');
}

function updateGraphicsSpecimen() {
  const local = $('graphicsFontScope').value === 'effect';
  const effect = local ? project.timeline.effects[selectedEffect] : null;
  const id = $('graphicsTypeface').value || (local && project.timeline.text_font) || project.look_defaults?.fonts?.display;
  const text = effect?.title || effect?.url || effect?.nodes?.[0]?.label || 'Заголовок и подпись';
  showTypeface($('graphicsFontSample'), project.typefaces[id] ? id : 'ubuntu-bold', text);
}

function syncGraphicsFont(effect) {
  const scope = $('graphicsFontScope');
  const selectable = Boolean(effect && effect.type !== 'transition' && effect.variant !== 'source-zoom');
  scope.querySelector('[value="effect"]').disabled = !selectable;
  if (!selectable || fontEffect !== selectedEffect) scope.value = selectable ? 'effect' : 'project';
  fontEffect = selectedEffect;
  const local = scope.value === 'effect';
  const select = $('graphicsTypeface');
  fillTypefaceMenu(select, local ? 'Наследовать шрифт проекта' : 'Использовать шрифт оформления');
  select.value = (local ? effect : project.timeline).text_font || '';
  updateGraphicsSpecimen();
}

$('capsTypeface').addEventListener('change', () => updateCapsSpecimen());
$('graphicsTypeface').addEventListener('change', updateGraphicsSpecimen);
$('graphicsFontScope').addEventListener('change', () => syncGraphicsFont(project.timeline.effects[selectedEffect]));
$('graphicsFontForm').addEventListener('submit', event => {
  event.preventDefault();
  const local = $('graphicsFontScope').value === 'effect';
  const effect = local && project.timeline.effects[selectedEffect];
  const edit = {kind:'graphics-font', font:$('graphicsTypeface').value || null};
  if (local) edit.index = selectedEffect;
  const at = effect && (time < effect.start || time >= effect.end) ? effect.start : time;
  run(() => commit(edit, at));
});

let lookScope = '';
function targetClip() {
  return montageClips.find(clip => clip.id === lookScope);
}

function gradeSettings() {
  return targetClip()?.look?.color_grade ?? project.timeline.color_grade ?? neutralGrade;
}

function capsSettings() {
  const config = project.look_defaults || {};
  const settings = {...defaultCaps,...config.captions};
  if (config.fonts?.caption) settings.font_role = config.fonts.caption;
  if (!Object.hasOwn(project.typefaces, settings.font_role)) {
    settings.font_role = defaultCaps.font_role;
  }
  for (const key of Object.keys(defaultCaps)) {
    if (typeof defaultCaps[key] === 'string' && defaultCaps[key].startsWith('#') &&
        !/^#[0-9a-f]{6}$/i.test(settings[key])) settings[key] = defaultCaps[key];
  }
  return Object.fromEntries(Object.keys(defaultCaps).map(key => [key,
    targetClip()?.look?.caption_look?.[key] ?? project.timeline.caption_look?.[key] ?? settings[key]]));
}

function syncLookForms() {
  if (lookScope && !targetClip()) lookScope = '';
  for (const id of ['lookScope','referenceLookScope']) {
    const select = $(id);
    select.replaceChildren(option('', 'Весь проект'), ...montageClips.map(clip =>
      option(clip.id, `${clock(clip.start/project.fps)} · ${clip.label}`)));
    select.value = lookScope;
  }
  const clip = targetClip();
  const own = clip?.look;
  const defaults = project.timeline.legion_brand || {background:'source',logo:'classic'};
  setBrandFields('projectBrand', clip ? clip.brand || {} : defaults, clip ? defaults : null);
  $('brandFadeLabel').hidden = !clip || clip.start === 0;
  $('watchBrandJoin').hidden = !clip || clip.start === 0;
  $('brandFade').value = clip?.brand?.fade ?? 0;
  $('applyBrand').textContent = clip ? 'Применить к клипу' : 'Применить ко всему проекту';
  $('creatorFilterAllLabel').hidden = Boolean(clip) || !montageClips.some(item => item.look?.color_grade);
  $('lookSource').textContent = clip ?
    `Цвет: ${own?.color_grade ? 'клип' : 'проект'} · CAPS: ${own?.caption_look ? 'клип' : 'проект'}` :
    'Настройки проекта используются клипами без своих правок.';
  $('inheritGrade').hidden = !own?.color_grade;
  $('inheritCaps').hidden = !own?.caption_look;
  syncLookPresets();
  const grade = gradeSettings();
  for (const key of Object.keys(neutralGrade)) $('gradeForm').elements[key].value = grade[key] ?? neutralGrade[key];
  fillTypefaceMenu($('capsTypeface'));
  for (const [key,value] of Object.entries(capsSettings())) {
    $('capsLookForm').elements[key].value = key === 'plate_alpha' ? Math.round(value*100/255) : value;
  }
  updateCapsSpecimen();
}

function inTargetClip(at, clip) {
  const frame = Math.floor(at*project.fps+1e-7);
  return !clip || (frame >= clip.start && frame < clip.end);
}

function captionPreviewTime(clip = targetClip()) {
  if (inTargetClip(time,clip) && visibleCaps()) return time;
  const candidates = project.captions.map(cue => ({
    frameTime:Math.ceil(cue.start*project.fps-1e-6)/project.fps, end:cue.end
  })).filter(cue => cue.frameTime < cue.end && inTargetClip(cue.frameTime,clip));
  return (candidates.find(cue => cue.frameTime >= time) || candidates[0])?.frameTime ??
    (clip ? clip.start/project.fps : time);
}

function lookPreviewTime(captions) {
  const clip = targetClip();
  if (captions) return captionPreviewTime(clip);
  return inTargetClip(time,clip) ? time : clip.start/project.fps;
}

function commitLook(look, captions = false) {
  const clip = targetClip();
  const edit = clip ? {kind:'clip-look',clip:clip.id,look} : {kind:'project-look',look};
  return commit(edit,lookPreviewTime(captions));
}

function selectLookScope(id, panel) {
  lookScope = id;
  if (panel) workspaceTab(panel);
  syncLookForms();
  const at = lookPreviewTime($('tab-caps').getAttribute('aria-selected') === 'true');
  if (at !== time) run(() => seek(at));
  else drawCapsHandle();
}
for (const id of ['lookScope','referenceLookScope']) {
  $(id).addEventListener('change', event => selectLookScope(event.target.value));
}
$('editClipLook').addEventListener('click', () => selectLookScope(selectedClip,'look'));
for (const [id,inherit] of [['inheritGrade','color_grade'],['inheritCaps','caption_look']]) {
  $(id).addEventListener('click', () => {
    const clip = targetClip();
    if (clip) run(() => commit({kind:'clip-look',clip:clip.id,inherit},lookPreviewTime(inherit === 'caption_look')));
  });
}

function selectedLookPreset() {
  return project?.look_presets?.find(preset => preset.id === $('lookPresets').value);
}

function syncLookPresets() {
  const select = $('lookPresets');
  const id = select.value;
  select.replaceChildren(option('', 'Выберите пресет'),...(project.look_presets || []).map(preset => option(preset.id,preset.name)));
  select.value = [...select.options].some(entry => entry.value === id) ? id : '';
  updatePresetButtons();
}
function updatePresetButtons() {
  const inactive = !selectedLookPreset();
  for (const id of ['applyLookPreset','deleteLookPreset','downloadLookPreset']) $(id).disabled = inactive;
}
$('lookPresets').addEventListener('change',updatePresetButtons);
$('lookPresetForm').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('lookPresetName').value.trim();
  const look = {color_grade:gradeSettings(),caption_look:capsSettings()};
  run(async () => {
    await commit({kind:'look-preset-save',name,look});
    $('lookPresetName').value = '';
    $('lookPresets').value = project.look_presets.find(preset => preset.name === name).id;
    updatePresetButtons();
  });
});
$('applyLookPreset').addEventListener('click', () => {
  const preset = selectedLookPreset();
  if (preset) run(() => commitLook(preset.look, $('tab-caps').getAttribute('aria-selected') === 'true'));
});
$('deleteLookPreset').addEventListener('click', () => {
  const preset = selectedLookPreset();
  if (preset) run(() => commit({kind:'look-preset-delete',id:preset.id}));
});
$('downloadLookPreset').addEventListener('click', () => {
  const preset = selectedLookPreset();
  if (!preset) return;
  const {name,look} = preset;
  const url = URL.createObjectURL(new Blob([JSON.stringify({format:'motiongate-look@1',name,look},null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'motiongate-look.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
});
$('importLookPreset').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  run(async () => {
    if (file.size > 64*1024) throw new Error('Выберите пресет JSON до 64 КБ.');
    let preset;
    try { preset = JSON.parse(await file.text()); }
    catch (_) { throw new Error('Не удалось прочитать пресет JSON.'); }
    if (preset?.format !== 'motiongate-look@1') throw new Error('Нужен JSON-пресет MotionGate.');
    await commit({kind:'look-preset-save',name:preset.name,look:preset.look});
  });
});

$('gradeForm').addEventListener('submit', event => {
  event.preventDefault();
  const color_grade = Object.fromEntries(Object.keys(neutralGrade).map(key =>
    [key, $('gradeForm').elements[key].valueAsNumber]));
  run(() => commitLook({color_grade}));
});
$('neutralGrade').addEventListener('click', () =>
  run(() => commitLook({color_grade:neutralGrade})));
$('capsLookForm').addEventListener('submit', event => {
  event.preventDefault();
  const fields = $('capsLookForm').elements;
  const caption_look = Object.fromEntries(Object.keys(defaultCaps).map(key =>
    [key, typeof defaultCaps[key] === 'number' ? fields[key].valueAsNumber : fields[key].value]));
  const oldAlpha = capsSettings().plate_alpha;
  caption_look.plate_alpha = caption_look.plate_alpha === Math.round(oldAlpha*100/255) ?
    oldAlpha : Math.round(caption_look.plate_alpha*255/100);
  run(() => commitLook({caption_look},true));
});

let capsDrag;
const capsHandle = $('capsHandle');
function visibleCaps() {
  return activeItems().find(item => item.id.startsWith('caption:'));
}
function drawCapsHandle() {
  const item = visibleCaps();
  const show = !busy && !beforeMode && !sourceMode && video.paused && item &&
    inTargetClip(time,targetClip()) &&
    $('tab-caps').getAttribute('aria-selected') === 'true';
  $('capsHandle').hidden = !show;
  if (show && !capsDrag) place($('capsHandle'),item.bounds);
}
function moveVisibleCaps(bottom) {
  const id = visibleCaps()?.id;
  const index = project.captions.findIndex(cue => `caption:${cue.start.toFixed(6)}` === id);
  if (index < 0) return;
  $('cue').value = String(index);
  run(() => commit({kind:'caption-position',index,bottom:Math.round(bottom)}));
}
function limitCapsBottom(box,bottom) {
  return Math.min(1920,Math.max(240,box[3]-box[1]+8,bottom));
}
capsHandle.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary || busy) return;
  event.stopPropagation();
  const box = visibleCaps()?.bounds;
  if (!box) return;
  capsDrag = {box, start:inDesign(event)[1], bottom:box[3]};
  capsHandle.setPointerCapture(event.pointerId);
});
capsHandle.addEventListener('pointermove', event => {
  if (!capsDrag || !capsHandle.hasPointerCapture(event.pointerId)) return;
  event.stopPropagation();
  const {box,start} = capsDrag;
  capsDrag.bottom = limitCapsBottom(box,box[3]+inDesign(event)[1]-start);
  place(capsHandle,box.map((value,index) => index%2 ? value+capsDrag.bottom-box[3] : value));
});
capsHandle.addEventListener('pointerup', event => {
  if (!capsDrag) return;
  event.stopPropagation();
  const {box,bottom} = capsDrag;
  capsDrag = null;
  if (Math.abs(bottom-box[3]) >= 1) moveVisibleCaps(bottom);
  else drawCapsHandle();
});
capsHandle.addEventListener('lostpointercapture', () => {
  capsDrag = null;
  drawCapsHandle();
});
capsHandle.addEventListener('keydown', event => {
  if (!['ArrowUp','ArrowDown'].includes(event.key) || busy) return;
  const box = visibleCaps()?.bounds;
  if (!box) return;
  event.preventDefault();
  const delta = (event.shiftKey ? 32 : 8)*(event.key === 'ArrowUp' ? -1 : 1);
  moveVisibleCaps(limitCapsBottom(box,box[3]+delta));
});

$('caption').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = (id) => $(id).value === '' ? null : $(id).valueAsNumber;
  run(() => commit({kind: 'caption', index: Number($('cue').value),
    words: [...$('words').querySelectorAll('input')].map((input) => input.value.trim()),
    size: value('captionSize'), bottom: value('captionBottom'), compact: $('compactCue').checked}));
});

function phraseEdit(kind, fields, offset = 0) {
  const index = Number($('cue').value);
  const cue = project.captions[index];
  if (cue) run(() => commit({kind, index, ...fields}, cue.start + offset));
}

$('splitCue').addEventListener('click', () => {
  const after = Number($('splitAfter').value);
  const cue = project.captions[Number($('cue').value)];
  if (cue?.words[after]) phraseEdit('caption-split', {after}, cue.words[after].start - cue.start);
});
$('mergeCue').addEventListener('click', () => phraseEdit('caption-merge', {}));
$('moveBoundary').addEventListener('click', () => {
  const boundary = $('cueBoundary').valueAsNumber;
  if (!Number.isFinite(boundary)) return message('Введите таймкод смены реплик.', true);
  const cue = project.captions[Number($('cue').value)];
  if (cue) phraseEdit('caption-boundary', {boundary}, boundary - cue.start);
});
$('showHead').addEventListener('change', drawHead);

function layerEdit() {
  const selected = layerSelection();
  if (!selected) return;
  const {index, layer, key, graphic, slot} = selected;
  const title = $('layerTitle').value;
  const [x, y, w, h] = numbers();
  let edit;
  if (key === 'source-crop') edit = {kind: 'source-crop', chunk: current.chunk, crop: [x, y, w, h].map((n) => n / 100)};
  else if (graphic) edit = {kind:'graphic-item', index, item: slot, title, box:[x,y,x+w,y+h],
    detail:$('graphicDetail').value, at:$('graphicAt').valueAsNumber, icon:$('graphicIcon').value,
    image:$('graphicImage').value, origin:$('graphicOrigin').value, source:$('graphicSource').value};
  else if (!layer) edit = {kind: 'panel', index, title, box: [x, y, x + w, y + h]};
  else if (layer.kind === 'presenter') edit = {kind: 'crop', index, layer: layer.id, crop: [x, y, w, h].map((n) => n / 100), fit: $('fit').value};
  else {
    const [prevX, prevY, prevW, prevH] = JSON.parse($('layerForm').dataset.anchor);
    const zoom = Number($('layerForm').dataset.zoom);
    edit = {kind: 'layer', index, layer: layer.id, title,
      offset: [(x - prevX) / zoom, (y - prevY) / zoom], scale: [w / prevW, h / prevH]};
  }
  return edit;
}

$('layerForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const edit = layerEdit();
  if (edit && !beforeMode) run(() => commit(edit));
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

const portrait = $('portrait');
let drag;

function inDesign(event) {
  const rect = portrait.getBoundingClientRect();
  return [(event.clientX - rect.left) * 1080 / rect.width,
    (event.clientY - rect.top) * 1920 / rect.height];
}

function turn(x, y, degrees) {
  const angle = degrees * Math.PI / 180;
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}

function pick(x, y) {
  return activeItems().filter((item) => item.hit).sort((a,b) => b.order-a.order).find((item) => {
    const [left, top, right, bottom] = item.bounds;
    if (x < left || x > right || y < top || y > bottom) return false;
    if (item.corners) return item.corners.every(([ax,ay],i) => {
      const [bx,by] = item.corners[(i+1)%4];
      return (bx-ax)*(y-ay)-(by-ay)*(x-ax) >= -1e-6;
    });
    if (!item.angle) return true;
    const [bx,by,w,h] = item.box;
    const [dx,dy] = turn(x-bx-w/2,y-by-h/2,item.angle);
    return Math.abs(dx) <= w/2 && Math.abs(dy) <= h/2;
  });
}

function drawSize(dx, dy) {
  const [x,y,w,h] = drag.values;
  const [localX,localY] = turn(dx,dy,drag.angle);
  const sx = drag.corner.endsWith('e') ? 1 : -1;
  const sy = drag.corner.startsWith('s') ? 1 : -1;
  const w2 = Math.max(drag.minW, Math.min(drag.maxW,w+sx*localX));
  const h2 = Math.max(drag.minH, Math.min(drag.maxH,h+sy*localY));
  const [cx,cy] = turn(sx*(w2-w)/2,sy*(h2-h)/2,-drag.angle);
  const box = [x+(w-w2)/2+cx,y+(h-h2)/2+cy,w2,h2];
  $('coordinates').querySelectorAll('input').forEach((input,i) => {input.value = rounded(box[i]);});
  drawSelection(true);
}

portrait.addEventListener('pointerdown', (event) => {
  if (busy || beforeMode || event.button !== 0 || !event.isPrimary) return;
  const [x,y] = inDesign(event);
  if (placement) {
    const request = placement;
    cancelPlacement();
    run(() => insertVfx(request, [Math.round(x),Math.round(y)]));
    return;
  }
  if (animateInFrame && activeKeyEffect() && !sourceMode) {
    video.pause();
    updatePlay();
    const effect = activeKeyEffect();
    const at = keyTime(effect);
    keyGesture = {id:event.pointerId, x,y, at, index:selectedEffect, values:effectPose(effect,at)};
    portrait.setPointerCapture(event.pointerId);
    return;
  }
  const corner = event.target.dataset.corner;
  const move = event.target === $('move');
  if (!corner && !move) {
    if (sourceMode) return;
    const hit = pick(x,y);
    if (!hit) {
      chooseLayer('');
      return;
    }
    video.pause();
    updatePlay();
    const effectIndex = Number(hit.id.split(':')[1]);
    if (canAnimate(project.timeline.effects[effectIndex])) {
      selectedEffect = effectIndex;
      effectFields();
    }
    if (hit.id.startsWith('focus:')) {
      selectedEffect = effectIndex;
      effectFields();
      workspaceTab('effect');
      return;
    }
    if (hit.id.startsWith('metric:')) {
      workspaceTab('effect');
      return;
    }
    if (hit.id.startsWith('phone:')) return;
    workspaceTab('effect');
    chooseLayer(hit.id);
  }
  const chosen = layerSelection();
  if (!chosen?.item) return;
  video.pause();
  updatePlay();
  const node = chosen.key.startsWith('node:');
  const minHeight = chosen.graphic ? (node ? ($('graphicDetail').value.trim() ? 116 : 78) : 150) :
    chosen.effect?.variant === 'editorial' ? 173+44*(chosen.effect.lines?.length || 0) : 180;
  const values = numbers();
  const projected = chosen.item.base_bounds ? effectPose(chosen.effect,time) : null;
  drag = {x,y,values,corner,projected,moved:false,id:event.pointerId,angle:chosen.item.angle || 0,
    minW:chosen.graphic ? (node ? 140 : 96) : chosen.layer ? Math.max(18,values[2]*.1) : 240,
    minH:chosen.layer ? Math.max(18,values[3]*.1) : minHeight,
    maxW:chosen.layer ? Math.min(3240,values[2]*5) : 2160,
    maxH:chosen.layer ? Math.min(5760,values[3]*5) : 3840};
  portrait.setPointerCapture(event.pointerId);
});

portrait.addEventListener('pointermove', (event) => {
  const [x,y] = inDesign(event);
  if (keyGesture && keyGesture.id === event.pointerId) {
    const {values} = keyGesture;
    keyAnchor([values[0]+x-keyGesture.x, values[1]+y-keyGesture.y]);
    return;
  }
  if (!drag) {
    portrait.dataset.draggable = !busy && !beforeMode && !sourceMode && Boolean(pick(x,y));
    return;
  }
  if (event.pointerId !== drag.id) return;
  let dx = x-drag.x, dy = y-drag.y;
  if (!drag.moved && Math.hypot(dx,dy) < 9) return;
  drag.moved = true;
  portrait.dataset.dragging = true;
  if (drag.projected) {
    const [, , scale, angle] = drag.projected;
    [dx,dy] = turn(dx/scale,dy/scale,-angle);
  }
  if (drag.corner) drawSize(dx,dy);
  else moveDraft(dx/(sourceMode ? 10.8 : 1),dy/(sourceMode ? 19.2 : 1),drag.values);
});

function endDrag(event, commitDrag) {
  if (keyGesture && event.pointerId === keyGesture.id) {
    const gesture = keyGesture;
    keyGesture = null;
    const [x,y] = inDesign(event);
    const dx = x-gesture.x, dy = y-gesture.y;
    if (commitDrag && Math.hypot(dx,dy) >= 8) {
      const [ox,oy,...rest] = gesture.values;
      run(async () => {
        try { await saveKey(gesture.at, [Math.round(ox+dx), Math.round(oy+dy), ...rest], gesture.index); }
        finally { syncKeys(); }
      });
    } else syncKeys();
    return;
  }
  if (!drag || event.pointerId !== drag.id) return;
  const finished = drag;
  drag = null;
  portrait.dataset.dragging = false;
  if (!finished.moved) return;
  if (commitDrag) {
    const edit = layerEdit();
    if (edit) run(async () => {
      try { await commit(edit); }
      catch (error) { layerFields(); throw error; }
    });
  } else layerFields();
}

portrait.addEventListener('pointerup', (event) => endDrag(event,true));
portrait.addEventListener('pointercancel', (event) => endDrag(event,false));
portrait.addEventListener('lostpointercapture', (event) => endDrag(event,false));
for (const handle of portrait.querySelectorAll('.corner')) {
  handle.addEventListener('keydown', (event) => {
    const offsets = {ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};
    if (!offsets[event.key] || busy || beforeMode) return;
    event.preventDefault();
    const [x,y,w,h] = numbers();
    const right = handle.dataset.corner.endsWith('e');
    const bottom = handle.dataset.corner.startsWith('s');
    const [dx,dy] = offsets[event.key];
    const values = [x+(right ? 0 : dx),y+(bottom ? 0 : dy),w+(right ? dx : -dx),h+(bottom ? dy : -dy)];
    $('coordinates').querySelectorAll('input').forEach((input,i) => {input.value=rounded(values[i]);});
    drawSelection(true);
  });
}
$('move').addEventListener('keydown', (event) => {
  const directions = {ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1]};
  if (!directions[event.key] || busy || beforeMode) return;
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
  closeFocusStage();
  if (sourceMode) switchSource(false);
  if (video.paused) await video.play();
  else {
    video.pause();
    syncKeys();
  }
  updatePlay();
}));
video.addEventListener('timeupdate', () => {
  if (!current || video.paused) return;
  time = current.start + video.currentTime;
  updateCounter();
  syncLayers(false);
  drawSelection();
  const effect = activeKeyEffect();
  keyAnchor(effect && animateInFrame ? effectPose(effect,time) : null);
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
  const head = {tracked:0, missing:0, cutaway:0};
  video.pause();
  updatePlay();
  for (let chunk = 0; chunk < total; chunk++) {
    message(`Проверка ролика · ${chunk + 1} из ${total}`);
    const result = await api('/api/preview', {chunk});
    const report = await api(result.check);
    if (result.revision !== project.revision) throw new Error('Проект изменился. Обновите страницу.');
    issues.push(...report.issues);
    if (report.head) for (const key of Object.keys(head)) head[key] += report.head[key];
  }
  allIssues = combineIssues(issues);
  allHead = project.head_track ? head : null;
  showIssues();
  message(`Проверка завершена · ${total} фрагментов`);
}));

run(async () => {
  project = await api('/api/project');
  $('headToggle').hidden = !project.head_track;
  $('seek').max = project.duration - 1 / project.fps;
  $('exportEnd').value = project.duration;
  $('seek').step = 'any';
  drawGuide();
  await seek(0);
});

const dockHandle = $('timelineResize');
let resizeOrigin;
function resizeDock(height) {
  const min = 270;
  const max = Math.max(min, document.querySelector('.workspace').clientHeight-220);
  const next = Math.min(max, Math.max(min, Math.round(height)));
  document.documentElement.style.setProperty('--dock-height', `${next}px`);
  dockHandle.setAttribute('aria-valuenow', next);
  dockHandle.setAttribute('aria-valuemax', max);
}
dockHandle.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  resizeOrigin = {y:event.clientY, height:dockHandle.parentElement.offsetHeight};
  dockHandle.setPointerCapture(event.pointerId);
});
dockHandle.addEventListener('pointermove', (event) => {
  if (resizeOrigin) resizeDock(resizeOrigin.height+resizeOrigin.y-event.clientY);
});
dockHandle.addEventListener('lostpointercapture', () => { resizeOrigin = null; });
dockHandle.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  resizeDock(dockHandle.parentElement.offsetHeight+(event.key === 'ArrowUp' ? 24 : -24));
});
