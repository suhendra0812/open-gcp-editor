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

async function loadImages(files) {
  let withGps = 0;
  let done = 0;
  for (const file of files) {
    let info = { gps: null };
    try { info = await readInfo(file); } catch (e) { console.warn(file.name, e); }
    const prev = state.images.get(file.name);
    if (prev?.url) URL.revokeObjectURL(prev.url);
    state.images.set(file.name, {
      file, url: null,
      lon: info.gps?.lon, lat: info.gps?.lat,
      width: info.width, height: info.height,
    });
    if (info.gps) withGps++;
    if (++done % 25 === 0) setStatus(`Membaca EXIF ${done}/${files.length}…`);
  }
  setStatus(`${files.length} foto dimuat, ${withGps} punya posisi GPS.`);
  renderAll();
}

function imageUrl(img) {
  img.url ??= URL.createObjectURL(img.file);
  return img.url;
}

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
    li.onclick = () => { state.activeGcp = g.name; renderAll(); };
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
    img.src = imageUrl(state.images.get(name));
    const label = document.createElement('div');
    label.className = 'label';
    label.innerHTML = '<span></span><span></span>';
    label.children[0].textContent = name;
    label.children[1].textContent = distance_m === null ? '' : `${distance_m.toFixed(0)} m`;
    div.append(img, label);
    div.onclick = guard(() => openImage(name));
    return div;
  }));
}

function renderAll() {
  renderGcps();
  renderThumbs();
  viewer.draw();
  $('export').disabled = !state.observations.length;
  $('remove-mark').disabled = !findObs(state.activeGcp, state.activeImage);
}

// ---------- viewer: zoom / pan / click-to-mark on a canvas ----------

const viewer = (() => {
  const canvas = $('viewer');
  const ctx = canvas.getContext('2d');
  let img = null;
  let view = { s: 1, ox: 0, oy: 0 }; // screen = image * s + offset
  let drag = null;

  function fit() {
    if (!img) return;
    const s = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
    view = { s, ox: (canvas.width - img.naturalWidth * s) / 2, oy: (canvas.height - img.naturalHeight * s) / 2 };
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
      const x = o.px * view.s + view.ox;
      const y = o.py * view.s + view.oy;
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
    const px = (x - view.ox) / view.s;
    const py = (y - view.oy) / view.s;
    if (px >= 0 && py >= 0 && px <= img.naturalWidth && py <= img.naturalHeight) setMark(px, py);
  });
  canvas.addEventListener('dblclick', () => { fit(); draw(); });

  new ResizeObserver(resize).observe(canvas);

  return {
    draw,
    async show(url) {
      const el = new Image();
      el.src = url;
      await el.decode();
      img = el;
      fit();
      draw();
    },
  };
})();

async function openImage(name) {
  state.activeImage = name;
  $('viewer-title').textContent = `${name} — klik untuk menandai ${state.activeGcp ?? '(pilih GCP)'}`;
  renderAll();
  await viewer.show(imageUrl(state.images.get(name)));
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
onFile('image-files', loadImages);
$('projection').addEventListener('change', guard(changeProjection));
$('radius').addEventListener('change', guard(renderAll));
$('export').addEventListener('click', guard(exportList));
$('remove-mark').addEventListener('click', guard(removeMark));

restore();
renderAll();
