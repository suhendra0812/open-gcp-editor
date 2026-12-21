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

// Message templates. `{0}`, `{1}`, … are the arguments in order. `{0:one|many}`
// picks a form by the count in argument 0, using the rule of the language below;
// a template with one form (`{0:titik}`) always uses it. Put the rest of a message
// that depends on a count in its own key and pass it in as an argument.
const PLURAL_FORM = {
  en: (n) => (n === 1 ? 0 : 1),
  id: () => 0,
};
const PLACEHOLDER = /\{(\d+)(?::([^{}]*))?\}/g;

/** Fill a template with its arguments in one pass (values are never re-read). */
export function fill(template, args, language = lang) {
  return template.replace(PLACEHOLDER, (_, index, forms) => {
    const value = args[index];
    if (forms === undefined) return value ?? '';
    const options = forms.split('|');
    return options[PLURAL_FORM[language](Number(value))] ?? options[0];
  });
}

const TEXT = {
  en: {
    // static labels (data-i18n attributes)
    language: 'Language',
    coordinates: 'Coordinates',
    loadGcps: 'Load GCP coordinates',
    loadGcpsTitle: 'CSV or TXT file with a name, X, Y and Z per point',
    openList: 'Open gcp_list.txt',
    openListTitle: 'Continue a gcp_list.txt made earlier, marks included (pick icp_list.txt with it for the check points)',
    exportProjection: 'Export projection',
    exportProjectionCustom: 'Projection for the export',
    projPhotos: 'Same as the photos: UTM zone ({0})',
    projPhotosNone: 'Same as the photos (add geotagged photos)',
    projGcp: 'Same as the GCP coordinates ({0})',
    projWgs84: 'WGS 84 longitude/latitude (EPSG:4326)',
    projCustom: 'Other…',
    projCustomEmpty: 'Type an EPSG code, e.g. EPSG:32748.',
    projNote: 'gcp_list.txt is written in {0}: X and Y are converted, Z is kept.',
    projFallback: 'No geotagged photos yet, so the GCP projection {0} is used.',
    exportedIn: 'Coordinates converted to {0}.',
    pointType: 'Type',
    typeGcp: 'Ground control point (GCP)',
    typeIcp: 'Independent check point (ICP)',
    typeNote: 'ODM uses GCPs to place the model. ICPs are left out of gcp_list.txt and exported to icp_list.txt, to check the result against.',
    kindGcpTitle: 'Ground control point: click to make it an independent check point (ICP)',
    kindIcpTitle: 'Independent check point, left out of gcp_list.txt: click to make it a GCP',
    madeIcp: '{0} is now an independent check point (ICP): it goes to icp_list.txt, not gcp_list.txt.',
    madeGcp: '{0} is now a ground control point (GCP).',
    icpsOpened: '{0} independent check {0:point|points} (ICP).',
    listProjections: '{0} is in {1} but {2} is in {3}. Open lists in the same projection together.',
    exportedIcp: 'Exported icp_list.txt: {0} {0:mark|marks} on {1} check {1:point|points}.',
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
    resizeGcps: 'Drag to resize the GCP list (arrow keys too; double-click resets)',
    findAll: 'Find on all photos',
    findAllTitle: 'Look for this GCP\'s target on every nearby photo that is not marked yet, then review the suggestions one by one',
    findAllProgress: 'Looking for {0} on the nearby photos: {1} of {2}…',
    findAllNothing: 'Every nearby photo already has {0} marked.',
    findAllNone: 'No checkerboard target found for {0} on {1} nearby photos. Mark it by hand.',
    findAllDone: 'Found a target for {0} on {1} of {2} photos.',
    reviewing: 'Suggested position for {0} (match {1}%), {2} to review. Enter accepts it and opens the next photo, Esc skips it, or click the right spot yourself.',
    reviewDone: 'Reviewed every suggestion for {0}; it is now marked on {1} {1:photo|photos}.',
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
    restored: 'Previous session restored: {0} {0:GCP|GCPs}, {1} {1:mark|marks}. Add the photos again to continue.',
    csvTitle: 'Import GCP coordinates from {0}',
    delimiterName: { comma: 'comma', semicolon: 'semicolon', tab: 'tab', whitespace: 'spaces' },
    automaticWith: 'Automatic ({0})',
    roleName: 'Name',
    roleNameNone: '(automatic: GCP1, GCP2, …)',
    roleChoose: '(choose a column)',
    roleZNone: '(none, use 0)',
    line: 'Line',
    previewPartial: 'Showing {0} of {1} data {1:row|rows}.',
    previewAll: '{0} data {0:row|rows}.',
    badLonLat: '{0} (X {1}, Y {2}) does not convert to a valid latitude/longitude. The X/Y columns may be swapped, or the projection is wrong.',
    farGcp: '{0} is {1} km from {2}. Check the X/Y columns and the projection.',
    csvLines: 'line {0}',
    needProjection: 'Enter the projection of the file’s coordinates (e.g. EPSG:32748).',
    csvReady: '{0} {0:GCP|GCPs} ready to import. First: {1} (X {2}, Y {3}, Z {4}) is at latitude {5}, longitude {6} ',
    viewOnMap: '(view on a map)',
    imported: 'Imported {0} {0:GCP|GCPs} ({1}).',
    droppedMarks: ' Removed {0} {0:mark|marks} of GCPs that are no longer in the list.',
    listOpened: 'Opened gcp_list.txt: {0} {0:GCP|GCPs}, {1} {1:mark|marks}.',
    projectionSet: 'Projection set to {0}.',
    noPhotos: 'No photos (JPG, TIFF or PNG) in this selection{0}.',
    skippedOthers: '; skipped {0} other {0:file|files}',
    readingExif: 'Reading EXIF {0} of {1}…',
    added: 'Added {0} {0:photo|photos}{1}, {2} with GPS',
    addedFrom: ' from {0} {0:folder|folders}',
    total: '{0} in the list',
    duplicates: 'skipped {0} with a name already in the list ({1})',
    notPhotos: 'skipped {0} {0:file that is not a photo|files that are not photos}',
    cleared: 'Removed {0} {0:photo|photos} from the list. Marks are kept.',
    downloadFailed: 'Cannot download the photo (HTTP {0}).',
    webodmAnswered: 'WebODM answered {0} for {1}',
    endpointInactive: 'The plugin’s photo list is not active on the server yet. Restart WebODM after installing or updating this plugin (WebODM installer: quit and start it again; Docker: ./webodm.sh restart).',
    taskNotFound: 'This task was not found in WebODM.',
    noTaskAccess: 'You do not have access to this task’s project.',
    noProjects: 'There are no projects in WebODM yet.',
    webodmInfo: 'Photos are read straight from the WebODM server, without uploading them again. GPS positions come from the start of each file.',
    loading: 'Loading…',
    unnamedTask: 'Unnamed task',
    taskOption: '{0}, {1} {1:photo|photos}{2}',
    taskStatusSuffix: ' ({0})',
    taskStatus: { 10: 'queued', 20: 'running', 30: 'failed', 40: 'completed', 50: 'canceled' },
    noTasks: 'No tasks with photos',
    fetchingList: 'Getting the photo list of task “{0}”…',
    noOriginals: 'The original photos of task “{0}” are not on the WebODM server (for example, an imported task).',
    readingWebodm: 'Reading EXIF from WebODM {0} of {1}…',
    webodmLoaded: 'Loaded {0} {0:photo|photos} from task “{1}”, {2} with GPS.',
    savedTo: 'Saved to {0}.',
    exported: 'Exported gcp_list.txt: {0} {0:mark|marks} on {1} {1:GCP|GCPs}. ODM recommends marking each GCP on at least 3 photos.',
    noGcps: 'No GCPs yet. Load a coordinate file, or add points on the map.',
    gcpSummary: '{0} of {1} on 3+ photos',
    marksOf: '{0} {0:mark|marks}',
    photoCount: '{0} {0:photo|photos}',
    nearestTo: 'Photos nearest to {0}',
    nearest: 'Nearest photos',
    noneInRadius: 'No photos within the search radius. Increase the radius or pick another GCP.',
    noPhotosYet: 'No photos yet. Add photos or folders on the left.',
    mapAdding: 'Click the map where the new GCP goes (Esc to cancel)',
    mapSummary: '{0} {0:GCP|GCPs}, {1} geotagged {1:photo|photos}',
    mapHint: 'Click a GCP to select it, click it again (or double-click it in the list) to edit it. Click a photo point to open the photo.',
    rotated: ' (shown upright, EXIF orientation {0})',
    photoTitle: '{0}{1}: click to mark {2}',
    chooseGcp: '(choose a GCP)',
    pickPhoto: 'Pick a photo from the strip below or from the map',
    photoHint: 'Scroll to zoom, drag to pan, click to mark the GCP, double-click to fit. F finds the target, Enter accepts a suggestion.',
    suggested: 'Suggested position for {0} (match {1}%). Click it or press Enter to accept, Esc to dismiss, or click the right spot yourself.',
    noTargetNear: 'No checkerboard target found where {0} should be (dashed circle). Mark it by hand, or zoom to it and press Find target.',
    noTargetVisible: 'No checkerboard target in the visible area.',
    outsidePhoto: '{0} should be outside this photo. Pick another photo, or mark it by hand if you can see it.',
    zoomInToFind: 'Zoom in to the area with the target, then press Find target.',
    noEstimate: 'No position estimate for {0} on this photo (it has no camera heading or height, or the GCPs have no projection). Zoom to the target and press F to find it.',
    accepted: 'Marked {0} at the suggested position.',
    newGcp: 'New GCP',
    editGcp: 'Edit {0}',
    gcpInfo: 'Coordinates in {0}.',
    gcpInfoNew: ' X and Y come from the point you clicked; replace them with surveyed values if you have them.',
    gcpInfoMarks: ' Marked on {0} {0:photo|photos}.',
    needProjectionFirst: 'Fill in the projection first: new GCP coordinates are stored in that coordinate system.',
    nameRequired: 'A GCP needs a name.',
    xyzNumbers: 'X, Y and Z must be numbers.',
    nameTaken: '{0} is already the name of another GCP.',
    gcpAdded: 'Added {0}.',
    gcpSaved: 'Saved {0}.',
    confirmDelete: 'Delete {0}{1}?',
    confirmMarks: ' and its {0} {0:mark|marks} on photos',
    gcpDeleted: 'Deleted {0}.',
    legend: ['GCP not marked yet', 'GCP on 1–2 photos', 'GCP on 3+ photos', 'Photo within the radius', 'Other photo', 'Check point (ICP)'],
    basemapStreets: 'OpenStreetMap',
    basemapImagery: 'Satellite imagery (Esri)',
    imageryCredit: 'Imagery',
    openingTiff: 'Opening TIFF {0}…',
    tiffOpened: '{0}: {1} × {2} pixels (TIFF).',
  },

  id: {
    language: 'Bahasa',
    coordinates: 'Koordinat',
    loadGcps: 'Muat koordinat GCP',
    loadGcpsTitle: 'File CSV atau TXT berisi nama, X, Y, dan Z tiap titik',
    openList: 'Buka gcp_list.txt',
    openListTitle: 'Lanjutkan gcp_list.txt yang dibuat sebelumnya, beserta tandanya (pilih icp_list.txt bersamanya untuk titik cek)',
    exportProjection: 'Proyeksi ekspor',
    exportProjectionCustom: 'Proyeksi untuk ekspor',
    projPhotos: 'Sama dengan foto: zona UTM ({0})',
    projPhotosNone: 'Sama dengan foto (tambahkan foto ber-GPS)',
    projGcp: 'Sama dengan koordinat GCP ({0})',
    projWgs84: 'WGS 84 bujur/lintang (EPSG:4326)',
    projCustom: 'Lainnya…',
    projCustomEmpty: 'Ketik kode EPSG, mis. EPSG:32748.',
    projNote: 'gcp_list.txt ditulis dalam {0}: X dan Y dikonversi, Z tetap.',
    projFallback: 'Belum ada foto ber-GPS, jadi proyeksi GCP {0} yang dipakai.',
    exportedIn: 'Koordinat dikonversi ke {0}.',
    pointType: 'Jenis',
    typeGcp: 'Titik kontrol tanah (GCP)',
    typeIcp: 'Titik cek independen (ICP)',
    typeNote: 'ODM memakai GCP untuk menempatkan model. ICP tidak dimasukkan ke gcp_list.txt, melainkan diekspor ke icp_list.txt untuk menguji akurasi hasilnya.',
    kindGcpTitle: 'Titik kontrol tanah: klik untuk menjadikannya titik cek independen (ICP)',
    kindIcpTitle: 'Titik cek independen, tidak masuk gcp_list.txt: klik untuk menjadikannya GCP',
    madeIcp: '{0} kini titik cek independen (ICP): diekspor ke icp_list.txt, bukan gcp_list.txt.',
    madeGcp: '{0} kini titik kontrol tanah (GCP).',
    icpsOpened: '{0} titik cek independen (ICP).',
    listProjections: '{0} memakai {1}, tetapi {2} memakai {3}. Buka bersama hanya daftar dengan proyeksi yang sama.',
    exportedIcp: 'icp_list.txt diekspor: {0} tanda pada {1} titik cek.',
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
    resizeGcps: 'Seret untuk mengubah tinggi daftar GCP (bisa juga tombol panah; klik dua kali untuk ukuran awal)',
    findAll: 'Cari di semua foto',
    findAllTitle: 'Cari target GCP ini di semua foto terdekat yang belum ditandai, lalu tinjau sarannya satu per satu',
    findAllProgress: 'Mencari {0} di foto terdekat: {1} dari {2}…',
    findAllNothing: '{0} sudah ditandai di semua foto terdekat.',
    findAllNone: 'Tidak ada target papan catur untuk {0} di {1} foto terdekat. Tandai manual.',
    findAllDone: 'Target {0} ditemukan di {1} dari {2} foto.',
    reviewing: 'Saran posisi {0} (kecocokan {1}%), {2} lagi untuk ditinjau. Enter menerima dan membuka foto berikutnya, Esc melewatinya, atau klik sendiri titik yang benar.',
    reviewDone: 'Semua saran untuk {0} sudah ditinjau; kini ditandai di {1} foto.',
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

    restored: 'Sesi sebelumnya dipulihkan: {0} GCP, {1} tanda. Tambahkan foto lagi untuk melanjutkan.',
    csvTitle: 'Impor koordinat GCP dari {0}',
    delimiterName: { comma: 'koma', semicolon: 'titik koma', tab: 'tab', whitespace: 'spasi' },
    automaticWith: 'Otomatis ({0})',
    roleName: 'Nama',
    roleNameNone: '(otomatis: GCP1, GCP2, …)',
    roleChoose: '(pilih kolom)',
    roleZNone: '(tidak ada, isi 0)',
    line: 'Baris',
    previewPartial: 'Menampilkan {0} dari {1} baris data.',
    previewAll: '{0} baris data.',
    badLonLat: '{0} (X {1}, Y {2}) tidak bisa dikonversi ke lintang/bujur yang valid. Kolom X/Y mungkin tertukar atau proyeksinya salah.',
    farGcp: '{0} berjarak {1} km dari {2}. Periksa kolom X/Y dan proyeksi.',
    csvLines: 'baris {0}',
    needProjection: 'Isi proyeksi sistem koordinat file (mis. EPSG:32748).',
    csvReady: '{0} GCP siap diimpor. Pertama: {1} (X {2}, Y {3}, Z {4}) berada di lintang {5}, bujur {6} ',
    viewOnMap: '(lihat di peta)',
    imported: '{0} GCP diimpor ({1}).',
    droppedMarks: ' {0} tanda untuk GCP yang tidak ada lagi dihapus.',
    listOpened: 'gcp_list.txt dibuka: {0} GCP, {1} tanda.',
    projectionSet: 'Proyeksi diatur ke {0}.',
    noPhotos: 'Tidak ada foto (JPG, TIFF, atau PNG) di pilihan ini{0}.',
    skippedOthers: '; {0} file lain dilewati',
    readingExif: 'Membaca EXIF {0} dari {1}…',
    added: '{0} foto ditambahkan{1}, {2} ber-GPS',
    addedFrom: ' dari {0} folder',
    total: '{0} di daftar',
    duplicates: '{0} dilewati karena namanya sudah ada di daftar ({1})',
    notPhotos: '{0} file bukan foto dilewati',
    cleared: '{0} foto dihapus dari daftar. Tanda tetap tersimpan.',
    downloadFailed: 'Foto tidak bisa diunduh (HTTP {0}).',
    webodmAnswered: 'WebODM menjawab {0} untuk {1}',
    endpointInactive: 'Daftar foto dari plugin belum aktif di server. Restart WebODM setelah memasang atau memperbarui plugin ini (WebODM installer: tutup lalu buka lagi aplikasinya; Docker: ./webodm.sh restart).',
    taskNotFound: 'Task ini tidak ditemukan di WebODM.',
    noTaskAccess: 'Anda tidak punya akses ke project task ini.',
    noProjects: 'Belum ada project di WebODM.',
    webodmInfo: 'Foto dibaca langsung dari server WebODM, tanpa unggah ulang. Posisi GPS dibaca dari bagian awal tiap file.',
    loading: 'Memuat…',
    unnamedTask: 'Task tanpa nama',
    taskOption: '{0}, {1} foto{2}',
    taskStatusSuffix: ' ({0})',
    taskStatus: { 10: 'antre', 20: 'diproses', 30: 'gagal', 40: 'selesai', 50: 'dibatalkan' },
    noTasks: 'Tidak ada task berisi foto',
    fetchingList: 'Mengambil daftar foto task “{0}”…',
    noOriginals: 'Foto asli task “{0}” tidak ada di server WebODM (misalnya task hasil impor).',
    readingWebodm: 'Membaca EXIF dari WebODM {0} dari {1}…',
    webodmLoaded: '{0} foto dari task “{1}” dimuat, {2} ber-GPS.',
    savedTo: 'Disimpan di {0}.',
    exported: 'gcp_list.txt diekspor: {0} tanda pada {1} GCP. ODM menyarankan tiap GCP ditandai di minimal 3 foto.',
    noGcps: 'Belum ada GCP. Muat file koordinat, atau tambahkan titik di peta.',
    gcpSummary: '{0} dari {1} di 3+ foto',
    marksOf: '{0} tanda',
    photoCount: '{0} foto',
    nearestTo: 'Foto terdekat ke {0}',
    nearest: 'Foto terdekat',
    noneInRadius: 'Tidak ada foto dalam radius pencarian. Perbesar radius atau pilih GCP lain.',
    noPhotosYet: 'Belum ada foto. Tambahkan foto atau folder di panel kiri.',
    mapAdding: 'Klik lokasi GCP baru di peta (Esc untuk batal)',
    mapSummary: '{0} GCP, {1} foto ber-GPS',
    mapHint: 'Klik GCP untuk memilih, klik lagi (atau klik dua kali di daftar) untuk mengedit. Klik titik foto untuk membuka fotonya.',
    rotated: ' (ditampilkan tegak, orientasi EXIF {0})',
    photoTitle: '{0}{1}: klik untuk menandai {2}',
    chooseGcp: '(pilih GCP)',
    pickPhoto: 'Pilih foto dari strip di bawah atau dari peta',
    photoHint: 'Scroll untuk zoom, seret untuk geser, klik untuk menandai GCP, klik dua kali untuk pas layar. F mencari target, Enter menerima saran.',
    suggested: 'Saran posisi {0} (kecocokan {1}%). Klik saran atau tekan Enter untuk menerima, Esc untuk mengabaikan, atau klik sendiri titik yang benar.',
    noTargetNear: 'Tidak ada target papan catur di perkiraan posisi {0} (lingkaran putus-putus). Tandai manual, atau zoom ke target lalu tekan Cari target.',
    noTargetVisible: 'Tidak ada target papan catur di area yang terlihat.',
    outsidePhoto: '{0} seharusnya di luar foto ini. Pilih foto lain, atau tandai manual kalau targetnya terlihat.',
    zoomInToFind: 'Zoom ke area target dulu, lalu tekan Cari target.',
    noEstimate: 'Posisi {0} di foto ini tidak bisa diperkirakan (tidak ada data arah atau tinggi kamera, atau GCP belum punya proyeksi). Zoom ke target lalu tekan F untuk mencarinya.',
    accepted: '{0} ditandai di posisi saran.',
    newGcp: 'GCP baru',
    editGcp: 'Edit {0}',
    gcpInfo: 'Koordinat dalam {0}.',
    gcpInfoNew: ' X dan Y diambil dari titik yang diklik; ganti dengan hasil survei bila ada.',
    gcpInfoMarks: ' Ditandai di {0} foto.',
    needProjectionFirst: 'Isi proyeksi dulu: koordinat GCP baru disimpan dalam sistem koordinat itu.',
    nameRequired: 'Nama GCP wajib diisi.',
    xyzNumbers: 'X, Y, dan Z harus berupa angka.',
    nameTaken: 'Nama {0} sudah dipakai GCP lain.',
    gcpAdded: '{0} ditambahkan.',
    gcpSaved: '{0} disimpan.',
    confirmDelete: 'Hapus {0}{1}?',
    confirmMarks: ' beserta {0} tanda di foto',
    gcpDeleted: '{0} dihapus.',
    legend: ['GCP belum ditandai', 'GCP di 1–2 foto', 'GCP di 3+ foto', 'Foto dalam radius', 'Foto lain', 'Titik cek (ICP)'],
    basemapStreets: 'OpenStreetMap',
    basemapImagery: 'Citra satelit (Esri)',
    imageryCredit: 'Citra',
    openingTiff: 'Membuka TIFF {0}…',
    tiffOpened: '{0}: {1} × {2} piksel (TIFF).',
  },
};

/** Text for `key` in the current language, with its arguments filled in. */
export function t(key, ...args) {
  const v = TEXT[lang][key] ?? TEXT.en[key];
  if (v === undefined) {
    console.warn('missing text', key);
    return key;
  }
  return typeof v === 'string' ? fill(v, args) : v;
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
