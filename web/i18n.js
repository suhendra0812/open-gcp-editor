// UI text in English and Indonesian.
//
// Language: the user's own choice (saved), else the language WebODM passes
// (`?lang=` from the plugin page, or the WebODM page's <html lang>), else the
// browser's. Any language other than Indonesian falls back to English.

const LANG_KEY = 'open-gcp-editor:lang';
export const LANGUAGES = { en: 'English', id: 'Bahasa Indonesia' };

const normalize = (code) => {
  const base = String(code ?? '').trim().toLowerCase().split(/[-_]/)[0];
  if (!base) return null;
  return base === 'id' || base === 'in' ? 'id' : 'en';
};

function hostLanguage() {
  const param = new URLSearchParams(location.search).get('lang');
  if (param) return param;
  try {
    // Inside WebODM the editor is an iframe on the same origin.
    if (window.parent !== window) return window.parent.document.documentElement.lang;
  } catch { /* cross-origin parent */ }
  return null;
}

export function detectLanguage() {
  return normalize(localStorage.getItem(LANG_KEY))
    ?? normalize(hostLanguage())
    ?? normalize(navigator.languages?.[0] ?? navigator.language)
    ?? 'en';
}

let lang = detectLanguage();
export const language = () => lang;

/** Switch language and remember the user's choice. */
export function setLanguage(code) {
  lang = normalize(code) ?? 'en';
  localStorage.setItem(LANG_KEY, lang);
  applyStatic();
}

const plural = (n, one, many) => (n === 1 ? one : many);

