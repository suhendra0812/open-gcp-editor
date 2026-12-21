// Open GCP Editor UI. All parsing, projection and EXIF logic lives in the
// Rust core (./pkg, built by scripts/build-plugin.*); this file is only UI.
import init, * as core from './pkg/gcp_wasm.js';
import { t, applyStatic, setLanguage, language, LANGUAGES } from './i18n.js';

const EXIF_BYTES = 512 * 1024; // EXIF sits at the start of a JPEG
const MAX_THUMBS = 40;
const STORAGE_KEY = 'open-gcp-editor:v1';
// Set in the Tauri desktop app (withGlobalTauri); undefined in a browser or WebODM.
const DESKTOP = window.__TAURI__;

const state = {
  projection: '',
  gcps: [],          // {name, x, y, z}
  gcpLonLat: [],     // [lon, lat] per gcp, same order
  images: new Map(), // name -> {file, lon, lat, width, height, url}
  observations: [],  // {gcp, image, px, py}
  activeGcp: null,
  activeImage: null,
  tab: 'map',        // 'map' | 'photo'
  suggestion: null,  // {gcp, image, pick: {x, y, score} | null, area: {x, y, radius} | null}, raw px
  review: null,      // Find on all photos: {gcp, results: Map(image -> suggestion), order, skipped: Set, running}
};

const $ = (id) => document.getElementById(id);
const call = (fn, ...args) => JSON.parse(fn(...args));

// A status is a string (e.g. an error from the core) or a function returning
// text, so it can be shown again in another language.
let lastStatus = { msg: () => t('startHint'), isError: false };

function setStatus(msg, isError = false) {
  lastStatus = { msg, isError };
  $('status').textContent = typeof msg === 'function' ? msg() : msg;
  $('status').classList.toggle('error', isError);
}

function guard(fn) {
  return async (...args) => {
    try { await fn(...args); } catch (e) { console.error(e); setStatus(e.message ?? String(e), true); }
  };
}

// ---------- persistence (images cannot be stored; they are re-picked) ----------

function save() {
  const { projection, gcps, observations } = state;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ projection, gcps, observations }));
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved) return;
    state.observations = saved.observations ?? [];
    $('projection').value = saved.projection ?? '';
    setGcps(saved.gcps ?? [], saved.projection ?? '');
    map.fit();
    if (state.gcps.length) setStatus(() => t('restored', state.gcps.length, state.observations.length));
  } catch (e) {
    console.warn('Cannot restore session', e);
  }
}

// ---------- GCPs ----------

function setGcps(gcps, projection) {
  state.gcps = gcps;
  state.projection = projection;
  state.gcpLonLat = [];
  if (projection && gcps.length) {
    core.checkProjection(projection);
    state.gcpLonLat = call(core.gcpsToWgs84, projection, JSON.stringify(gcps));
  }
  if (!gcps.some((g) => g.name === state.activeGcp)) state.activeGcp = gcps[0]?.name ?? null;
  save();
  renderAll();
}

// ---------- CSV import dialog: pick delimiter, header and columns ----------

const csv = { text: '', table: null, mapping: null, gcps: null };
const PREVIEW_ROWS = 8;
const ROLES = {
  name: { label: () => t('roleName'), none: () => t('roleNameNone') },
  x: { label: () => 'X', none: () => t('roleChoose') },
  y: { label: () => 'Y', none: () => t('roleChoose') },
  z: { label: () => 'Z', none: () => t('roleZNone') },
};

async function loadGcpFile(file) {
  csv.text = await file.text();
  $('csv-title').textContent = t('csvTitle', file.name);
  $('csv-delimiter').value = '';
  $('csv-projection').value = $('projection').value;
  readCsv({ delimiter: null, has_header: null });
  $('csv-dialog').showModal();
}

/** (Re)split the file; resets the column mapping to the new guess. */
function readCsv(options) {
  csv.table = call(core.readCsvTable, csv.text, JSON.stringify(options));
  csv.mapping = { ...csv.table.guess };
  $('csv-delimiter').options[0].textContent = t('automaticWith', t('delimiterName')[csv.table.delimiter]);
  $('csv-header').checked = csv.table.has_header;
  for (const [role, { none }] of Object.entries(ROLES)) {
    const select = $(`map-${role}`);
    select.replaceChildren(new Option(none(), ''),
      ...csv.table.columns.map((col, i) => new Option(`${i + 1}. ${col}`, String(i))));
    select.value = csv.mapping[role] ?? '';
  }
  updateCsvPreview();
}

function renderCsvTable() {
  const { columns, rows, line_numbers } = csv.table;
  const roleOf = (i) => Object.keys(ROLES).find((r) => csv.mapping[r] === i);
  const th = (text, role, cls) => {
    const el = document.createElement('th');
    if (cls) el.className = cls;
    if (role) {
      el.classList.add('mapped');
      const tag = document.createElement('span');
      tag.className = 'role';
      tag.textContent = ROLES[role].label();
      el.append(tag);
    }
    el.append(text);
    return el;
  };
  const head = document.createElement('tr');
  head.append(th(t('line'), null, 'line'), ...columns.map((c, i) => th(c, roleOf(i))));
  const body = rows.slice(0, PREVIEW_ROWS).map((row, r) => {
    const tr = document.createElement('tr');
    const cells = [String(line_numbers[r]), ...columns.map((_, i) => row[i] ?? '')];
    tr.append(...cells.map((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i === 0) td.className = 'line';
      else if (roleOf(i - 1)) td.className = 'mapped';
      return td;
    }));
    return tr;
  });
  $('csv-preview').replaceChildren(head, ...body);
  const shown = Math.min(PREVIEW_ROWS, rows.length);
  $('csv-more').textContent = shown < rows.length ? t('previewPartial', shown, rows.length) : t('previewAll', rows.length);
}

/** Sanity checks that catch swapped columns or a wrong projection.
 *  Impossible coordinates throw (import blocked); doubtful ones are warnings. */
function csvWarnings(gcps, lonLat) {
  const warnings = [];
  const bad = lonLat.findIndex(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90);
  if (bad >= 0) {
    const g = gcps[bad];
    throw new Error(t('badLonLat', g.name, g.x, g.y));
  }
  const [lon0, lat0] = lonLat[0];
  const spread = call(core.rankImages, lon0, lat0,
    JSON.stringify(lonLat.map(([lon, lat], i) => ({ name: gcps[i].name, lon, lat }))), Number.MAX_VALUE);
  const far = spread[spread.length - 1];
  if (far.distance_m > 50_000) {
    warnings.push(t('farGcp', far.name, (far.distance_m / 1000).toFixed(0), gcps[0].name));
  }
  return warnings;
}

