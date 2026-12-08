# MMU — Maintenance Monitoring Update

Aplikasi monitoring eksekusi pemeliharaan, kepemilikan tugas, target departemen, pelaporan hambatan (*blocker*), dan evaluasi kinerja berbasis Google Apps Script (GAS), Google Sheets, Google Drive, dan Telegram Bot API.

## Status Saat Ini

- **Stage aktif:** Stage 8 — QA & Release Readiness (Seluruh Stage 0–8 selesai; menunggu persetujuan rilis pilot/produksi)
- **Keputusan Auth Stage 2:** Verified Email OTP + Server-Side Session (kombinasi akun `@dahana.id` & `@gmail.com`)
- **Dokumen rujukan utama:**
  - [PRD/MMU_PRD_v1_0.md](PRD/MMU_PRD_v1_0.md)
  - [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)
  - [AGENTS.md](AGENTS.md)
  - [docs/technical-decisions.md](docs/technical-decisions.md)

## Struktur Folder

```text
.
├── AGENTS.md                           # Aturan persistensi & guardrail proyek
├── README.md                           # Dokumentasi utama proyek
├── CHANGELOG.md                        # Catatan perubahan per stage
├── .gitignore                          # Pengecualian file lokal, secret, & .clasp.json
├── .claspignore                        # Filter file agar hanya src/ yang di-push ke GAS
├── .clasp.json.example                 # Template konfigurasi clasp lokal
├── PRD/
│   ├── MMU_PRD_v1_0.md                 # Product Requirements Document v1.0
│   └── MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md # Rencana implementasi bertahap (Stage 0–8)
├── prompts/
│   └── 00_PROJECT_SETUP.md             # Prompt Stage 0
├── docs/
│   └── technical-decisions.md          # Catatan keputusan teknis & arsitektur Stage 0
├── src/
│   ├── appsscript.json                 # Manifest Google Apps Script (V8, Asia/Jakarta)
│   ├── Code.gs                         # PoC minimal Stage 0 (probe identitas & konektivitas)
│   └── PoC_Identity.html               # Halaman PoC minimal Stage 0
└── tests/
    └── stage0-checks.mjs               # Verifikasi otomatis struktur & konfigurasi Stage 0
```

## Alur Kerja Lokal (Git + `clasp`)

1. Pastikan `clasp` terpasang dan akun Google yang benar sudah login:
   ```powershell
   clasp show-authorized-user
   # Jika perlu mengganti akun Google:
   clasp logout
   clasp login
   ```
2. Aktifkan **Google Apps Script API** pada akun Google target di `https://script.google.com/home/usersettings`.
3. Buat project standalone **DEV** (hanya sekali, jangan commit `.clasp.json`):
   ```powershell
   clasp create-script --type standalone --title "MMU - DEV" --rootDir ./src
   ```
4. Periksa file yang akan di-push sebelum sinkronisasi:
   ```powershell
   clasp show-file-status
   clasp push
   ```
5. Jalankan verifikasi lokal Stage 0:
   ```powershell
   node --test tests/stage0-checks.mjs
   ```

## Aturan Keamanan Utama

- Jangan pernah melakukan commit `.clasp.json`, `.clasprc.json`, token bot Telegram, ID Spreadsheet produksi, ID Folder Drive produksi, atau data pribadi karyawan.
- Simpan seluruh kredensial dan ID resource hanya di **Apps Script Script Properties**.
- Jangan deploy ke produksi tanpa persetujuan eksplisit setelah uji staging/pilot.