const TEXT = {
  en: {
    // static labels (data-i18n attributes)
    language: 'Language',
    coordinates: 'Coordinates',
    loadGcps: 'Load GCP coordinates',
    loadGcpsTitle: 'CSV or TXT file with a name, X, Y and Z per point',
    openList: 'Open gcp_list.txt',
    openListTitle: 'Continue a gcp_list.txt made earlier, marks included',
    projection: 'Projection',
    projectionPlaceholder: 'e.g. EPSG:32748',
    photos: 'Photos',
    addPhotos: 'Add photos',
    addPhotosTitle: 'Pick one or more photos; repeat for photos in other folders',
    addFolder: 'Add folder',
    addFolderTitle: 'Add every photo in a folder, subfolders included; repeat for other folders',
    clearPhotos: 'Clear',
    clearPhotosTitle: 'Remove all photos from the list (marks are kept)',
    fromWebodm: 'Use photos from WebODM',
    radius: 'Search radius (m)',
    gcps: 'Ground control points',
    exportList: 'Export gcp_list.txt',
    tabMap: 'Map',
    tabPhoto: 'Photo',
    addGcp: 'Add GCP',
    removeMark: 'Remove mark',
    findTarget: 'Find target',
    resizeRail: 'Drag to resize the side panel (arrow keys too; double-click resets)',
    resizeStrip: 'Drag to resize the photo strip (arrow keys too; double-click resets)',
    findAll: 'Find on all photos',
    findAllTitle: 'Look for this GCP\'s target on every nearby photo that is not marked yet, then review the suggestions one by one',
    findAllProgress: (g, n, total) => `Looking for ${g} on the nearby photos: ${n} of ${total}…`,
    findAllNothing: (g) => `Every nearby photo already has ${g} marked.`,
    findAllNone: (g, total) => `No checkerboard target found for ${g} on ${total} nearby photos. Mark it by hand.`,
    findAllDone: (g, n, total) => `Found a target for ${g} on ${n} of ${total} photos.`,
    reviewing: (g, s, left) => `Suggested position for ${g} (match ${s}%), ${left} to review. Enter accepts it and opens the next photo, Esc skips it, or click the right spot yourself.`,
    reviewDone: (g, n) => `Reviewed every suggestion for ${g}; it is now marked on ${n} ${n === 1 ? 'photo' : 'photos'}.`,
    findTargetTitle: 'Look for a checkerboard target in the visible area, or where the GCP should be (F)',
    startHint: 'Start by loading GCP coordinates (CSV/TXT) and drone photos.',
    webodmTitle: 'Use photos from WebODM',
    project: 'Project',
    task: 'Task',
    cancel: 'Cancel',
    loadPhotos: 'Load photos',
    name: 'Name',
    xLabel: 'X (easting / longitude)',
    yLabel: 'Y (northing / latitude)',
    zLabel: 'Z (elevation)',
    deleteGcp: 'Delete GCP',
    save: 'Save',
    delimiter: 'Delimiter',
    automatic: 'Automatic',
    comma: 'Comma ( , )',
    semicolon: 'Semicolon ( ; )',
    tab: 'Tab',
    whitespace: 'Spaces',
    firstRowHeader: 'First row is a header',
    pointName: 'Point name',
    import: 'Import',

    // dynamic text
    restored: (g, m) => `Previous session restored: ${g} ${plural(g, 'GCP', 'GCPs')}, ${m} ${plural(m, 'mark', 'marks')}. Add the photos again to continue.`,
    csvTitle: (file) => `Import GCP coordinates from ${file}`,
    delimiterName: { comma: 'comma', semicolon: 'semicolon', tab: 'tab', whitespace: 'spaces' },
    automaticWith: (d) => `Automatic (${d})`,
    roleName: 'Name',
    roleNameNone: '(automatic: GCP1, GCP2, …)',
    roleChoose: '(choose a column)',
    roleZNone: '(none, use 0)',
    line: 'Line',
    previewRows: (shown, total) => (shown < total ? `Showing ${shown} of ${total} data rows.` : `${total} data ${plural(total, 'row', 'rows')}.`),
    badLonLat: (n, x, y) => `${n} (X ${x}, Y ${y}) does not convert to a valid latitude/longitude. The X/Y columns may be swapped, or the projection is wrong.`,
    farGcp: (n, km, first) => `${n} is ${km} km from ${first}. Check the X/Y columns and the projection.`,
    needProjection: 'Enter the projection of the file’s coordinates (e.g. EPSG:32748).',
    csvReady: (count, g, lat, lon) => `${count} ${plural(count, 'GCP', 'GCPs')} ready to import. First: ${g.name} (X ${g.x}, Y ${g.y}, Z ${g.z}) is at latitude ${lat}, longitude ${lon} `,
    viewOnMap: '(view on a map)',
    imported: (n, p) => `Imported ${n} ${plural(n, 'GCP', 'GCPs')} (${p}).`,
    droppedMarks: (n) => ` Removed ${n} ${plural(n, 'mark', 'marks')} of GCPs that are no longer in the list.`,
    listOpened: (g, m) => `Opened gcp_list.txt: ${g} ${plural(g, 'GCP', 'GCPs')}, ${m} ${plural(m, 'mark', 'marks')}.`,
    projectionSet: (p) => `Projection set to ${p}.`,
    noPhotos: (others) => `No photos (JPG, TIFF or PNG) in this selection${others ? `; skipped ${others} other ${plural(others, 'file', 'files')}` : ''}.`,
    readingExif: (d, n) => `Reading EXIF ${d} of ${n}…`,
    added: (n, folders, gps) => `Added ${n} ${plural(n, 'photo', 'photos')}${folders ? ` from ${folders} ${plural(folders, 'folder', 'folders')}` : ''}, ${gps} with GPS`,
    total: (n) => `${n} in the list`,
    duplicates: (n, names) => `skipped ${n} with a name already in the list (${names})`,
    notPhotos: (n) => `skipped ${n} ${plural(n, 'file that is not a photo', 'files that are not photos')}`,
    cleared: (n) => `Removed ${n} ${plural(n, 'photo', 'photos')} from the list. Marks are kept.`,
    downloadFailed: (s) => `Cannot download the photo (HTTP ${s}).`,
    webodmAnswered: (s, url) => `WebODM answered ${s} for ${url}`,
    endpointInactive: 'The plugin’s photo list is not active on the server yet. Restart WebODM after installing or updating this plugin (WebODM installer: quit and start it again; Docker: ./webodm.sh restart).',
    taskNotFound: 'This task was not found in WebODM.',
    noTaskAccess: 'You do not have access to this task’s project.',
    noProjects: 'There are no projects in WebODM yet.',
    webodmInfo: 'Photos are read straight from the WebODM server, without uploading them again. GPS positions come from the start of each file.',
    loading: 'Loading…',
    unnamedTask: 'Unnamed task',
    taskOption: (name, n, status) => `${name}, ${n} ${plural(n, 'photo', 'photos')}${status ? ` (${status})` : ''}`,
    taskStatus: { 10: 'queued', 20: 'running', 30: 'failed', 40: 'completed', 50: 'canceled' },
    noTasks: 'No tasks with photos',
    fetchingList: (label) => `Getting the photo list of task “${label}”…`,
    noOriginals: (label) => `The original photos of task “${label}” are not on the WebODM server (for example, an imported task).`,
    readingWebodm: (d, n) => `Reading EXIF from WebODM ${d} of ${n}…`,
    webodmLoaded: (n, label, gps) => `Loaded ${n} ${plural(n, 'photo', 'photos')} from task “${label}”, ${gps} with GPS.`,
    savedTo: (p) => `Saved to ${p}.`,
    exported: (m, g) => `Exported gcp_list.txt: ${m} ${plural(m, 'mark', 'marks')} on ${g} ${plural(g, 'GCP', 'GCPs')}. ODM recommends marking each GCP on at least 3 photos.`,
    noGcps: 'No GCPs yet. Load a coordinate file, or add points on the map.',
    gcpSummary: (done, n) => `${done} of ${n} on 3+ photos`,
    marksOf: (n) => `${n} ${plural(n, 'mark', 'marks')}`,
    photoCount: (n) => `${n} ${plural(n, 'photo', 'photos')}`,
    nearestTo: (g) => `Photos nearest to ${g}`,
    nearest: 'Nearest photos',
    noneInRadius: 'No photos within the search radius. Increase the radius or pick another GCP.',
    noPhotosYet: 'No photos yet. Add photos or folders on the left.',
    mapAdding: 'Click the map where the new GCP goes (Esc to cancel)',
    mapSummary: (g, p) => `${g} ${plural(g, 'GCP', 'GCPs')}, ${p} geotagged ${plural(p, 'photo', 'photos')}`,
    mapHint: 'Click a GCP to select it, click it again (or double-click it in the list) to edit it. Click a photo point to open the photo.',
    rotated: (o) => ` (shown upright, EXIF orientation ${o})`,
    photoTitle: (img, rot, g) => `${img}${rot}: click to mark ${g ?? '(choose a GCP)'}`,
    pickPhoto: 'Pick a photo from the strip below or from the map',
    photoHint: 'Scroll to zoom, drag to pan, click to mark the GCP, double-click to fit. F finds the target, Enter accepts a suggestion.',
    suggested: (g, s) => `Suggested position for ${g} (match ${s}%). Click it or press Enter to accept, Esc to dismiss, or click the right spot yourself.`,
    noTargetNear: (g) => `No checkerboard target found where ${g} should be (dashed circle). Mark it by hand, or zoom to it and press Find target.`,
    noTargetVisible: 'No checkerboard target in the visible area.',
    outsidePhoto: (g) => `${g} should be outside this photo. Pick another photo, or mark it by hand if you can see it.`,
    zoomInToFind: 'Zoom in to the area with the target, then press Find target.',
    noEstimate: (g) => `No position estimate for ${g} on this photo (it has no camera heading or height, or the GCPs have no projection). Zoom to the target and press F to find it.`,
    accepted: (g) => `Marked ${g} at the suggested position.`,
    newGcp: 'New GCP',
    editGcp: (n) => `Edit ${n}`,
    gcpInfo: (p) => `Coordinates in ${p}.`,
    gcpInfoNew: ' X and Y come from the point you clicked; replace them with surveyed values if you have them.',
    gcpInfoMarks: (n) => ` Marked on ${n} ${plural(n, 'photo', 'photos')}.`,
    needProjectionFirst: 'Fill in the projection first: new GCP coordinates are stored in that coordinate system.',
    nameRequired: 'A GCP needs a name.',
    xyzNumbers: 'X, Y and Z must be numbers.',
    nameTaken: (n) => `${n} is already the name of another GCP.`,
    gcpAdded: (n) => `Added ${n}.`,
    gcpSaved: (n) => `Saved ${n}.`,
    confirmDelete: (n, m) => `Delete ${n}${m ? ` and its ${m} ${plural(m, 'mark', 'marks')} on photos` : ''}?`,
    gcpDeleted: (n) => `Deleted ${n}.`,
    legend: ['GCP not marked yet', 'GCP on 1–2 photos', 'GCP on 3+ photos', 'Photo within the radius', 'Other photo'],
    basemapStreets: 'OpenStreetMap',
    basemapImagery: 'Satellite imagery (Esri)',
    imageryCredit: 'Imagery',
    openingTiff: (n) => `Opening TIFF ${n}…`,
    tiffOpened: (n, w, h) => `${n}: ${w} × ${h} pixels (TIFF).`,
  },

  id: {
    language: 'Bahasa',
    coordinates: 'Koordinat',
    loadGcps: 'Muat koordinat GCP',
    loadGcpsTitle: 'File CSV atau TXT berisi nama, X, Y, dan Z tiap titik',
    openList: 'Buka gcp_list.txt',
    openListTitle: 'Lanjutkan gcp_list.txt yang dibuat sebelumnya, beserta tandanya',
    projection: 'Proyeksi',
    projectionPlaceholder: 'mis. EPSG:32748',
    photos: 'Foto',
    addPhotos: 'Tambah foto',
    addPhotosTitle: 'Pilih satu atau beberapa foto; bisa diulang untuk foto di folder lain',
    addFolder: 'Tambah folder',
    addFolderTitle: 'Tambahkan semua foto di satu folder, termasuk subfolder; bisa diulang untuk folder lain',
    clearPhotos: 'Kosongkan',
    clearPhotosTitle: 'Hapus semua foto dari daftar (tanda tetap tersimpan)',
    fromWebodm: 'Ambil foto dari WebODM',
    radius: 'Radius pencarian (m)',
    gcps: 'Titik kontrol (GCP)',
    exportList: 'Ekspor gcp_list.txt',
    tabMap: 'Peta',
    tabPhoto: 'Foto',
    addGcp: 'Tambah GCP',
    removeMark: 'Hapus tanda',
    findTarget: 'Cari target',
    resizeRail: 'Seret untuk mengubah lebar panel samping (bisa juga tombol panah; klik dua kali untuk ukuran awal)',
    resizeStrip: 'Seret untuk mengubah tinggi deretan foto (bisa juga tombol panah; klik dua kali untuk ukuran awal)',
    findAll: 'Cari di semua foto',
    findAllTitle: 'Cari target GCP ini di semua foto terdekat yang belum ditandai, lalu tinjau sarannya satu per satu',
    findAllProgress: (g, n, total) => `Mencari ${g} di foto terdekat: ${n} dari ${total}…`,
    findAllNothing: (g) => `${g} sudah ditandai di semua foto terdekat.`,
    findAllNone: (g, total) => `Tidak ada target papan catur untuk ${g} di ${total} foto terdekat. Tandai manual.`,
    findAllDone: (g, n, total) => `Target ${g} ditemukan di ${n} dari ${total} foto.`,
    reviewing: (g, s, left) => `Saran posisi ${g} (kecocokan ${s}%), ${left} lagi untuk ditinjau. Enter menerima dan membuka foto berikutnya, Esc melewatinya, atau klik sendiri titik yang benar.`,
    reviewDone: (g, n) => `Semua saran untuk ${g} sudah ditinjau; kini ditandai di ${n} foto.`,
    findTargetTitle: 'Cari target papan catur di area yang terlihat, atau di perkiraan posisi GCP (F)',
    startHint: 'Mulai dengan memuat koordinat GCP (CSV/TXT) dan foto drone.',
    webodmTitle: 'Ambil foto dari WebODM',
    project: 'Project',
    task: 'Task',
    cancel: 'Batal',
    loadPhotos: 'Muat foto',
    name: 'Nama',
    xLabel: 'X (easting / bujur)',
    yLabel: 'Y (northing / lintang)',
    zLabel: 'Z (tinggi)',
    deleteGcp: 'Hapus GCP',
    save: 'Simpan',
    delimiter: 'Pemisah',
    automatic: 'Otomatis',
    comma: 'Koma ( , )',
    semicolon: 'Titik koma ( ; )',
    tab: 'Tab',
    whitespace: 'Spasi',
    firstRowHeader: 'Baris pertama adalah header',
    pointName: 'Nama titik',
    import: 'Impor',

    restored: (g, m) => `Sesi sebelumnya dipulihkan: ${g} GCP, ${m} tanda. Tambahkan foto lagi untuk melanjutkan.`,
    csvTitle: (file) => `Impor koordinat GCP dari ${file}`,
    delimiterName: { comma: 'koma', semicolon: 'titik koma', tab: 'tab', whitespace: 'spasi' },
    automaticWith: (d) => `Otomatis (${d})`,
    roleName: 'Nama',
    roleNameNone: '(otomatis: GCP1, GCP2, …)',
    roleChoose: '(pilih kolom)',
    roleZNone: '(tidak ada, isi 0)',
    line: 'Baris',
    previewRows: (shown, total) => (shown < total ? `Menampilkan ${shown} dari ${total} baris data.` : `${total} baris data.`),
    badLonLat: (n, x, y) => `${n} (X ${x}, Y ${y}) tidak bisa dikonversi ke lintang/bujur yang valid. Kolom X/Y mungkin tertukar atau proyeksinya salah.`,
    farGcp: (n, km, first) => `${n} berjarak ${km} km dari ${first}. Periksa kolom X/Y dan proyeksi.`,
    needProjection: 'Isi proyeksi sistem koordinat file (mis. EPSG:32748).',
    csvReady: (count, g, lat, lon) => `${count} GCP siap diimpor. Pertama: ${g.name} (X ${g.x}, Y ${g.y}, Z ${g.z}) berada di lintang ${lat}, bujur ${lon} `,
    viewOnMap: '(lihat di peta)',
    imported: (n, p) => `${n} GCP diimpor (${p}).`,
    droppedMarks: (n) => ` ${n} tanda untuk GCP yang tidak ada lagi dihapus.`,
    listOpened: (g, m) => `gcp_list.txt dibuka: ${g} GCP, ${m} tanda.`,
    projectionSet: (p) => `Proyeksi diatur ke ${p}.`,
    noPhotos: (others) => `Tidak ada foto (JPG, TIFF, atau PNG) di pilihan ini${others ? `; ${others} file lain dilewati` : ''}.`,
    readingExif: (d, n) => `Membaca EXIF ${d} dari ${n}…`,
    added: (n, folders, gps) => `${n} foto ditambahkan${folders ? ` dari ${folders} folder` : ''}, ${gps} ber-GPS`,
    total: (n) => `${n} di daftar`,
    duplicates: (n, names) => `${n} dilewati karena namanya sudah ada di daftar (${names})`,
    notPhotos: (n) => `${n} file bukan foto dilewati`,
    cleared: (n) => `${n} foto dihapus dari daftar. Tanda tetap tersimpan.`,
    downloadFailed: (s) => `Foto tidak bisa diunduh (HTTP ${s}).`,
    webodmAnswered: (s, url) => `WebODM menjawab ${s} untuk ${url}`,
    endpointInactive: 'Daftar foto dari plugin belum aktif di server. Restart WebODM setelah memasang atau memperbarui plugin ini (WebODM installer: tutup lalu buka lagi aplikasinya; Docker: ./webodm.sh restart).',
    taskNotFound: 'Task ini tidak ditemukan di WebODM.',
    noTaskAccess: 'Anda tidak punya akses ke project task ini.',
    noProjects: 'Belum ada project di WebODM.',
    webodmInfo: 'Foto dibaca langsung dari server WebODM, tanpa unggah ulang. Posisi GPS dibaca dari bagian awal tiap file.',
    loading: 'Memuat…',
    unnamedTask: 'Task tanpa nama',
    taskOption: (name, n, status) => `${name}, ${n} foto${status ? ` (${status})` : ''}`,
    taskStatus: { 10: 'antre', 20: 'diproses', 30: 'gagal', 40: 'selesai', 50: 'dibatalkan' },
    noTasks: 'Tidak ada task berisi foto',
    fetchingList: (label) => `Mengambil daftar foto task “${label}”…`,
    noOriginals: (label) => `Foto asli task “${label}” tidak ada di server WebODM (misalnya task hasil impor).`,
    readingWebodm: (d, n) => `Membaca EXIF dari WebODM ${d} dari ${n}…`,
    webodmLoaded: (n, label, gps) => `${n} foto dari task “${label}” dimuat, ${gps} ber-GPS.`,
    savedTo: (p) => `Disimpan di ${p}.`,
    exported: (m, g) => `gcp_list.txt diekspor: ${m} tanda pada ${g} GCP. ODM menyarankan tiap GCP ditandai di minimal 3 foto.`,
    noGcps: 'Belum ada GCP. Muat file koordinat, atau tambahkan titik di peta.',
    gcpSummary: (done, n) => `${done} dari ${n} di 3+ foto`,
    marksOf: (n) => `${n} tanda`,
    photoCount: (n) => `${n} foto`,
    nearestTo: (g) => `Foto terdekat ke ${g}`,
    nearest: 'Foto terdekat',
    noneInRadius: 'Tidak ada foto dalam radius pencarian. Perbesar radius atau pilih GCP lain.',
    noPhotosYet: 'Belum ada foto. Tambahkan foto atau folder di panel kiri.',
    mapAdding: 'Klik lokasi GCP baru di peta (Esc untuk batal)',
    mapSummary: (g, p) => `${g} GCP, ${p} foto ber-GPS`,
    mapHint: 'Klik GCP untuk memilih, klik lagi (atau klik dua kali di daftar) untuk mengedit. Klik titik foto untuk membuka fotonya.',
    rotated: (o) => ` (ditampilkan tegak, orientasi EXIF ${o})`,
    photoTitle: (img, rot, g) => `${img}${rot}: klik untuk menandai ${g ?? '(pilih GCP)'}`,
    pickPhoto: 'Pilih foto dari strip di bawah atau dari peta',
    photoHint: 'Scroll untuk zoom, seret untuk geser, klik untuk menandai GCP, klik dua kali untuk pas layar. F mencari target, Enter menerima saran.',
    suggested: (g, s) => `Saran posisi ${g} (kecocokan ${s}%). Klik saran atau tekan Enter untuk menerima, Esc untuk mengabaikan, atau klik sendiri titik yang benar.`,
    noTargetNear: (g) => `Tidak ada target papan catur di perkiraan posisi ${g} (lingkaran putus-putus). Tandai manual, atau zoom ke target lalu tekan Cari target.`,
    noTargetVisible: 'Tidak ada target papan catur di area yang terlihat.',
    outsidePhoto: (g) => `${g} seharusnya di luar foto ini. Pilih foto lain, atau tandai manual kalau targetnya terlihat.`,
    zoomInToFind: 'Zoom ke area target dulu, lalu tekan Cari target.',
    noEstimate: (g) => `Posisi ${g} di foto ini tidak bisa diperkirakan (tidak ada data arah atau tinggi kamera, atau GCP belum punya proyeksi). Zoom ke target lalu tekan F untuk mencarinya.`,
    accepted: (g) => `${g} ditandai di posisi saran.`,
    newGcp: 'GCP baru',
    editGcp: (n) => `Edit ${n}`,
    gcpInfo: (p) => `Koordinat dalam ${p}.`,
    gcpInfoNew: ' X dan Y diambil dari titik yang diklik; ganti dengan hasil survei bila ada.',
    gcpInfoMarks: (n) => ` Ditandai di ${n} foto.`,
    needProjectionFirst: 'Isi proyeksi dulu: koordinat GCP baru disimpan dalam sistem koordinat itu.',
    nameRequired: 'Nama GCP wajib diisi.',
    xyzNumbers: 'X, Y, dan Z harus berupa angka.',
    nameTaken: (n) => `Nama ${n} sudah dipakai GCP lain.`,
    gcpAdded: (n) => `${n} ditambahkan.`,
    gcpSaved: (n) => `${n} disimpan.`,
    confirmDelete: (n, m) => `Hapus ${n}${m ? ` beserta ${m} tanda di foto` : ''}?`,
    gcpDeleted: (n) => `${n} dihapus.`,
    legend: ['GCP belum ditandai', 'GCP di 1–2 foto', 'GCP di 3+ foto', 'Foto dalam radius', 'Foto lain'],
    basemapStreets: 'OpenStreetMap',
    basemapImagery: 'Citra satelit (Esri)',
    imageryCredit: 'Citra',
    openingTiff: (n) => `Membuka TIFF ${n}…`,
    tiffOpened: (n, w, h) => `${n}: ${w} × ${h} piksel (TIFF).`,
  },
};

/** Text for `key` in the current language; functions are called with `args`. */
export function t(key, ...args) {
  const v = TEXT[lang][key] ?? TEXT.en[key];
  if (v === undefined) {
    console.warn('missing text', key);
    return key;
  }
  return typeof v === 'function' ? v(...args) : v;
}

/**
 * Fill elements marked in the HTML:
 * data-i18n (text), data-i18n-title, data-i18n-placeholder, data-i18n-aria.
 */
export function applyStatic(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    // keep child elements (e.g. hidden file inputs inside a label)
    const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (text) text.textContent = t(el.dataset.i18n);
    else el.prepend(t(el.dataset.i18n));
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