function updateCsvPreview() {
  renderCsvTable();
  const result = $('csv-result');
  const projection = $('csv-projection').value.trim();
  csv.gcps = null;
  try {
    const gcps = call(core.gcpsFromTable, JSON.stringify(csv.table), JSON.stringify(csv.mapping));
    if (!projection) throw new Error(t('needProjection'));
    core.checkProjection(projection);
    const lonLat = call(core.gcpsToWgs84, projection, JSON.stringify(gcps));
    const warnings = csvWarnings(gcps, lonLat);
    const [lon, lat] = lonLat[0];
    const g = gcps[0];
    result.className = 'csv-result';
    result.replaceChildren(t('csvReady', gcps.length, g.name, g.x, g.y, g.z, lat.toFixed(6), lon.toFixed(6)));
    const a = document.createElement('a');
    a.href = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=17/${lat.toFixed(6)}/${lon.toFixed(6)}`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = t('viewOnMap');
    result.append(a);
    // GNSS quality (fix type, accuracy, PDOP) is read from the file's columns: warnings only.
    for (const w of [...warnings, ...(csv.table.quality ?? []).map((q) => `${q.message}: ${t('csvLines', q.lines.join(', '))}`)]) {
      const span = document.createElement('span');
      span.className = 'warn';
      span.textContent = `⚠ ${w}`;
      result.append(span);
    }
    csv.gcps = gcps;
  } catch (e) {
    result.className = 'csv-result error';
    result.textContent = e.message ?? String(e);
  }
  $('csv-import').disabled = !csv.gcps;
}

function importCsv() {
  if (!csv.gcps) return;
  const projection = $('csv-projection').value.trim();
  $('projection').value = projection;
  const names = new Set(csv.gcps.map((g) => g.name));
  const before = state.observations.length;
  state.observations = state.observations.filter((o) => names.has(o.gcp));
  const dropped = before - state.observations.length;
  setGcps(csv.gcps, projection);
  map.fit();
  const count = csv.gcps.length;
  setStatus(() => t('imported', count, projection) + (dropped ? t('droppedMarks', dropped) : ''));
}

function csvGuard(fn) {
  return (...args) => {
    try { fn(...args); } catch (e) {
      $('csv-result').className = 'csv-result error';
      $('csv-result').textContent = e.message ?? String(e);
      $('csv-import').disabled = true;
    }
  };
}

$('csv-delimiter').addEventListener('change', csvGuard(() =>
  readCsv({ delimiter: $('csv-delimiter').value || null, has_header: null })));
$('csv-header').addEventListener('change', csvGuard(() =>
  readCsv({ delimiter: csv.table.delimiter, has_header: $('csv-header').checked })));
for (const role of Object.keys(ROLES)) {
  $(`map-${role}`).addEventListener('change', csvGuard((e) => {
    csv.mapping[role] = e.target.value === '' ? null : Number(e.target.value);
    updateCsvPreview();
  }));
}
$('csv-projection').addEventListener('input', csvGuard(updateCsvPreview));
$('csv-cancel').addEventListener('click', () => $('csv-dialog').close());
$('csv-form').addEventListener('submit', guard(importCsv));

/** A list of check points, as exported next to gcp_list.txt. */
const isIcpList = (fileName) => /icp|check/i.test(fileName);

/**
 * Open gcp_list.txt, and icp_list.txt with it when both are picked: points
 * from a file named like icp_list.txt become independent check points.
 */
async function loadGcpList(files) {
  const lists = await Promise.all(files.map(async (f) => ({
    icp: isIcpList(f.name), name: f.name, ...call(core.parseGcpList, await f.text()),
  })));
  const projection = lists[0].projection;
  const other = lists.find((l) => l.projection !== projection);
  if (other) throw new Error(t('listProjections', lists[0].name, projection, other.name, other.projection));
  const gcps = new Map();
  for (const l of lists) for (const g of l.gcps) gcps.set(g.name, l.icp ? { ...g, icp: true } : g);
  $('projection').value = projection;
  state.observations = lists.flatMap((l) => l.observations);
  setGcps([...gcps.values()], projection);
  map.fit();
  const icps = [...gcps.values()].filter((g) => g.icp).length;
  setStatus(() => t('listOpened', gcps.size - icps, state.observations.length) + (icps ? ` ${t('icpsOpened', icps)}` : ''));
}

function changeProjection() {
  const projection = $('projection').value.trim();
  if (!projection) return;
  setGcps(state.gcps, projection);
  setStatus(() => t('projectionSet', projection));
}

// ---------- images ----------

async function readInfo(file) {
  try {
    return call(core.readImageInfo, new Uint8Array(await file.slice(0, EXIF_BYTES).arrayBuffer()));
  } catch {
    // TIFF or a large EXIF block: retry with the whole file.
    return call(core.readImageInfo, new Uint8Array(await file.arrayBuffer()));
  }
}

const IMAGE_FILE = /\.(jpe?g|tiff?|png)$/i;

/** Folder of a file picked with "Add folder" (empty for single files). */
const folderOf = (file) => (file.webkitRelativePath || '').split('/').slice(0, -1).join('/');

/**
 * Add local images to the current list (several picks, from any folders).
 * gcp_list.txt identifies images by file name only, so a name that is already
 * in the list is skipped instead of silently replacing another photo.
 */
async function addImages(files) {
  const images = files.filter((f) => IMAGE_FILE.test(f.name));
  const others = files.length - images.length;
  if (!images.length) {
    throw new Error(t('noPhotos', others ? t('skippedOthers', others) : ''));
  }

  const fresh = [];
  const duplicates = [];
  for (const f of images) {
    if (state.images.has(f.name) || fresh.some((x) => x.name === f.name)) duplicates.push(f.name);
    else fresh.push(f);
  }

  let withGps = 0;
  let done = 0;
  await mapLimit(fresh, 4, async (file) => {
    let info = { gps: null };
    try { info = await readInfo(file); } catch (e) { console.warn(file.name, e); }
    state.images.set(file.name, {
      file, url: null, folder: folderOf(file),
      lon: info.gps?.lon, lat: info.gps?.lat, alt: info.gps?.alt, camera: info.camera,
      width: info.width, height: info.height, orientation: info.orientation,
    });
    if (info.gps) withGps++;
    if (++done % 25 === 0) setStatus(t('readingExif', done, fresh.length));
  });

  const folders = new Set(fresh.map(folderOf).filter(Boolean)).size;
  const total = state.images.size;
  const shown = duplicates.slice(0, 3).join(', ') + (duplicates.length > 3 ? ', …' : '');
  setStatus(() => [
    t('added', fresh.length, folders ? t('addedFrom', folders) : '', withGps),
    t('total', total),
    ...(duplicates.length ? [t('duplicates', duplicates.length, shown)] : []),
    ...(others ? [t('notPhotos', others)] : []),
  ].join('; ') + '.', duplicates.length > 0 && fresh.length === 0);
  renderAll();
  map.fit();
}

function clearAllImages() {
  const n = state.images.size;
  clearImages();
  renderAll();
  setStatus(() => t('cleared', n));
}

/** Full-resolution URL: a server URL for WebODM images, an object URL for local files. */
function imageUrl(img) {
  img.url ??= URL.createObjectURL(img.file);
  return img.url;
}

const thumbUrl = (img) => img.thumb ?? imageUrl(img);

// ---------- TIFF: decoded in WASM, since most browsers cannot show TIFF ----------

const isTiff = (name) => /\.tiff?$/i.test(name);
const TIFF_THUMB_SIZE = 320;

async function imageBytes(img) {
  if (img.file) return new Uint8Array(await img.file.arrayBuffer());
  const res = await fetch(img.url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(t('downloadFailed', res.status));
  return new Uint8Array(await res.arrayBuffer());
}

/** Decode a TIFF to ImageData in the raw pixel grid (no EXIF rotation). */
async function decodeTiff(img, maxDim) {
  const out = core.decodeTiff(await imageBytes(img), maxDim);
  const head = new DataView(out.buffer, out.byteOffset, 8);
  const w = head.getUint32(0, true);
  const h = head.getUint32(4, true);
  return new ImageData(new Uint8ClampedArray(out.buffer, out.byteOffset + 8, w * h * 4), w, h);
}

// Thumbnails are decoded one at a time so the page stays responsive.
let tiffThumbQueue = Promise.resolve();

/** Object URL of a PNG thumbnail of a TIFF, made once per image. */
function tiffThumb(img) {
  img.thumbJob ??= (tiffThumbQueue = tiffThumbQueue.then(async () => {
    const data = await decodeTiff(img, TIFF_THUMB_SIZE);
    const c = document.createElement('canvas');
    c.width = data.width;
    c.height = data.height;
    c.getContext('2d').putImageData(data, 0, 0);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    img.thumb = URL.createObjectURL(blob);
    return img.thumb;
  }));
  return img.thumbJob;
}

/** Set a thumbnail <img>, decoding TIFFs when the browser cannot show them. */
function setThumb(el, name) {
  const img = state.images.get(name);
  const fallback = () => tiffThumb(img).then((url) => { el.src = url; }, (e) => console.warn(name, e));
  if (!isTiff(name)) el.src = thumbUrl(img);
  else if (img.thumb) {
    el.src = img.thumb;
    // a WebODM thumbnail the server could not make: decode it here instead
    if (!img.thumb.startsWith('blob:')) el.onerror = () => { el.onerror = null; img.thumb = null; fallback(); };
  } else fallback();
}

function clearImages() {
  for (const img of state.images.values()) {
    if (img.file && img.url) URL.revokeObjectURL(img.url);
    if (img.thumb?.startsWith('blob:')) URL.revokeObjectURL(img.thumb);
  }
  state.images.clear();
  state.activeImage = null;
  viewer.clear();
}

// ---------- WebODM: use the images of a project's task ----------

const WEBODM_PLUGIN_API = '/api/plugins/open-gcp-editor';
const webodm = { tasks: [] };

class HttpError extends Error {
  constructor(res, url, detail) {
    super(`${t('webodmAnswered', res.status, url)}${detail ? `: ${detail}` : ''}`);
    this.status = res.status;
    this.isJson = (res.headers.get('Content-Type') ?? '').includes('json');
    this.detail = detail;
  }
}

async function getJson(url) {
  const res = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.clone().json()).detail ?? ''; } catch { /* HTML error page */ }
    throw new HttpError(res, url, detail);
  }
  return res.json();
}

/** List a task's images through this plugin's API, with a clear message when it is not active. */
async function getTaskImages(tid) {
  try {
    return await getJson(`${WEBODM_PLUGIN_API}/task/${encodeURIComponent(tid)}/images`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404 && !e.isJson) {
      // Django's own 404 page: the router has no such endpoint, i.e. WebODM
      // still runs an older copy of the plugin's Python code.
      throw new Error(t('endpointInactive'));
    }
    if (e instanceof HttpError && e.status === 404) throw new Error(t('taskNotFound'));
    if (e instanceof HttpError && e.status === 403) throw new Error(t('noTaskAccess'));
    throw e;
  }
}

/** Show the WebODM button only when the editor runs inside WebODM. */
async function detectWebodm() {
  if (DESKTOP) return;
  try {
    const projects = await getJson('/api/projects/?ordering=-created_at');
    $('webodm-open').hidden = !Array.isArray(projects);
  } catch {
    // Standalone: no WebODM API here.
  }
}

async function openWebodmDialog() {
  const projects = await getJson('/api/projects/?ordering=-created_at');
  if (!projects.length) throw new Error(t('noProjects'));
  $('webodm-project').replaceChildren(...projects.map((p) => new Option(p.name, p.id)));
  $('webodm-error').hidden = true;
  $('webodm-info').textContent = t('webodmInfo');
  $('webodm-dialog').showModal();
  await loadWebodmTasks();
}

async function loadWebodmTasks() {
  const pid = $('webodm-project').value;
  $('webodm-load').disabled = true;
  $('webodm-task').replaceChildren(new Option(t('loading'), ''));
  webodm.tasks = await getJson(`/api/projects/${encodeURIComponent(pid)}/tasks/?ordering=-created_at`);
  const tasks = webodm.tasks.filter((t) => t.images_count > 0);
  $('webodm-task').replaceChildren(...(tasks.length
    ? tasks.map((task) => {
      const status = t('taskStatus')[task.status];
      return new Option(t('taskOption', task.name || t('unnamedTask'), task.images_count, status ? t('taskStatusSuffix', status) : ''), task.id);
    })
    : [new Option(t('noTasks'), '')]));
  $('webodm-load').disabled = !tasks.length;
}

/** Run `fn` over `items` with at most `limit` running at once. */
async function mapLimit(items, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** EXIF from the first bytes of a server image (HTTP Range), whole file as fallback. */
async function readRemoteInfo(url) {
  const res = await fetch(url, { credentials: 'same-origin', headers: { Range: `bytes=0-${EXIF_BYTES - 1}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  try {
    return call(core.readImageInfo, bytes);
  } catch (e) {
    if (res.status !== 206) throw e; // already had the whole file
    const full = await fetch(url, { credentials: 'same-origin' });
    return call(core.readImageInfo, new Uint8Array(await full.arrayBuffer()));
  }
}

async function loadWebodmTask() {
  const pid = $('webodm-project').value;
  const tid = $('webodm-task').value;
  const task = webodm.tasks.find((t) => String(t.id) === tid);
  const label = task?.name || t('unnamedTask');
  $('webodm-dialog').close();
  setStatus(() => t('fetchingList', label));

  const { images } = await getTaskImages(tid);
  if (!images.length) {
    throw new Error(t('noOriginals', label));
  }

  clearImages();
  const base = `/api/projects/${encodeURIComponent(pid)}/tasks/${encodeURIComponent(tid)}/images`;
  let done = 0;
  let withGps = 0;
  await mapLimit(images, 6, async ({ name }) => {
    const file = encodeURIComponent(name);
    const url = `${base}/download/${file}`;
    let info = { gps: null };
    try { info = await readRemoteInfo(url); } catch (e) { console.warn(name, e); }
    state.images.set(name, {
      url, thumb: `${base}/thumbnail/${file}?size=320`,
      lon: info.gps?.lon, lat: info.gps?.lat, alt: info.gps?.alt, camera: info.camera,
      width: info.width, height: info.height, orientation: info.orientation,
    });
    if (info.gps) withGps++;
    if (++done % 10 === 0) setStatus(t('readingWebodm', done, images.length));
  });

  setStatus(() => t('webodmLoaded', images.length, label, withGps));
  renderAll();
  map.fit();
}

function webodmGuard(fn) {
  return async (...args) => {
    try { await fn(...args); } catch (e) {
      console.error(e);
      $('webodm-error').textContent = e.message ?? String(e);
      $('webodm-error').hidden = false;
    }
  };
}

$('webodm-open').addEventListener('click', guard(openWebodmDialog));
$('webodm-project').addEventListener('change', webodmGuard(loadWebodmTasks));
$('webodm-cancel').addEventListener('click', () => $('webodm-dialog').close());
$('webodm-form').addEventListener('submit', (e) => { e.preventDefault(); guard(loadWebodmTask)(); });

function rankedImages() {
  const i = state.gcps.findIndex((g) => g.name === state.activeGcp);
  if (i < 0) return [];
  const positioned = [...state.images.entries()]
    .filter(([, img]) => img.lon !== undefined)
    .map(([name, img]) => ({ name, lon: img.lon, lat: img.lat }));
  if (!positioned.length || !state.gcpLonLat[i]) {
    // No GPS or no projection: show everything, unranked.
    return [...state.images.keys()].map((name) => ({ name, distance_m: null }));
  }
  const [lon, lat] = state.gcpLonLat[i];
  const radius = Number($('radius').value) || 200;
  return call(core.rankImages, lon, lat, JSON.stringify(positioned), radius);
}

// ---------- observations ----------

const findObs = (gcp, image) => state.observations.find((o) => o.gcp === gcp && o.image === image);

function setMark(px, py) {
  const { activeGcp: gcp, activeImage: image } = state;
  if (!gcp || !image) return;
  const existing = findObs(gcp, image);
  if (existing) Object.assign(existing, { px, py });
  else state.observations.push({ gcp, image, px, py });
  save();
  renderAll();
}

function removeMark() {
  state.observations = state.observations.filter(
    (o) => !(o.gcp === state.activeGcp && o.image === state.activeImage));
  save();
  renderAll();
}

// ---------- export projection: the photos' UTM zone unless the user picks another ----------

const EXPORT_KEY = 'open-gcp-editor:export';
const exportChoice = (() => {
  try { return { choice: 'photos', custom: '', ...JSON.parse(localStorage.getItem(EXPORT_KEY)) }; } catch { return { choice: 'photos', custom: '' }; }
})();

/** The WGS 84 / UTM zone around the geotagged photos: the system ODM writes its outputs in. */
function photosProjection() {
  const pts = [...state.images.values()].filter((i) => i.lon !== undefined);
  if (!pts.length) return null;
  const mean = (k) => pts.reduce((s, i) => s + i[k], 0) / pts.length;
  return core.utmEpsg(mean('lon'), mean('lat')) || null;
}

/** Projection gcp_list.txt is written in, or '' when there is none yet. */
function exportProjection() {
  switch (exportChoice.choice) {
    case 'gcp': return state.projection;
    case 'wgs84': return 'EPSG:4326';
    case 'custom': return exportChoice.custom.trim();
    default: return photosProjection() ?? state.projection;
  }
}

function renderExportProjection() {
  const photos = photosProjection();
  const options = [
    ['photos', photos ? t('projPhotos', photos) : t('projPhotosNone')],
    ['gcp', t('projGcp', state.projection || '–')],
    ['wgs84', t('projWgs84')],
    ['custom', t('projCustom')],
  ];
  const select = $('export-projection');
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  select.value = exportChoice.choice;
  $('export-custom-field').hidden = exportChoice.choice !== 'custom';
  $('export-projection-custom').value = exportChoice.custom;
  const target = exportProjection();
  let note = '';
  let bad = false;
  if (!target) note = exportChoice.choice === 'custom' ? t('projCustomEmpty') : '';
  else {
    try {
      core.checkProjection(target);
      note = exportChoice.choice === 'photos' && !photos ? t('projFallback', target) : t('projNote', target);
    } catch (e) {
      note = e.message;
      bad = true;
    }
  }
  $('export-projection-note').textContent = note;
  $('export-projection-note').classList.toggle('error', bad);
}

function setExportChoice(patch) {
  Object.assign(exportChoice, patch);
  localStorage.setItem(EXPORT_KEY, JSON.stringify(exportChoice));
  renderExportProjection();
}

/** Save a text file: a native dialog on the desktop, a download in a browser. Null when cancelled. */
async function saveText(fileName, text) {
  if (DESKTOP) {
    // The desktop app saves through a native dialog: webviews do not all honour <a download>.
    return DESKTOP.core.invoke('save_text', { fileName, contents: text });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return fileName;
}

/**
 * Export gcp_list.txt for ODM with the ground control points only, and the
 * independent check points to icp_list.txt (same format): ODM would use every
 * point in gcp_list.txt as control, leaving nothing to check the result with.
 */
async function exportList() {
  const projection = exportProjection();
  if (!state.projection || !projection) throw new Error(t('needProjectionFirst'));
  core.checkProjection(projection);
  // Coordinates are stored in the GCP file's projection; convert them when exporting in another.
  const inExport = (gcps) => (projection === state.projection
    ? gcps : call(core.reprojectGcps, state.projection, projection, JSON.stringify(gcps)));
  const icp = new Set(state.gcps.filter((g) => g.icp).map((g) => g.name));
  const parts = [false, true].map((isIcp) => {
    const observations = state.observations.filter((o) => icp.has(o.gcp) === isIcp);
    return {
      file: isIcp ? 'icp_list.txt' : 'gcp_list.txt',
      marks: observations.length,
      points: new Set(observations.map((o) => o.gcp)).size,
      text: observations.length
        && core.exportGcpList(projection, JSON.stringify(inExport(state.gcps.filter((g) => icp.has(g.name) === isIcp))), JSON.stringify(observations)),
    };
  }).filter((p) => p.marks);
  const saved = [];
  for (const p of parts) {
    const to = await saveText(p.file, p.text);
    if (to) saved.push({ ...p, to });
  }
  if (!saved.length) return; // cancelled
  setStatus(() => saved.map((p) => (p.file === 'icp_list.txt' ? t('exportedIcp', p.marks, p.points) : t('exported', p.marks, p.points))
    + (DESKTOP ? ` ${t('savedTo', p.to)}` : '')).join(' ')
    + (projection === state.projection ? '' : ` ${t('exportedIn', projection)}`));
}

// ---------- rendering ----------

const MARKS_NEEDED = 3; // ODM recommends each GCP on at least three photos

function renderGcps() {
  const ul = $('gcp-list');
  let done = 0;
  ul.replaceChildren(...state.gcps.map((g) => {
    const li = document.createElement('li');
    const n = state.observations.filter((o) => o.gcp === g.name).length;
    if (n >= MARKS_NEEDED) done++;
    const target = document.createElement('span');
    target.className = 'target';
    target.classList.toggle('done', n >= MARKS_NEEDED);
    target.classList.toggle('icp', !!g.icp);
    target.style.setProperty('--n', Math.min(n, MARKS_NEEDED));
    const name = document.createElement('span');
    name.className = 'gcp-name';
    name.textContent = g.name;
    const count = document.createElement('span');
    count.className = 'gcp-count';
    count.textContent = t('marksOf', n);
    const kind = document.createElement('button');
    kind.type = 'button';
    kind.className = 'kind';
    kind.classList.toggle('icp', !!g.icp);
    kind.textContent = g.icp ? 'ICP' : 'GCP';
    kind.title = t(g.icp ? 'kindIcpTitle' : 'kindGcpTitle');
    kind.setAttribute('aria-pressed', String(!!g.icp));
    kind.onclick = (e) => { e.stopPropagation(); setKind(g.name, !g.icp); };
    li.append(target, name, kind, count);
    li.title = `${g.x}, ${g.y}, ${g.z}`;
    li.classList.toggle('active', g.name === state.activeGcp);
    li.onclick = () => { state.activeGcp = g.name; renderAll(); map.panToActive(); };
    li.ondblclick = () => openGcpDialog(g, false);
    return li;
  }));
  if (!state.gcps.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = t('noGcps');
    ul.replaceChildren(li);
  }
  $('gcp-summary').textContent = state.gcps.length ? t('gcpSummary', done, state.gcps.length) : '';
}

function renderThumbs() {
  const box = $('thumbs');
  const ranked = rankedImages().slice(0, MAX_THUMBS);
  $('images-title').textContent = state.activeGcp ? t('nearestTo', state.activeGcp) : t('nearest');
  if (!ranked.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = state.images.size ? t('noneInRadius') : t('noPhotosYet');
    box.replaceChildren(p);
    return;
  }
  box.replaceChildren(...ranked.map(({ name, distance_m }) => {
    const div = document.createElement('div');
    div.className = 'thumb';
    div.classList.toggle('active', name === state.activeImage);
    div.classList.toggle('marked', !!findObs(state.activeGcp, name));
    div.classList.toggle('suggested', !findObs(state.activeGcp, name) && !!reviewResult(name)?.pick);
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    setThumb(img, name);
    const label = document.createElement('div');
    label.className = 'label';
    label.innerHTML = '<span></span><span></span>';
    label.children[0].textContent = name;
    label.children[1].textContent = distance_m === null ? '' : `${distance_m.toFixed(0)} m`;
    div.append(img, label);
    const folder = state.images.get(name).folder;
    div.title = folder ? `${folder}/${name}` : name;
    div.onclick = guard(() => openImage(name));
    return div;
  }));
}

function renderAll() {
  renderGcps();
  renderThumbs();
  viewer.draw();
  map.draw();
  updateViewerBar();
  $('export').disabled = !state.observations.length;
  renderExportProjection();
  $('images-clear').disabled = !state.images.size;
  $('photo-summary').textContent = state.images.size ? t('photoCount', state.images.size) : '';
  $('remove-mark').disabled = !findObs(state.activeGcp, state.activeImage);
  $('find-target').disabled = !state.activeGcp || !state.activeImage;
  $('find-all').disabled = !state.activeGcp || !state.images.size || !!state.review?.running;
}

// ---------- tabs: map / photo ----------

function showTab(tab) {
  state.tab = tab;
  const isMap = tab === 'map';
  $('map').hidden = !isMap;
  $('viewer').hidden = isMap;
  for (const [id, active] of [['tab-map', isMap], ['tab-photo', !isMap]]) {
    $(id).classList.toggle('active', active);
    $(id).setAttribute('aria-selected', String(active));
  }
  $('add-gcp').hidden = !isMap;
  $('remove-mark').hidden = isMap;
  $('find-target').hidden = isMap;
  if (isMap) map.invalidate();
  else map.setAdding(false);
  updateViewerBar();
}

function updateViewerBar() {
  if (state.tab === 'map') {
    const withGps = [...state.images.values()].filter((i) => i.lon !== undefined).length;
    $('viewer-title').textContent = map.adding ? t('mapAdding') : t('mapSummary', state.gcps.length, withGps);
    $('hint').textContent = t('mapHint');
  } else {
    const rotated = state.activeImage && viewer.orientation !== 1 ? t('rotated', viewer.orientation) : '';
    $('viewer-title').textContent = state.activeImage
      ? t('photoTitle', state.activeImage, rotated, state.activeGcp ?? t('chooseGcp'))
      : t('pickPhoto');
    $('hint').textContent = t('photoHint');
  }
}

// ---------- create / edit / delete GCPs ----------

let editingGcp = null; // name of the GCP in the dialog, null when creating

function nextGcpName() {
  let i = state.gcps.length + 1;
  while (state.gcps.some((g) => g.name === `GCP${i}`)) i++;
  return `GCP${i}`;
}

function openGcpDialog(gcp, isNew) {
  editingGcp = isNew ? null : gcp.name;
  $('gcp-dialog-title').textContent = isNew ? t('newGcp') : t('editGcp', gcp.name);
  $('gcp-name').value = gcp.name;
  $('gcp-x').value = gcp.x;
  $('gcp-y').value = gcp.y;
  $('gcp-z').value = gcp.z;
  $(gcp.icp ? 'gcp-kind-icp' : 'gcp-kind-gcp').checked = true;
  $('gcp-delete').hidden = isNew;
  const n = state.observations.filter((o) => o.gcp === gcp.name).length;
  $('gcp-info').textContent = t('gcpInfo', state.projection) + (isNew ? t('gcpInfoNew') : t('gcpInfoMarks', n));
  $('gcp-error').hidden = true;
  $('gcp-dialog').showModal();
  $('gcp-name').select();
}

function addGcpAt(lat, lon) {
  if (!state.projection) {
    throw new Error(t('needProjectionFirst'));
  }
  const [x, y] = call(core.wgs84ToProjection, state.projection, lon, lat);
  const geographic = Math.abs(x) <= 180 && Math.abs(y) <= 90;
  const round = (v) => Number(v.toFixed(geographic ? 8 : 3));
  openGcpDialog({ name: nextGcpName(), x: round(x), y: round(y), z: 0 }, true);
}

function saveGcp() {
  const name = $('gcp-name').value.trim().split(/\s+/).join('_');
  const [x, y, z] = ['gcp-x', 'gcp-y', 'gcp-z'].map((id) => Number($(id).value));
  if (!name) throw new Error(t('nameRequired'));
  if (![x, y, z].every(Number.isFinite) || $('gcp-x').value === '' || $('gcp-y').value === '') {
    throw new Error(t('xyzNumbers'));
  }
  if (state.gcps.some((g) => g.name === name && g.name !== editingGcp)) {
    throw new Error(t('nameTaken', name));
  }
  const gcp = { name, x, y, z, ...($('gcp-kind-icp').checked && { icp: true }) };
  let gcps;
  if (editingGcp === null) {
    gcps = [...state.gcps, gcp];
  } else {
    gcps = state.gcps.map((g) => (g.name === editingGcp ? gcp : g));
    for (const o of state.observations) if (o.gcp === editingGcp) o.gcp = name;
  }
  if (editingGcp === null || state.activeGcp === editingGcp) state.activeGcp = name;
  const key = editingGcp === null ? 'gcpAdded' : 'gcpSaved';
  setGcps(gcps, state.projection);
  setStatus(() => t(key, name));
}

/** Make a point a ground control point (`icp` false) or an independent check point. */
function setKind(name, icp) {
  const gcps = state.gcps.map((g) => {
    if (g.name !== name) return g;
    const { icp: _, ...rest } = g;
    return icp ? { ...rest, icp: true } : rest;
  });
  setGcps(gcps, state.projection);
  setStatus(() => t(icp ? 'madeIcp' : 'madeGcp', name));
}

function deleteGcp() {
  const name = editingGcp;
  const n = state.observations.filter((o) => o.gcp === name).length;
  if (!confirm(t('confirmDelete', name, n ? t('confirmMarks', n) : ''))) return false;
  state.observations = state.observations.filter((o) => o.gcp !== name);
  setGcps(state.gcps.filter((g) => g.name !== name), state.projection);
  setStatus(() => t('gcpDeleted', name));
  return true;
}

$('gcp-form').addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    saveGcp();
    $('gcp-dialog').close();
  } catch (err) {
    $('gcp-error').textContent = err.message;
    $('gcp-error').hidden = false;
  }
});
$('gcp-cancel').addEventListener('click', () => $('gcp-dialog').close());
$('gcp-delete').addEventListener('click', () => { if (deleteGcp()) $('gcp-dialog').close(); });

