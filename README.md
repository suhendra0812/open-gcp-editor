# Open GCP Editor

Editor open source untuk menandai *Ground Control Points* (GCP) pada foto drone
dan mengekspor `gcp_list.txt` untuk [WebODM](https://webodm.org) / ODM.
Inti aplikasi ditulis dalam Rust dan berjalan di browser sebagai WebAssembly.
Aplikasi ini dipasang sebagai plugin WebODM lewat file zip.

> Proyek ini ditulis dari nol dan **tidak** memakai kode GCPEditorPro
> (yang berlisensi Fair Source, bukan open source). Jangan menyalin kode atau
> aset dari proyek itu ke sini.

## Struktur

```
crates/gcp-core/   Logika inti (Rust murni, bisa dites): format gcp_list.txt,
                   import CSV, proyeksi UTM / TM-3, GPS dari EXIF, urutan foto
crates/gcp-wasm/   Binding WebAssembly untuk browser (JSON masuk/keluar)
web/               UI (HTML/CSS/JS biasa, tanpa bundler)
plugin/open-gcp-editor/   Pembungkus plugin WebODM (manifest, plugin.py, template)
scripts/           Skrip build zip plugin
```

## Persiapan

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
```

Versi `wasm-bindgen-cli` harus sama persis dengan `wasm-bindgen` di
`crates/gcp-wasm/Cargo.toml`.

## Test

```powershell
cargo test -p gcp-core
```

## Build plugin WebODM

```powershell
pwsh scripts/build-plugin.ps1
```

Hasilnya `dist/open-gcp-editor.zip`. Di Linux/macOS: `scripts/build-plugin.sh`.

### Pasang di WebODM

1. Masuk WebODM sebagai admin.
2. **Administration → Plugins → Load Plugin (.zip)**, pilih `open-gcp-editor.zip`.
3. Menu **Open GCP Editor** muncul di sidebar.

Setelah memasang atau memperbarui plugin (hapus versi lama dulu, atau gunakan
mode upgrade), **restart WebODM**. Di WebODM installer: tutup lalu buka lagi
aplikasinya. Di Docker: `./webodm.sh restart`.

## Menjalankan lokal tanpa WebODM

```powershell
pwsh scripts/build-plugin.ps1 -Dev
py -m http.server 8000 -d web
```

Buka http://localhost:8000.

## Alur pakai

1. Isi **Proyeksi** sesuai sistem koordinat hasil survei GCP, mis. `EPSG:32748`
   (UTM 48S) atau `EPSG:23834` (DGN95 TM-3 48.2).
2. **Muat koordinat GCP**: pilih file CSV/TXT, lalu di dialog import:
   - pemisah (koma, titik koma, tab, spasi) dan header dideteksi otomatis,
     tapi bisa diubah;
   - pilih kolom untuk **Nama**, **X** (easting/bujur), **Y** (northing/lintang)
     dan **Z** (tinggi). Tebakan awal diambil dari nama header (Inggris atau
     Indonesia) atau dari isi kolom. Nama boleh otomatis (`GCP1`, `GCP2`, …)
     dan Z boleh kosong (diisi 0);
   - pratinjau tabel menandai kolom yang dipilih, dan contoh hasil konversi ke
     lintang/bujur ditampilkan beserta tautan peta. Ada peringatan kalau X/Y
     tampak tertukar atau proyeksinya salah.
   Atau buat GCP langsung di **peta** (lihat di bawah).
3. Tambahkan foto drone. Posisi GPS dibaca dari EXIF.
   - **Tambah foto**: pilih satu atau beberapa file.
   - **Tambah folder**: semua foto JPG/TIFF/PNG di folder itu, termasuk
     subfolder; file lain dilewati.
   - Keduanya bisa diulang untuk folder lain, dan foto baru selalu ditambahkan
     ke daftar. `gcp_list.txt` mengenali foto hanya dari nama file, jadi foto
     yang namanya sudah ada di daftar dilewati (namanya disebut di status).
     **Kosongkan** menghapus daftar foto tanpa menghapus tanda.
   - Di dalam WebODM: **Ambil dari WebODM** memakai foto yang sudah diunggah
     ke sebuah task, tanpa unggah ulang (lihat di bawah).
4. Pilih GCP di daftar atau di peta: foto diurutkan dari yang terdekat (dalam radius).
5. Klik foto, zoom ke titik GCP, lalu klik untuk menandai. Tandai tiap GCP pada
   minimal 3 foto.
6. **Ekspor gcp_list.txt**, lalu unggah bersama foto saat membuat task di WebODM.

Pekerjaan disimpan otomatis di browser (localStorage), tetapi foto harus
dipilih ulang setelah halaman dibuka lagi.

### Foto dari project WebODM

Tombol **Ambil dari WebODM** hanya muncul kalau editor dibuka dari plugin di
WebODM. Daftar project dan task memakai API WebODM dengan hak akses pengguna
yang login, dan hanya task berisi foto yang ditampilkan.

- Nama foto diambil dari endpoint plugin
  `GET /api/plugins/open-gcp-editor/task/<task id>/images`, karena WebODM tidak
  punya API untuk mendaftar foto task. Hak akses mengikuti project task.
- GPS dibaca dari 512 KB pertama tiap foto (HTTP Range, 6 foto sekaligus).
  Thumbnail dibuat oleh server WebODM, dan foto resolusi penuh baru diunduh
  saat dibuka.
- Task hasil impor (tanpa foto asli di server) tidak bisa dipakai, dan editor
  menampilkan pesannya.
- Memuat task mengganti daftar foto yang sedang terbuka.
- **Restart WebODM setelah memasang atau memperbarui plugin.** WebODM memuat
  kode Python plugin sekali per proses, sedangkan file web dibaca langsung dari
  disk. Tanpa restart, editor versi baru tampil tetapi endpoint daftar foto
  belum ada, dan editor menampilkan pesan "Endpoint plugin … belum aktif".

### Foto TIFF

Foto TIFF (misalnya band kamera multispektral, termal, atau RGB 16-bit) didekode
di browser oleh WASM, karena kebanyakan browser tidak bisa menampilkan TIFF.

- Didukung: 8/16/32-bit, integer atau float; tanpa kompresi, LZW, Deflate,
  PackBits, dan JPEG. Dengan 1–2 sampel per piksel tampil abu-abu; dengan 3
  sampel atau lebih, tiga sampel pertama menjadi RGB.
- Data selain 8-bit di-stretch antara persentil 2 dan 98 agar terlihat;
  nilai pikselnya sendiri tidak berubah.
- Foto TIFF ditampilkan dalam grid piksel mentah, tanpa diputar menurut tag
  Orientation, sehingga tanda langsung cocok dengan yang dibaca ODM.
- Thumbnail dibuat satu per satu di browser. Untuk task WebODM, thumbnail dari
  server dipakai lebih dulu, dan TIFF baru didekode di browser kalau server
  tidak bisa membuatnya (ini perlu mengunduh file TIFF utuh).

### Orientasi foto (EXIF)

Foto dengan tag EXIF Orientation selain 1 (diputar atau dicerminkan, umum pada
kamera ponsel atau foto yang diputar di aplikasi lain) ditampilkan tegak, dan
judul penampil menyebut orientasinya. Tanda tetap disimpan dan diekspor dalam
grid piksel mentah file, karena ODM/OpenSfM membaca foto tanpa menerapkan
orientasi EXIF (`IMREAD_IGNORE_ORIENTATION`). Klik pada foto tegak dikonversi
otomatis, jadi tidak ada langkah tambahan.

### Peta

Tab **Peta** menampilkan semua GCP dan posisi GPS foto:

- Warna GCP menunjukkan progres: oranye (belum ditandai), kuning (1–2 foto),
  hijau (minimal 3 foto). GCP terpilih diberi lingkaran radius pencarian foto.
- Titik foto biru berada dalam radius GCP terpilih. Klik titik foto untuk
  membukanya di tab **Foto**.
- Klik GCP untuk memilihnya, lalu klik sekali lagi (atau klik dua kali di
  daftar) untuk mengedit nama, X, Y, Z, atau menghapusnya. Tanda di foto ikut
  berganti nama atau ikut terhapus.
- **+ Tambah GCP**, lalu klik lokasi di peta: X/Y diisi dari titik yang diklik
  dalam proyeksi yang aktif. Ganti dengan koordinat survei bila ada. Esc untuk
  berhenti.
- Peta dasar: OpenStreetMap atau citra satelit Esri, dan keduanya perlu
  internet. Perhatikan ketentuan penggunaan tiap penyedia untuk pemakaian
  komersial atau intensif.

## Proyeksi yang didukung

- Geografis WGS84: `EPSG:4326`, `WGS84`, `+proj=longlat`
- UTM WGS84: `EPSG:326zz` / `EPSG:327zz`, `WGS84 UTM 48S`, `+proj=utm +zone=48 +south`
- DGN95 / Indonesia TM-3: `EPSG:23830` – `EPSG:23845`
- `+proj=tmerc ...` apa pun (datum WGS84)

Sistem lain memerlukan pustaka proyeksi lengkap (mis. crate `proj4rs`).

## Versi dan rilis

Versi mengikuti [Semantic Versioning](https://semver.org/lang/id/) dan dicatat
di [CHANGELOG.md](CHANGELOG.md). Nomor versi ada di `Cargo.toml` dan
`plugin/open-gcp-editor/manifest.json`, dan keduanya diubah bersamaan oleh skrip:

```powershell
pwsh scripts/bump-version.ps1 0.2.0
```

Lalu pindahkan catatan `[Unreleased]` di CHANGELOG ke versi baru, commit, dan
push tag-nya:

```powershell
git commit -am "chore: release v0.2.0"
git tag v0.2.0
git push --follow-tags
```

GitHub Actions menjalankan test di setiap push ke `main` (`ci.yml`). Setiap tag
`v*` memicu `release.yml`, yang mengecek tag sama dengan versi proyek, membuat
zip plugin, lalu menerbitkan GitHub Release berisi `open-gcp-editor-vX.Y.Z.zip`.

## Rencana berikutnya

- Deteksi target GCP otomatis (classifier dilatih sendiri)
- Build desktop dengan Tauri dari folder `web/` yang sama

## Lisensi

[GNU Affero General Public License v3.0 atau versi lebih baru](LICENSE)
(`AGPL-3.0-or-later`), sama dengan WebODM.

Pustaka pihak ketiga yang disertakan: [Leaflet](https://leafletjs.com) 1.9.4
di `web/vendor/leaflet/` (BSD 2-Clause, lihat `web/vendor/leaflet/LICENSE`).
