# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/),
dan versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [Unreleased]

### Ditambahkan
- File `LICENSE` berisi teks lengkap GNU AGPL v3.0.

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