// ---------- map: GCPs, image positions, click to add ----------

const map = (() => {
  const COLOR = { none: '#e8590c', few: '#f5c030', ok: '#2f8f4e', near: '#0f6e6b', image: '#7b8794' };
  const m = L.map($('map'), { maxZoom: 22 }).setView([-2.5, 118], 5);
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 22, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 22, maxNativeZoom: 19, attribution: '&copy; Esri',
  });
  osm.addTo(m);
  L.control.scale({ imperial: false }).addTo(m);

  // Basemap names and the legend are text: rebuilt when the language changes.
  let layers = null;
  const legendBox = L.DomUtil.create('div', 'map-legend');
  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => legendBox;
  legend.addTo(m);

  function relabel() {
    layers?.remove();
    layers = L.control.layers({ [t('basemapStreets')]: osm, [t('basemapImagery')]: imagery }, null, { position: 'topright' }).addTo(m);
    legendBox.replaceChildren(...[COLOR.none, COLOR.few, COLOR.ok, COLOR.near, COLOR.image, null].flatMap((c, i) => {
      const dot = document.createElement('i');
      if (c) dot.style.background = c;
      else { dot.className = 'diamond'; dot.style.background = COLOR.ok; } // check point
      return [...(i ? [document.createElement('br')] : []), dot, t('legend')[i]];
    }));
  }
  relabel();

  const imageLayer = L.layerGroup().addTo(m);
  const gcpLayer = L.layerGroup().addTo(m);
  let adding = false;

  m.on('click', guard((e) => { if (adding) addGcpAt(e.latlng.lat, e.latlng.lng); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && adding) setAdding(false); });

  function setAdding(on) {
    adding = on;
    $('map').classList.toggle('adding', on);
    $('add-gcp').setAttribute('aria-pressed', String(on));
    updateViewerBar();
  }

  function draw() {
    imageLayer.clearLayers();
    gcpLayer.clearLayers();
    const near = new Set(rankedImages().filter((r) => r.distance_m !== null).map((r) => r.name));
    for (const [name, img] of state.images) {
      if (img.lon === undefined) continue;
      L.circleMarker([img.lat, img.lon], {
        radius: 4, weight: 1, color: '#fff', fillOpacity: 0.9,
        fillColor: near.has(name) ? COLOR.near : COLOR.image,
      })
        .bindTooltip(name)
        .on('click', (e) => { if (adding) return; L.DomEvent.stopPropagation(e); guard(() => openImage(name))(); })
        .addTo(imageLayer);
    }
    state.gcps.forEach((g, i) => {
      const lonLat = state.gcpLonLat[i];
      if (!lonLat) return;
      const latLng = [lonLat[1], lonLat[0]];
      const n = state.observations.filter((o) => o.gcp === g.name).length;
      const active = g.name === state.activeGcp;
      if (active) {
        L.circle(latLng, {
          radius: Number($('radius').value) || 200, color: COLOR.near, weight: 1, dashArray: '4 4', fill: false, interactive: false,
        }).addTo(gcpLayer);
      }
      const fill = n === 0 ? COLOR.none : n < 3 ? COLOR.few : COLOR.ok;
      const size = active ? 16 : 13;
      (g.icp
        ? L.marker(latLng, {
          icon: L.divIcon({
            className: `icp-pin${active ? ' active' : ''}`, iconSize: [size, size], html: '',
          }),
          keyboard: false,
        }).on('add', (e) => e.target.getElement()?.style.setProperty('--fill', fill))
        : L.circleMarker(latLng, {
          radius: active ? 9 : 7, weight: active ? 3 : 2, color: active ? '#1b2a35' : '#fff', fillOpacity: 1,
          fillColor: fill,
        }))
        .bindTooltip(g.name, { permanent: true, direction: 'right', offset: [8, 0], className: 'gcp-label' })
        .on('click', (e) => {
          if (adding) return;
          L.DomEvent.stopPropagation(e);
          if (active) openGcpDialog(g, false);
          else { state.activeGcp = g.name; renderAll(); }
        })
        .addTo(gcpLayer);
    });
  }

  /** Zoom to all GCPs and image positions. */
  function fit() {
    const points = [
      ...state.gcpLonLat.map(([lon, lat]) => [lat, lon]),
      ...[...state.images.values()].filter((i) => i.lon !== undefined).map((i) => [i.lat, i.lon]),
    ].filter(([lat, lon]) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    if (points.length) m.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 18 });
  }

  function panToActive() {
    const i = state.gcps.findIndex((g) => g.name === state.activeGcp);
    const lonLat = state.gcpLonLat[i];
    if (state.tab === 'map' && lonLat) m.panTo([lonLat[1], lonLat[0]]);
  }

  return {
    draw, fit, panToActive, setAdding, relabel,
    get adding() { return adding; },
    invalidate: () => m.invalidateSize(),
  };
})();

