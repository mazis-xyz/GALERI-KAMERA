<<<<<<< HEAD
# GALERIKU — Galeri Foto, Flipbook & Studio Kolase

GALERIKU adalah aplikasi galeri foto & video modern dengan dukungan album bertingkat, album privat berkode akses, Flipbook 3D bermusik latar (Web Audio API), Studio Kolase 50 template, editor foto cepat, sinkronisasi Google Drive 2-arah, dan dukungan PWA.

## Fitur Utama

- **Album Bertingkat & Album Privat**: Kelola folder bersarang, kunci album privat dengan kode akses, dan berbagi via tautan / QR code.
- **Flipbook Interaktif 3D**: Tampilan buku nyata 2 halaman dengan 6 tema kertas dan musik ambient Web Audio API.
- **Studio Kolase & Photo Editor**: 50 template kolase kanvas resolusi tinggi serta editor filter, crop, rotasi, dan vignette.
- **Dual Backend Mode**:
  - **Server Mode (Disarankan)**: Express 5 + SQLite (`better-sqlite3`, WAL mode) + penyimpanan lokal (`data/uploads`) + sinkronisasi Google Drive 2-arah.
  - **Static / Browser Fallback**: IndexedDB lokal + Firebase Auth saat dijalankan tanpa backend Node.js (mis. hosting statis).

## Menjalankan Secara Lokal

**Prasyarat:** Node.js 20+

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Salin `.env.example` menjadi `.env` dan isi variabel yang diperlukan:
   - `SESSION_SECRET`: secret acak panjang (wajib di produksi).
   - `ADMIN_PIN`: PIN awal admin (opsional; jika kosong, token bootstrap sekali pakai dicetak di log server saat startup).
   - `ADMIN_GOOGLE_EMAIL`: email Google yang otomatis diikat sebagai Admin (opsional).
   - `ALLOWED_ORIGINS`: daftar origin yang diizinkan (pisahkan dengan koma).
   - `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`: opsional untuk sinkronisasi Google Drive persisten di server.
3. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```
4. Build produksi & typecheck:
   ```bash
   npm run lint
   npm run build
   ```

## Catatan Keamanan

- Folder `data/` (database SQLite dan file unggahan) diabaikan oleh `.gitignore` agar tidak pernah ikut terunggah ke Git.
- Pastikan `SESSION_SECRET` disetel permanen di produksi agar sesi dan tautan media bertanda tangan tidak hangus saat server restart.
=======
# GALERI-KAMERA
>>>>>>> 3c003a8571293adcab869fa9ed052b4a46d83098
