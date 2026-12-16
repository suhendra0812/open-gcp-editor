# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/),
dan versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [Unreleased]

## [0.6.0] - 2026-12-16

### Ditambahkan
- Foto TIFF bisa dibuka dan ditandai di semua browser, termasuk TIFF 16-bit,
  float, dan multispektral. Dekoder TIFF di WASM (crate `tiff`) mendukung LZW,
  Deflate, PackBits, dan JPEG, dan data selain 8-bit di-stretch (persentil
  2–98) agar terlihat. Thumbnail TIFF dibuat di browser bila perlu.

### Diubah
- Ukuran zip plugin naik dari sekitar 200 KB ke sekitar 310 KB karena dekoder TIFF.

## [0.5.0] - 2026-12-16

### Ditambahkan
- Dukungan orientasi EXIF (nilai 2–8): foto ditampilkan tegak, sedangkan tanda
  disimpan dan diekspor dalam piksel mentah file seperti yang dibaca ODM.
  Sebelumnya, tanda pada foto berotasi masuk `gcp_list.txt` di posisi yang
  salah. Judul penampil menyebut orientasi foto.

## [0.4.0] - 2026-12-15

### Ditambahkan
- **Tambah folder** (semua foto di folder dan subfolder) dan **Tambah foto**
  (file satu per satu). Keduanya bisa diulang dari beberapa folder dan selalu
  menambah ke daftar; nama ganda dan file non-foto dilewati dengan keterangan.
  Ada tombol **Kosongkan**, dan folder asal tampil saat kursor di atas thumbnail.

### Diperbaiki
- Ambil dari WebODM: 404 dari endpoint plugin sekarang dijelaskan. Kalau
  endpoint belum aktif (kode plugin lama masih dimuat), editor menyarankan
  restart WebODM. Task yang tidak ditemukan dan akses ditolak juga diberi
  pesan sendiri.
- Plugin menandai dirinya butuh restart (`requires_restart`), sehingga WebODM
  menampilkan pesan restart setelah instalasi.

## [0.3.0] - 2026-12-15

### Ditambahkan
- Ambil foto langsung dari project/task WebODM (tombol **Ambil dari WebODM**,
  muncul hanya di dalam WebODM). Endpoint plugin baru
  `GET /api/plugins/open-gcp-editor/task/<id>/images` mendaftar foto task.
  EXIF dibaca lewat HTTP Range, dan thumbnail memakai endpoint WebODM.

## [0.2.0] - 2026-12-15

### Ditambahkan
- File `LICENSE` berisi teks lengkap GNU AGPL v3.0.
- Tab Peta (Leaflet): GCP berwarna sesuai progres penandaan, posisi GPS foto,
  lingkaran radius, pilih GCP dan buka foto dari peta, basemap OpenStreetMap
  dan citra satelit Esri.
- Buat GCP dengan klik di peta, serta edit (nama/X/Y/Z) dan hapus GCP. Tanda
  di foto ikut berganti nama atau ikut terhapus.

### Diperbaiki
- Tombol yang disembunyikan (atribut `hidden`) tidak lagi tetap tampil.

## [0.1.0] - 2026-12-15

### Ditambahkan
- Inti Rust `gcp-core`: baca/tulis `gcp_list.txt`, proyeksi WGS84, UTM,
  DGN95 TM-3 dan `+proj=tmerc`, GPS dari EXIF, urutan foto berdasarkan jarak.
- Binding WebAssembly `gcp-wasm` dan UI web: tandai GCP di foto dengan
  zoom/geser, ekspor dan buka `gcp_list.txt`, sesi tersimpan di browser.
- Dialog import CSV: deteksi pemisah dan header, pilih kolom Nama/X/Y/Z,
  pratinjau tabel, contoh konversi koordinat, dan peringatan X/Y tertukar.
- Pesan error berbahasa Indonesia.
- Plugin WebODM yang dipasang lewat zip.