// ---------- viewer: zoom / pan / click-to-mark on a canvas ----------

const viewer = (() => {
  const canvas = $('viewer');
  const ctx = canvas.getContext('2d');
  let img = null;
  // The browser draws photos upright per EXIF orientation; marks are stored in
  // raw (stored) pixels, which is what ODM/OpenSfM read. `orient` converts.
  let orient = { o: 1, w: 0, h: 0 };
  let size = { w: 0, h: 0 }; // displayed size
  let view = { s: 1, ox: 0, oy: 0 }; // screen = displayed image * s + offset
  // decoded TIFFs are ImageBitmaps holding raw pixels: free them when replaced
  const release = () => { if (img instanceof ImageBitmap) img.close(); };
  const toDisplay = (x, y) => (orient.o === 1 ? [x, y] : core.orientPoint(orient.o, orient.w, orient.h, x, y, false));
  const toRaw = (u, v) => (orient.o === 1 ? [u, v] : core.orientPoint(orient.o, orient.w, orient.h, u, v, true));
  let drag = null;

  function fit() {
    if (!img) return;
    const s = Math.min(canvas.width / size.w, canvas.height / size.h);
    view = { s, ox: (canvas.width - size.w * s) / 2, oy: (canvas.height - size.h * s) / 2 };
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * devicePixelRatio));
    canvas.height = Math.max(1, Math.round(r.height * devicePixelRatio));
    fit();
    draw();
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!img) return;
    ctx.setTransform(view.s, 0, 0, view.s, view.ox, view.oy);
    ctx.imageSmoothingEnabled = view.s < 2;
    ctx.drawImage(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const o of state.observations.filter((o) => o.image === state.activeImage)) {
      const [u, v] = toDisplay(o.px, o.py);
      const x = u * view.s + view.ox;
      const y = v * view.s + view.oy;
      const active = o.gcp === state.activeGcp;
      const r = 10 * devicePixelRatio;
      ctx.strokeStyle = active ? '#e8590c' : 'rgba(255,255,255,.7)';
      ctx.lineWidth = 2 * devicePixelRatio;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.moveTo(x - r * 1.8, y); ctx.lineTo(x + r * 1.8, y);
      ctx.moveTo(x, y - r * 1.8); ctx.lineTo(x, y + r * 1.8);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = `${12 * devicePixelRatio}px system-ui`;
      ctx.fillText(o.gcp, x + r * 1.2, y - r * 1.2);
    }
    drawSuggestion();
  }

  // Suggested target (marker yellow, dashed) and the predicted search area.
  function drawSuggestion() {
    const sg = currentSuggestion();
    if (!sg) return;
    const dpr = devicePixelRatio;
    const screen = (p) => { const [u, v] = toDisplay(p.x, p.y); return [u * view.s + view.ox, v * view.s + view.oy]; };
    ctx.save();
    ctx.setLineDash([6 * dpr, 5 * dpr]);
    if (sg.area) {
      const [x, y] = screen(sg.area);
      ctx.strokeStyle = 'rgba(245, 192, 48, .75)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, sg.area.radius * view.s, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (sg.pick) {
      const [x, y] = screen(sg.pick);
      const r = 14 * dpr;
      ctx.strokeStyle = '#1B2A35';
      ctx.lineWidth = 5 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#F5C030';
      ctx.lineWidth = 2.5 * dpr;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(x + dx * r * 0.45, y + dy * r * 0.45);
        ctx.lineTo(x + dx * r * 1.6, y + dy * r * 1.6);
      }
      ctx.stroke();
      ctx.font = `600 ${12 * dpr}px system-ui`;
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = '#1B2A35';
      ctx.strokeText(`${sg.gcp}?`, x + r * 1.2, y - r * 1.2);
      ctx.fillStyle = '#F5C030';
      ctx.fillText(`${sg.gcp}?`, x + r * 1.2, y - r * 1.2);
    }
    ctx.restore();
  }

  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * devicePixelRatio, (e.clientY - r.top) * devicePixelRatio];
  };

  canvas.addEventListener('wheel', (e) => {
    if (!img) return;
    e.preventDefault();
    const [cx, cy] = toCanvas(e);
    const k = Math.exp(-e.deltaY * 0.0015);
    const s = Math.min(Math.max(view.s * k, 0.02), 20);
    view = { s, ox: cx - (cx - view.ox) * (s / view.s), oy: cy - (cy - view.oy) * (s / view.s) };
    draw();
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (!img) return;
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = toCanvas(e);
    drag = { x, y, ox: view.ox, oy: view.oy, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = toCanvas(e);
    if (Math.hypot(x - drag.x, y - drag.y) > 4 * devicePixelRatio) drag.moved = true;
    if (drag.moved) { view.ox = drag.ox + x - drag.x; view.oy = drag.oy + y - drag.y; draw(); }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const wasClick = !drag.moved;
    drag = null;
    if (!wasClick || !state.activeGcp) return;
    const [x, y] = toCanvas(e);
    const pick = currentSuggestion()?.pick;
    if (pick) {
      const [su, sv] = toDisplay(pick.x, pick.y);
      if (Math.hypot(su * view.s + view.ox - x, sv * view.s + view.oy - y) < 18 * devicePixelRatio) {
        acceptSuggestion();
        return;
      }
    }
    const u = (x - view.ox) / view.s;
    const v = (y - view.oy) / view.s;
    if (u >= 0 && v >= 0 && u <= size.w && v <= size.h) setMark(...toRaw(u, v));
  });
  canvas.addEventListener('dblclick', () => { fit(); draw(); });

  new ResizeObserver(resize).observe(canvas);

  return {
    draw,
    toDisplay,
    toRaw,
    get loaded() { return !!img; },
    /** Raw (stored) size of the current photo: [width, height]. */
    get rawSize() { return [orient.w, orient.h]; },
    /** Centre the raw point (x, y) with `radius` raw pixels around it in view. */
    zoomTo(x, y, radius) {
      if (!img) return;
      const [u, v] = toDisplay(x, y);
      const s = Math.min(Math.max(Math.min(canvas.width, canvas.height) / (2 * radius), 0.02), 20);
      view = { s, ox: canvas.width / 2 - u * s, oy: canvas.height / 2 - v * s };
      draw();
    },
    /** Visible part of the photo in displayed pixels: {x, y, w, h}, or null. */
    visible() {
      if (!img) return null;
      const x0 = Math.max(0, -view.ox / view.s);
      const y0 = Math.max(0, -view.oy / view.s);
      const x1 = Math.min(size.w, (canvas.width - view.ox) / view.s);
      const y1 = Math.min(size.h, (canvas.height - view.oy) / view.s);
      return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
    },
    /** RGBA pixels of a rectangle in displayed pixels, clipped to the photo. */
    pixels(rect) {
      if (!img) return null;
      const x = Math.max(0, Math.floor(rect.x));
      const y = Math.max(0, Math.floor(rect.y));
      const w = Math.min(size.w, Math.ceil(rect.x + rect.w)) - x;
      const h = Math.min(size.h, Math.ceil(rect.y + rect.h)) - y;
      if (w < 16 || h < 16) return null;
      const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      g.drawImage(img, -x, -y);
      return { x, y, w, h, data: g.getImageData(0, 0, w, h).data };
    },
    clear() { release(); img = null; draw(); },
    /** Upright display orientation in effect for the current photo (1 = none). */
    get orientation() { return img ? orient.o : 1; },
    /**
     * Show an image URL (drawn upright by the browser per EXIF orientation) or
     * an ImageBitmap of decoded raw pixels (`meta.decoded`: never rotated).
     * `meta`: EXIF `{orientation, width, height}` of the photo (raw size).
     */
    async show(source, meta = {}) {
      let el = source;
      if (typeof source === 'string') {
        el = new Image();
        el.src = source;
        await el.decode();
      }
      const dw = el.naturalWidth ?? el.width;
      const dh = el.naturalHeight ?? el.height;
      size = { w: dw, h: dh };
      let o = meta.decoded ? 1 : meta.orientation ?? 1;
      const swaps = o >= 5 && o <= 8;
      // A browser that did not rotate shows the raw size for a 90° orientation.
      if (swaps && dw === meta.width && dh === meta.height && dw !== dh) o = 1;
      orient = swaps && o !== 1 ? { o, w: dh, h: dw } : { o, w: dw, h: dh };
      if (img !== el) release();
      img = el;
      fit();
      draw();
    },
  };
})();

