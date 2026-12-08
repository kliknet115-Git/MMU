# Changelog

Semua perubahan penting pada proyek **MMU (Maintenance Monitoring Update)** dicatat per stage di file ini.

## [Unreleased]

### Stage 1 — Database Foundation (2026-12-08)
- Menambahkan scope `https://www.googleapis.com/auth/spreadsheets` pada `src/appsscript.json`.
- Menambahkan konfigurasi & helper utilitas (`src/Config.gs`) berbasis Script Properties (`MMU_SPREADSHEET_ID`), tanpa hardcode ID atau secret.
- Menambahkan `src/SchemaRegistry.gs` yang mendeklarasikan seluruh 20 tabel PRD v1.0, dengan pembatasan inisialisasi Stage 1 hanya pada 6 tabel inti (`USERS`, `TARGETS`, `TASKS`, `TASK_UPDATES`, `AUDIT_LOG`, `APP_SETTINGS`).
- Menambahkan `src/MigrationService.gs` untuk inisialisasi idempotent, versioning skema, migrasi kolom tambahan yang aman, dan `databaseHealthCheck()`.
- Menambahkan `src/DatabaseService.gs` sebagai repository layer berbasis nama header (`getById`, `list`, `insert`, `update`, `softDeactivate`, `upsertSetting`) dengan batch read/write dan `LockService`.
- Menambahkan `src/SeedService.gs` untuk pengisian data uji sintetis idempotent dan `src/DatabaseTests.gs` untuk uji integrasi langsung di GAS.
- Menambahkan unit test `tests/stage1-database.test.mjs`.

### Stage 0 — Project Setup & Technical Proof (2026-12-08)
- Menata struktur direktori proyek (`PRD/`, `prompts/`, `docs/`, `src/`, `tests/`).
- Memindahkan `MMU_PRD_v1_0.md` dan `MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md` ke `PRD/` agar sesuai dengan `AGENTS.md`.
- Menginisialisasi repositori Git (`main`), `.gitignore`, `.claspignore`, dan `.clasp.json.example`.
- Menyiapkan manifest GAS `src/appsscript.json` (`Asia/Jakarta`, runtime `V8`, `USER_DEPLOYING`, akses awal `MYSELF`).
- Menambahkan PoC minimal Stage 0 (`src/Code.gs`, `src/PoC_Identity.html`) untuk verifikasi identitas server-side dan konektivitas `google.script.run`.
- Menyusun dokumen keputusan teknis di `docs/technical-decisions.md`.
- Menambahkan pengujian konfigurasi lokal di `tests/stage0-checks.mjs`.
