// Open GCP Editor UI. All parsing, projection and EXIF logic lives in the
// Rust core (./pkg, built by scripts/build-plugin.*); this file is only UI.
import init, * as core from './pkg/gcp_wasm.js';

const EXIF_BYTES = 512 * 1024; // EXIF sits at the start of a JPEG
const MAX_THUMBS = 40;
const STORAGE_KEY = 'open-gcp-editor:v1';

const state = {
  projection: '',
  gcps: [],          // {name, x, y, z}
  gcpLonLat: [],     // [lon, lat] per gcp, same order
  images: new Map(), // name -> {file, lon, lat, width, height, url}
  observations: [],  // {gcp, image, px, py}
  activeGcp: null,
  activeImage: null,
  tab: 'map',        // 'map' | 'photo'
};

const $ = (id) => document.getElementById(id);
const call = (fn, ...args) => JSON.parse(fn(...args));

function setStatus(msg, isError = false) {
  $('status').textContent = msg;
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
    if (state.gcps.length) setStatus(`Sesi sebelumnya dipulihkan: ${state.gcps.length} GCP, ${state.observations.length} tanda. Pilih ulang foto untuk melanjutkan.`);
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
const DELIMITER_LABEL = { comma: 'koma', semicolon: 'titik koma', tab: 'tab', whitespace: 'spasi' };
const ROLES = {
  name: { label: 'Nama', none: '(otomatis: GCP1, GCP2, …)' },
  x: { label: 'X', none: '— pilih kolom —' },
  y: { label: 'Y', none: '— pilih kolom —' },
  z: { label: 'Z', none: '(tidak ada, isi 0)' },
};

async function loadGcpFile(file) {
  csv.text = await file.text();
  $('csv-title').textContent = `Import koordinat GCP — ${file.name}`;
  $('csv-delimiter').value = '';
  $('csv-projection').value = $('projection').value;
  readCsv({ delimiter: null, has_header: null });
  $('csv-dialog').showModal();
}

/** (Re)split the file; resets the column mapping to the new guess. */
function readCsv(options) {
  csv.table = call(core.readCsvTable, csv.text, JSON.stringify(options));
  csv.mapping = { ...csv.table.guess };
  $('csv-delimiter').options[0].textContent = `Otomatis (${DELIMITER_LABEL[csv.table.delimiter]})`;
  $('csv-header').checked = csv.table.has_header;
  for (const [role, { none }] of Object.entries(ROLES)) {
    const select = $(`map-${role}`);
    select.replaceChildren(new Option(none, ''),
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
      tag.textContent = ROLES[role].label;
      el.append(tag);
    }
    el.append(text);
    return el;
  };
  const head = document.createElement('tr');
  head.append(th('Baris', null, 'line'), ...columns.map((c, i) => th(c, roleOf(i))));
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
  $('csv-more').textContent = rows.length > PREVIEW_ROWS
    ? `Menampilkan ${PREVIEW_ROWS} dari ${rows.length} baris data.` : `${rows.length} baris data.`;
}

/** Sanity checks that catch swapped columns or a wrong projection.
 *  Impossible coordinates throw (import blocked); doubtful ones are warnings. */
function csvWarnings(gcps, lonLat) {
  const warnings = [];
  const bad = lonLat.findIndex(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90);
  if (bad >= 0) {
    const g = gcps[bad];
    throw new Error(`${g.name} (X ${g.x}, Y ${g.y}) tidak bisa dikonversi ke lintang/bujur yang valid. Kolom X/Y mungkin tertukar atau proyeksinya salah.`);
  }
  const [lon0, lat0] = lonLat[0];
  const spread = call(core.rankImages, lon0, lat0,
    JSON.stringify(lonLat.map(([lon, lat], i) => ({ name: gcps[i].name, lon, lat }))), Number.MAX_VALUE);
  const far = spread[spread.length - 1];
  if (far.distance_m > 50_000) {
    warnings.push(`${far.name} berjarak ${(far.distance_m / 1000).toFixed(0)} km dari ${gcps[0].name}. Periksa kolom X/Y dan proyeksi.`);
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
    if (!projection) throw new Error('Isi proyeksi sistem koordinat file (mis. EPSG:32748).');
    core.checkProjection(projection);
    const lonLat = call(core.gcpsToWgs84, projection, JSON.stringify(gcps));
    const warnings = csvWarnings(gcps, lonLat);
    const [lon, lat] = lonLat[0];
    const g = gcps[0];
    result.className = 'csv-result';
    result.replaceChildren(`${gcps.length} GCP siap diimpor. Contoh: ${g.name} (X ${g.x}, Y ${g.y}, Z ${g.z}) → lintang ${lat.toFixed(6)}, bujur ${lon.toFixed(6)} `);
    const a = document.createElement('a');
    a.href = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=17/${lat.toFixed(6)}/${lon.toFixed(6)}`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = '(lihat di peta)';
    result.append(a);
    for (const w of warnings) {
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
  setStatus(`${csv.gcps.length} GCP diimpor (${projection}).` +
    (dropped ? ` ${dropped} tanda untuk GCP yang tidak ada lagi dihapus.` : ''));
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

async function loadGcpList(file) {
  const list = call(core.parseGcpList, await file.text());
  $('projection').value = list.projection;
  state.observations = list.observations;
  setGcps(list.gcps, list.projection);
  map.fit();
  setStatus(`gcp_list.txt dibuka: ${list.gcps.length} GCP, ${list.observations.length} tanda.`);
}

function changeProjection() {
  const projection = $('projection').value.trim();
  if (!projection) return;
  setGcps(state.gcps, projection);
  setStatus(`Proyeksi diatur ke ${projection}.`);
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

/** Folder of a file picked with "Tambah folder" (empty for single files). */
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
    throw new Error(`Tidak ada foto (JPG/TIFF/PNG) di pilihan ini${others ? ` (${others} file lain dilewati)` : ''}.`);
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
      lon: info.gps?.lon, lat: info.gps?.lat,
      width: info.width, height: info.height, orientation: info.orientation,
    });
    if (info.gps) withGps++;
    if (++done % 25 === 0) setStatus(`Membaca EXIF ${done}/${fresh.length}…`);
  });

  const folders = new Set(fresh.map(folderOf).filter(Boolean));
  const parts = [`${fresh.length} foto ditambahkan${folders.size ? ` dari ${folders.size} folder` : ''} (${withGps} ber-GPS)`];
  parts.push(`total ${state.images.size} foto`);
  if (duplicates.length) {
    const shown = duplicates.slice(0, 3).join(', ') + (duplicates.length > 3 ? ', …' : '');
    parts.push(`${duplicates.length} dilewati karena namanya sudah ada (${shown})`);
  }
  if (others) parts.push(`${others} file bukan foto dilewati`);
  setStatus(parts.join(' · ') + '.', duplicates.length > 0 && fresh.length === 0);
  renderAll();
  map.fit();
}

function clearAllImages() {
  const n = state.images.size;
  clearImages();
  renderAll();
  setStatus(`${n} foto dihapus dari daftar. Tanda yang sudah dibuat tetap tersimpan.`);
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
  if (!res.ok) throw new Error(`Foto tidak bisa diunduh (${res.status}).`);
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
const TASK_STATUS = { 10: 'antre', 20: 'diproses', 30: 'gagal', 40: 'selesai', 50: 'dibatalkan' };
const webodm = { tasks: [] };

class HttpError extends Error {
  constructor(res, url, detail) {
    super(`WebODM menjawab ${res.status} untuk ${url}${detail ? `: ${detail}` : ''}`);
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
      throw new Error('Endpoint plugin untuk daftar foto belum aktif di server. Restart WebODM setelah memasang '
        + 'atau memperbarui plugin ini (WebODM installer: tutup lalu buka lagi aplikasinya; Docker: ./webodm.sh restart).');
    }
    if (e instanceof HttpError && e.status === 404) throw new Error('Task tidak ditemukan di WebODM.');
    if (e instanceof HttpError && e.status === 403) throw new Error('Anda tidak punya akses ke project task ini.');
    throw e;
  }
}

/** Show the WebODM button only when the editor runs inside WebODM. */
async function detectWebodm() {
  try {
    const projects = await getJson('/api/projects/?ordering=-created_at');
    $('webodm-open').hidden = !Array.isArray(projects);
  } catch {
    // Standalone: no WebODM API here.
  }
}

async function openWebodmDialog() {
  const projects = await getJson('/api/projects/?ordering=-created_at');
  if (!projects.length) throw new Error('Belum ada project di WebODM.');
  $('webodm-project').replaceChildren(...projects.map((p) => new Option(p.name, p.id)));
  $('webodm-error').hidden = true;
  $('webodm-info').textContent = 'Foto diambil langsung dari server WebODM, tanpa unggah ulang. Posisi GPS dibaca dari bagian awal tiap file.';
  $('webodm-dialog').showModal();
  await loadWebodmTasks();
}

async function loadWebodmTasks() {
  const pid = $('webodm-project').value;
  $('webodm-load').disabled = true;
  $('webodm-task').replaceChildren(new Option('Memuat…', ''));
  webodm.tasks = await getJson(`/api/projects/${encodeURIComponent(pid)}/tasks/?ordering=-created_at`);
  const tasks = webodm.tasks.filter((t) => t.images_count > 0);
  $('webodm-task').replaceChildren(...(tasks.length
    ? tasks.map((t) => new Option(
      `${t.name || 'Task tanpa nama'} — ${t.images_count} foto${TASK_STATUS[t.status] ? ` (${TASK_STATUS[t.status]})` : ''}`, t.id))
    : [new Option('Tidak ada task berisi foto', '')]));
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
  const label = task?.name || 'Task tanpa nama';
  $('webodm-dialog').close();
  setStatus(`Mengambil daftar foto task "${label}"…`);

  const { images } = await getTaskImages(tid);
  if (!images.length) {
    throw new Error(`Foto asli task "${label}" tidak ada di server WebODM (misalnya task hasil impor).`);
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
      lon: info.gps?.lon, lat: info.gps?.lat,
      width: info.width, height: info.height, orientation: info.orientation,
    });
    if (info.gps) withGps++;
    if (++done % 10 === 0) setStatus(`Membaca EXIF dari WebODM ${done}/${images.length}…`);
  });

  setStatus(`${images.length} foto dari task "${label}" dimuat, ${withGps} punya posisi GPS.`);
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

function exportList() {
  const projection = $('projection').value.trim();
  const text = core.exportGcpList(projection, JSON.stringify(state.gcps), JSON.stringify(state.observations));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = 'gcp_list.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const perGcp = new Set(state.observations.map((o) => o.gcp)).size;
  setStatus(`gcp_list.txt diekspor: ${state.observations.length} tanda pada ${perGcp} GCP. ODM menyarankan tiap GCP ditandai di minimal 3 foto.`);
}

// ---------- rendering ----------

function renderGcps() {
  const ul = $('gcp-list');
  ul.replaceChildren(...state.gcps.map((g) => {
    const li = document.createElement('li');
    const n = state.observations.filter((o) => o.gcp === g.name).length;
    li.innerHTML = `<span></span><span class="count">${n}</span>`;
    li.firstChild.textContent = g.name;
    li.title = `${g.x}, ${g.y}, ${g.z}`;
    li.classList.toggle('active', g.name === state.activeGcp);
    li.onclick = () => { state.activeGcp = g.name; renderAll(); map.panToActive(); };
    li.ondblclick = () => openGcpDialog(g, false);
    return li;
  }));
  if (!state.gcps.length) ul.innerHTML = '<li class="empty">Belum ada GCP</li>';
}

function renderThumbs() {
  const box = $('thumbs');
  const ranked = rankedImages().slice(0, MAX_THUMBS);
  $('images-title').textContent = state.activeGcp ? `Foto terdekat ke ${state.activeGcp}` : 'Foto terdekat';
  if (!ranked.length) {
    box.innerHTML = `<p class="empty">${state.images.size ? 'Tidak ada foto dalam radius.' : 'Belum ada foto.'}</p>`;
    return;
  }
  box.replaceChildren(...ranked.map(({ name, distance_m }) => {
    const div = document.createElement('div');
    div.className = 'thumb';
    div.classList.toggle('active', name === state.activeImage);
    div.classList.toggle('marked', !!findObs(state.activeGcp, name));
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
  $('images-clear').disabled = !state.images.size;
  $('remove-mark').disabled = !findObs(state.activeGcp, state.activeImage);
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
  if (isMap) map.invalidate();
  else map.setAdding(false);
  updateViewerBar();
}

function updateViewerBar() {
  if (state.tab === 'map') {
    const withGps = [...state.images.values()].filter((i) => i.lon !== undefined).length;
    $('viewer-title').textContent = map.adding
      ? 'Klik lokasi di peta untuk menempatkan GCP baru (Esc: batal)'
      : `${state.gcps.length} GCP · ${withGps} foto ber-GPS`;
    $('hint').textContent = 'Klik GCP: pilih · Klik GCP terpilih atau klik dua kali di daftar: edit · Klik titik foto: buka foto';
  } else {
    const rotated = state.activeImage && viewer.orientation !== 1
      ? ` (ditampilkan tegak, orientasi EXIF ${viewer.orientation})` : '';
    $('viewer-title').textContent = state.activeImage
      ? `${state.activeImage}${rotated} — klik untuk menandai ${state.activeGcp ?? '(pilih GCP)'}`
      : 'Pilih foto dari daftar atau dari peta';
    $('hint').textContent = 'Scroll: zoom · Seret: geser · Klik: tandai posisi GCP · Klik dua kali: pas layar';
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
  $('gcp-dialog-title').textContent = isNew ? 'GCP baru' : `Edit ${gcp.name}`;
  $('gcp-name').value = gcp.name;
  $('gcp-x').value = gcp.x;
  $('gcp-y').value = gcp.y;
  $('gcp-z').value = gcp.z;
  $('gcp-delete').hidden = isNew;
  const n = state.observations.filter((o) => o.gcp === gcp.name).length;
  $('gcp-info').textContent = `Koordinat dalam ${state.projection}.` +
    (isNew ? ' X/Y diambil dari titik yang diklik; ganti dengan hasil survei bila ada.' : ` Ditandai di ${n} foto.`);
  $('gcp-error').hidden = true;
  $('gcp-dialog').showModal();
  $('gcp-name').select();
}

function addGcpAt(lat, lon) {
  if (!state.projection) {
    throw new Error('Isi kolom Proyeksi dulu: koordinat GCP baru disimpan dalam sistem koordinat itu.');
  }
  const [x, y] = call(core.wgs84ToProjection, state.projection, lon, lat);
  const geographic = Math.abs(x) <= 180 && Math.abs(y) <= 90;
  const round = (v) => Number(v.toFixed(geographic ? 8 : 3));
  openGcpDialog({ name: nextGcpName(), x: round(x), y: round(y), z: 0 }, true);
}

function saveGcp() {
  const name = $('gcp-name').value.trim().split(/\s+/).join('_');
  const [x, y, z] = ['gcp-x', 'gcp-y', 'gcp-z'].map((id) => Number($(id).value));
  if (!name) throw new Error('Nama GCP wajib diisi.');
  if (![x, y, z].every(Number.isFinite) || $('gcp-x').value === '' || $('gcp-y').value === '') {
    throw new Error('X, Y dan Z harus berupa angka.');
  }
  if (state.gcps.some((g) => g.name === name && g.name !== editingGcp)) {
    throw new Error(`Nama ${name} sudah dipakai GCP lain.`);
  }
  const gcp = { name, x, y, z };
  let gcps;
  if (editingGcp === null) {
    gcps = [...state.gcps, gcp];
  } else {
    gcps = state.gcps.map((g) => (g.name === editingGcp ? gcp : g));
    for (const o of state.observations) if (o.gcp === editingGcp) o.gcp = name;
  }
  if (editingGcp === null || state.activeGcp === editingGcp) state.activeGcp = name;
  const verb = editingGcp === null ? 'ditambahkan' : 'disimpan';
  setGcps(gcps, state.projection);
  setStatus(`${name} ${verb}.`);
}

function deleteGcp() {
  const name = editingGcp;
  const n = state.observations.filter((o) => o.gcp === name).length;
  if (!confirm(`Hapus ${name}${n ? ` beserta ${n} tanda di foto` : ''}?`)) return false;
  state.observations = state.observations.filter((o) => o.gcp !== name);
  setGcps(state.gcps.filter((g) => g.name !== name), state.projection);
  setStatus(`${name} dihapus.`);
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
  const COLOR = { none: '#e8590c', few: '#f2b705', ok: '#1e8e3e', near: '#1769aa', image: '#7b8794' };
  const m = L.map($('map'), { maxZoom: 22 }).setView([-2.5, 118], 5);
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 22, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 22, maxNativeZoom: 19, attribution: 'Citra &copy; Esri',
  });
  osm.addTo(m);
  L.control.layers({ OpenStreetMap: osm, 'Citra satelit (Esri)': imagery }, null, { position: 'topright' }).addTo(m);
  L.control.scale({ imperial: false }).addTo(m);

  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => {
    const div = L.DomUtil.create('div', 'map-legend');
    div.innerHTML = [
      [COLOR.none, 'GCP belum ditandai'], [COLOR.few, 'GCP di 1–2 foto'], [COLOR.ok, 'GCP di ≥ 3 foto'],
      [COLOR.near, 'Foto dalam radius'], [COLOR.image, 'Foto lain'],
    ].map(([c, t]) => `<i style="background:${c}"></i>${t}`).join('<br>');
    return div;
  };
  legend.addTo(m);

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
      L.circleMarker(latLng, {
        radius: active ? 9 : 7, weight: active ? 3 : 2, color: active ? '#111' : '#fff', fillOpacity: 1,
        fillColor: n === 0 ? COLOR.none : n < 3 ? COLOR.few : COLOR.ok,
      })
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
    draw, fit, panToActive, setAdding,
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
    const u = (x - view.ox) / view.s;
    const v = (y - view.oy) / view.s;
    if (u >= 0 && v >= 0 && u <= size.w && v <= size.h) setMark(...toRaw(u, v));
  });
  canvas.addEventListener('dblclick', () => { fit(); draw(); });

  new ResizeObserver(resize).observe(canvas);

  return {
    draw,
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
    setStatus(`Membuka TIFF ${name}…`);
    const bitmap = await createImageBitmap(await decodeTiff(img, 0));
    if (state.activeImage !== name) return; // another photo was opened meanwhile
    await viewer.show(bitmap, { ...img, decoded: true });
    setStatus(`${name}: ${bitmap.width} × ${bitmap.height} piksel (TIFF).`);
  } else {
    await viewer.show(imageUrl(img), img);
  }
  updateViewerBar();
}

// ---------- wiring ----------

await init({ module_or_path: new URL('./pkg/gcp_wasm_bg.wasm', import.meta.url) });

const onFile = (id, fn) => $(id).addEventListener('change', guard(async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) await fn(files);
}));
onFile('gcp-file', ([f]) => loadGcpFile(f));
onFile('gcplist-file', ([f]) => loadGcpList(f));
onFile('image-files', addImages);
onFile('image-folder', addImages);
$('images-clear').addEventListener('click', guard(clearAllImages));
$('projection').addEventListener('change', guard(changeProjection));
$('radius').addEventListener('change', guard(renderAll));
$('export').addEventListener('click', guard(exportList));
$('remove-mark').addEventListener('click', guard(removeMark));
$('tab-map').addEventListener('click', () => showTab('map'));
$('tab-photo').addEventListener('click', () => showTab('photo'));
$('add-gcp').addEventListener('click', () => map.setAdding(!map.adding));

restore();
showTab('map');
renderAll();
detectWebodm();