async function openImage(name) {
  state.activeImage = name;
  showTab('photo');
  renderAll();
  const img = state.images.get(name);
  if (isTiff(name)) {
    setStatus(() => t('openingTiff', name));
    const bitmap = await createImageBitmap(await decodeTiff(img, 0));
    if (state.activeImage !== name) return; // another photo was opened meanwhile
    await viewer.show(bitmap, { ...img, decoded: true });
    const { width, height } = bitmap;
    setStatus(() => t('tiffOpened', name, width, height));
  } else {
    await viewer.show(imageUrl(img), img);
  }
  updateViewerBar();
  if (state.activeGcp && !findObs(state.activeGcp, name)) {
    const found = reviewResult(name);
    if (found) showFound(found);
    else {
      try { await suggestTarget(true); } catch (e) { console.warn('target search', e); }
    }
  }
}

// ---------- target suggestions ----------

const SEARCH_MAX_PIXELS = 6e6; // bigger visible areas are too slow to scan; zoom in first
const MAX_SEARCH_RADIUS = 1500; // raw px around the predicted position

/** The suggestion for the photo and GCP on screen, unless it is already marked. */
function currentSuggestion() {
  const s = state.suggestion;
  return s && s.image === state.activeImage && s.gcp === state.activeGcp && !findObs(s.gcp, s.image) ? s : null;
}

/** Where a GCP should be on a photo of raw size width × height, from GPS, height, heading and lens. */
function predict(gcp, img, width, height) {
  const i = state.gcps.findIndex((g) => g.name === gcp);
  const lonLat = state.gcpLonLat[i];
  if (i < 0 || !img || !lonLat || img.lon === undefined || !img.camera) return null;
  const shot = { lon: img.lon, lat: img.lat, alt: img.alt ?? null, width, height, camera: img.camera };
  return call(core.predictPosition, JSON.stringify(shot), lonLat[0], lonLat[1], state.gcps[i].z ?? NaN);
}

const predictActive = () => predict(state.activeGcp, state.images.get(state.activeImage), ...viewer.rawSize);

/**
 * The best detector result, in raw pixels (`toRaw` maps from the searched
 * pixels). The crispest, highest-contrast checker wins; being near the
 * estimate only breaks near-ties, since drone GPS can put it metres off.
 */
function chooseTarget(found, toRaw, p, area) {
  const weight = (c) => c.score * c.contrast
    * (p ? 0.85 + 0.15 * Math.exp(-2 * ((c.x - p.x) ** 2 + (c.y - p.y) ** 2) / area.radius ** 2) : 1);
  return found
    .map((c) => { const [x, y] = toRaw(c.x, c.y); return { x, y, score: c.score, contrast: c.contrast }; })
    .reduce((a, b) => (a && weight(a) >= weight(b) ? a : b), null);
}

/**
 * Look for a checkerboard target and suggest it. `auto` (a photo was just
 * opened): search around the predicted position only. Otherwise (Find
 * target): search the visible area when zoomed in, else the predicted area.
 */
async function suggestTarget(auto) {
  const { activeGcp: gcp, activeImage: image } = state;
  state.suggestion = null;
  if (!gcp || !image || !viewer.loaded || findObs(gcp, image)) { viewer.draw(); return; }

  const p = predictActive();
  const area = p && { x: p.x, y: p.y, radius: Math.min(p.radius, MAX_SEARCH_RADIUS) };
  const around = area && (() => {
    const [u, v] = viewer.toDisplay(area.x, area.y);
    return { x: u - area.radius, y: v - area.radius, w: 2 * area.radius, h: 2 * area.radius };
  })();
  const shown = viewer.visible();
  let rect;
  if (auto) rect = around;
  else rect = shown && shown.w * shown.h <= SEARCH_MAX_PIXELS ? shown : around;
  if (!rect) {
    setStatus(() => (auto ? t('noEstimate', gcp) : t('zoomInToFind')));
    viewer.draw();
    return;
  }
  const px = viewer.pixels(rect);
  if (!px) {
    setStatus(() => t('outsidePhoto', gcp));
    viewer.draw();
    return;
  }

  // Checker quadrants of 60 cm–1 m targets, when the scale is known.
  const [ringMin, ringMax] = p ? [0.08 / p.gsd, 0.5 / p.gsd] : [3, 80];
  const found = call(core.findTargets, px.data, px.w, px.h, ringMin, ringMax, 5);
  if (state.activeImage !== image || state.activeGcp !== gcp) return;

  const pick = chooseTarget(found, (x, y) => viewer.toRaw(px.x + x, px.y + y), p, area);
  state.suggestion = { gcp, image, pick, area };

  const searchedAround = rect === around;
  if (pick) {
    if (searchedAround) viewer.zoomTo(pick.x, pick.y, p ? Math.max(40, 1.5 / p.gsd) : 120);
    setStatus(() => t('suggested', gcp, Math.round(pick.score * 100)));
  } else if (searchedAround) {
    viewer.zoomTo(area.x, area.y, area.radius * 1.15);
    setStatus(() => t('noTargetNear', gcp));
  } else {
    setStatus(() => t('noTargetVisible'));
  }
  viewer.draw();
}

function acceptSuggestion() {
  const sg = currentSuggestion();
  if (!sg?.pick) return false;
  setMark(sg.pick.x, sg.pick.y);
  setStatus(() => t('accepted', sg.gcp));
  if (reviewResult(sg.image)) guard(reviewNext)();
  return true;
}

/** Esc: drop the suggestion; while reviewing, go on to the next photo. */
function dismissSuggestion() {
  const sg = currentSuggestion();
  if (!sg) return false;
  state.suggestion = null;
  viewer.draw();
  if (reviewResult(sg.image)) {
    state.review.skipped.add(sg.image);
    guard(reviewNext)();
  }
  return true;
}

// ---------- Find on all photos ----------

const FIND_ALL_PARALLEL = 2; // photos decoded at once: each is a full-size bitmap

/** Result of Find on all photos for the active GCP on a photo, if any. */
function reviewResult(image) {
  const r = state.review;
  return r && r.gcp === state.activeGcp ? r.results.get(image) ?? null : null;
}

/** Show a stored suggestion on the photo on screen. */
function showFound(found) {
  state.suggestion = { ...found };
  const p = found.pick ?? found.area;
  if (p) viewer.zoomTo(p.x, p.y, found.pick ? Math.max(40, 1.5 / found.gsd) : found.area.radius * 1.15);
  const r = state.review;
  const left = r.order.filter((n) => r.results.get(n)?.pick && !findObs(r.gcp, n) && !r.skipped.has(n)).length;
  setStatus(() => (found.pick
    ? t('reviewing', found.gcp, Math.round(found.pick.score * 100), left)
    : t('noTargetNear', found.gcp)));
  viewer.draw();
}

/** Look for the GCP's target on one photo, without showing it: decode, crop, detect. */
async function findOnPhoto(gcp, image) {
  const img = state.images.get(image);
  const blob = img.file ?? await (async () => {
    const res = await fetch(imageUrl(img), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(t('downloadFailed', res.status));
    return res.blob();
  })();
  // Raw pixels, as the estimate and gcp_list.txt use them.
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
  try {
    const { width, height } = bitmap;
    // A browser that rotated anyway: the raw grid is unknown, leave the photo for later.
    if (img.width && img.height && (width !== img.width || height !== img.height)) return null;
    const p = predict(gcp, img, width, height);
    if (!p) return null;
    const area = { x: p.x, y: p.y, radius: Math.min(p.radius, MAX_SEARCH_RADIUS) };
    const x0 = Math.max(0, Math.floor(area.x - area.radius));
    const y0 = Math.max(0, Math.floor(area.y - area.radius));
    const w = Math.min(width, Math.ceil(area.x + area.radius)) - x0;
    const h = Math.min(height, Math.ceil(area.y + area.radius)) - y0;
    if (w < 16 || h < 16) return null; // the GCP is outside this photo
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, -x0, -y0);
    const found = call(core.findTargets, g.getImageData(0, 0, w, h).data, w, h, 0.08 / p.gsd, 0.5 / p.gsd, 5);
    const pick = chooseTarget(found, (x, y) => [x0 + x, y0 + y], p, area);
    return { gcp, image, pick, area, gsd: p.gsd };
  } finally {
    bitmap.close();
  }
}

/** Find the active GCP's target on every nearby photo that is not marked yet, then review them. */
async function findOnAllPhotos() {
  const gcp = state.activeGcp;
  if (!gcp || state.review?.running) return;
  const order = rankedImages().slice(0, MAX_THUMBS).map((r) => r.name)
    .filter((n) => !findObs(gcp, n) && !isTiff(n));
  if (!order.length) { setStatus(() => t('findAllNothing', gcp)); return; }

  const review = { gcp, results: new Map(), order, skipped: new Set(), running: true };
  state.review = review;
  renderAll();
  let done = 0;
  setStatus(() => t('findAllProgress', gcp, done, order.length));
  try {
    await mapLimit(order, FIND_ALL_PARALLEL, async (name) => {
      if (state.review !== review) return; // replaced by a newer run
      try {
        const found = await findOnPhoto(gcp, name);
        if (found) review.results.set(name, found);
      } catch (e) { console.warn(name, e); }
      done++;
      if (state.review === review) {
        setStatus(() => t('findAllProgress', gcp, done, order.length));
        if (state.activeGcp === gcp) renderThumbs();
      }
    });
  } finally {
    review.running = false;
  }
  if (state.review !== review) return;
  const hits = order.filter((n) => review.results.get(n)?.pick).length;
  renderAll();
  if (!hits) { setStatus(() => t('findAllNone', gcp, order.length)); return; }
  setStatus(() => t('findAllDone', gcp, hits, order.length));
  if (state.activeGcp === gcp) await reviewNext();
}

/** Open the next photo with an unreviewed suggestion for the active GCP. */
async function reviewNext() {
  const r = state.review;
  if (!r || r.gcp !== state.activeGcp || r.running) return;
  const open = (n) => r.results.get(n)?.pick && !findObs(r.gcp, n) && !r.skipped.has(n);
  const at = r.order.indexOf(state.activeImage);
  const next = [...r.order.slice(at + 1), ...r.order.slice(0, Math.max(at, 0))].find(open);
  if (next) { await openImage(next); return; }
  const marks = state.observations.filter((o) => o.gcp === r.gcp).length;
  setStatus(() => t('reviewDone', r.gcp, marks));
}

// ---------- wiring ----------

await init({ module_or_path: new URL('./pkg/gcp_wasm_bg.wasm', import.meta.url) });
core.setLanguage(language());

const onFile = (id, fn) => $(id).addEventListener('change', guard(async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) await fn(files);
}));
onFile('gcp-file', ([f]) => loadGcpFile(f));
onFile('gcplist-file', loadGcpList);
onFile('image-files', addImages);
onFile('image-folder', addImages);
$('images-clear').addEventListener('click', guard(clearAllImages));
$('projection').addEventListener('change', guard(changeProjection));
$('radius').addEventListener('change', guard(renderAll));
$('export').addEventListener('click', guard(exportList));
$('export-projection').addEventListener('change', (e) => setExportChoice({ choice: e.target.value }));
$('export-projection-custom').addEventListener('change', (e) => setExportChoice({ custom: e.target.value }));
$('remove-mark').addEventListener('click', guard(removeMark));
$('find-target').addEventListener('click', guard(() => suggestTarget(false)));
$('find-all').addEventListener('click', guard(findOnAllPhotos));
document.addEventListener('keydown', guard(async (e) => {
  if (state.tab !== 'photo' || document.querySelector('dialog[open]')) return;
  if (e.target instanceof Element && e.target.closest('input, select, textarea')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' && acceptSuggestion()) e.preventDefault();
  else if (e.key === 'Escape' && dismissSuggestion()) e.preventDefault();
  else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); await suggestTarget(false); }
}));
$('tab-map').addEventListener('click', () => showTab('map'));
// Leaflet needs telling when its box changes size (window, rail or strip resized).
new ResizeObserver(() => { if (state.tab === 'map') map.invalidate(); }).observe($('map'));
$('tab-photo').addEventListener('click', () => showTab('photo'));
$('add-gcp').addEventListener('click', () => map.setAdding(!map.adding));

// ---------- resizable rail and photo strip ----------

const LAYOUT_KEY = 'open-gcp-editor:layout';
const PANES = {
  // rail width in px
  rail: { el: 'split-rail', prop: '--rail', min: 220, max: () => Math.max(220, Math.min(640, innerWidth * 0.5)) },
  // thumbnail width in px: the strip is about 2/3 of it plus the label tall
  strip: { el: 'split-strip', prop: '--thumb', min: 96, max: () => Math.max(96, innerHeight * 0.45 * 1.5) },
  // GCP checklist height in px; two handles, above its heading and above the export options
  gcps: { el: 'split-gcps', prop: '--gcps', min: 64, max: () => Math.max(64, innerHeight * 0.8) },
};
// The drag handles: which pane each resizes, the new size from a pointer move (dx, dy),
// and which arrow keys grow it.
const HANDLES = [
  { el: 'split-rail', key: 'rail', cursor: 'col', drag: (s, dx) => s.size + dx, grow: { ArrowRight: 1, ArrowLeft: -1 } },
  // dragging up makes the strip taller
  { el: 'split-strip', key: 'strip', cursor: 'row', drag: (s, dx, dy) => s.size - dy * 1.5, grow: { ArrowUp: 1, ArrowDown: -1 } },
  // the line above the export options: down makes the list taller
  { el: 'split-gcps', key: 'gcps', cursor: 'row', drag: (s, dx, dy) => s.size + dy, grow: { ArrowDown: 1, ArrowUp: -1 } },
  // the line above the list's heading: up makes the list taller, and the rail scrolls
  // along so the list's bottom stays put and its top follows the pointer
  { el: 'split-gcps-top', key: 'gcps', cursor: 'row', drag: (s, dx, dy) => s.size - dy, grow: { ArrowUp: 1, ArrowDown: -1 }, anchorBottom: true },
];

const layout = (() => {
  try { return JSON.parse(localStorage.getItem(LAYOUT_KEY)) ?? {}; } catch { return {}; }
})();

function paneSize(key) {
  const v = parseFloat(getComputedStyle($(PANES[key].el)).getPropertyValue(PANES[key].prop));
  if (!Number.isNaN(v)) return v;
  if (key === 'rail') return $('split-rail').previousElementSibling.getBoundingClientRect().width;
  if (key === 'gcps') return $('gcp-list').getBoundingClientRect().height;
  return document.querySelector('.thumb')?.getBoundingClientRect().width ?? 180;
}

/** Set (or with null, reset) a pane size; it is kept for the next visit. */
function setPaneSize(key, px) {
  const { prop, min, max } = PANES[key];
  const root = document.documentElement.style;
  document.documentElement.classList.toggle(`sized-${key}`, px !== null);
  if (px === null) {
    root.removeProperty(prop);
    delete layout[key];
  } else {
    const v = Math.round(Math.min(max(), Math.max(min, px)));
    root.setProperty(prop, `${v}px`);
    layout[key] = v;
  }
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  const now = Math.round(paneSize(key));
  for (const h of HANDLES.filter((x) => x.key === key)) {
    Object.assign($(h.el), { ariaValueNow: String(now), ariaValueMin: String(min), ariaValueMax: String(Math.round(max())) });
  }
}

for (const h of HANDLES) {
  const handle = $(h.el);
  const pane = PANES[h.key];
  const rail = handle.closest('.rail');
  /** Resize, keeping the list's bottom edge in place for a handle above it. */
  const resize = (px, from = paneSize(h.key), scroll = rail?.scrollTop) => {
    setPaneSize(h.key, px);
    if (h.anchorBottom && rail) rail.scrollTop = scroll + (paneSize(h.key) - from);
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, size: paneSize(h.key), scroll: rail?.scrollTop };
    document.body.classList.add(`resizing-${h.cursor}`);
    handle.classList.add('dragging');
    const move = (ev) => resize(h.drag(start, ev.clientX - start.x, ev.clientY - start.y), start.size, start.scroll);
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.body.classList.remove('resizing-col', 'resizing-row');
      handle.classList.remove('dragging');
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('dblclick', () => setPaneSize(h.key, null));
  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 64 : 16;
    if (e.key in h.grow) resize(paneSize(h.key) + h.grow[e.key] * step);
    else if (e.key === 'Home') resize(pane.min);
    else if (e.key === 'End') resize(pane.max());
    else if (e.key === 'Enter' || e.key === 'Escape') setPaneSize(h.key, null);
    else return;
    e.preventDefault();
    e.stopPropagation(); // not the photo shortcuts (Enter accepts a suggestion)
  });
}
for (const key of Object.keys(PANES)) if (layout[key]) setPaneSize(key, layout[key]);

// ---------- language ----------

$('lang').replaceChildren(...Object.entries(LANGUAGES).map(([code, label]) => {
  const option = new Option(code.toUpperCase(), code);
  option.title = label;
  return option;
}));
$('lang').value = language();
$('lang').addEventListener('change', (e) => {
  setLanguage(e.target.value);
  core.setLanguage(language());
  map.relabel();
  renderAll();
  // Repeat the last status in the new language when it came from the UI.
  if (typeof lastStatus.msg === 'function') setStatus(lastStatus.msg, lastStatus.isError);
});

applyStatic();
setStatus(lastStatus.msg);
restore();
showTab('map');
renderAll();
detectWebodm();
