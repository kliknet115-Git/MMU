# MMU — QA Defect Register (Stage 8)

**Tanggal Audit:** 2026-12-08  
**Lingkup Audit:** Seluruh modul `src/*.gs`, `src/*.html`, `src/appsscript.json`, dan suite pengujian `tests/stage0..stage8` terhadap Acceptance Criteria PRD v1.0 Bagian 11.

---

## Ringkasan Status

| Severity | Ditemukan | Diselesaikan | Terbuka | Catatan |
|---|---:|---:|---:|---|
| **P0 (Blocker / Security / Data Integrity)** | 2 | 2 | 0 | Seluruh P0 telah diperbaiki dan diverifikasi via unit/security test |
| **P1 (Major Functional / UX)** | 2 | 2 | 0 | Diperbaiki pada Stage 5 & Stage 6 |
| **P2 (Minor / Operational)** | 2 | 0 | 2 | Tidak memblokir pilot; dipantau selama pilot 30 hari |

---

## Daftar Temuan & Status Perbaikan

| ID | Severity | Deskripsi Masalah & Langkah Reproduksi | Pemilik | Status | Verifikasi Perbaikan |
|---|---|---|---|---|---|
| **DEF-001** | **P0** | **`google.script.run` exposure pada fungsi internal & pembaca secret:** Dalam GAS Web App dengan `webapp.access = ANYONE`, fungsi global `.gs` tanpa akhiran `_` (seperti `mmuGetTelegramBotToken`, `mmuRepoReadAll`, `initializeDatabase`, `seedStage1SyntheticData`, `DatabaseTests.gs`) secara teoritis dapat dipanggil dari DevTools browser tanpa `sessionToken`. | Engineering / Security | **FIXED** | Seluruh fungsi internal, pembaca secret (`mmuGetTelegramBotToken_`, `mmuGetOrCreateAuthPepper_`), repository DB, migrasi, seed, trigger, dan `DatabaseTests.gs` diberi akhiran `_` + guard `mmuAssertIdeOwner_()`. Diverifikasi oleh `tests/stage8-qa.test.mjs`. |
| **DEF-002** | **P0** | **`HtmlService.XFrameOptionsMode.DENY` null exception (Stage 0):** `doGet()` pada awalnya memakai `XFrameOptionsMode.DENY` yang bernilai `undefined` di GAS, memicu `Argument cannot be null: mode`. | Engineering | **FIXED** | Diubah ke `HtmlService.XFrameOptionsMode.DEFAULT` (`SAMEORIGIN`) dan dikunci dengan assertion di `tests/stage0-checks.mjs`. |
| **DEF-003** | **P1** | **Duplikat `update_id` dalam satu batch `getUpdates` Telegram (Stage 6):** Pemeriksaan `updId <= lastId` gagal menyaring `update_id` kembar dalam satu array respons yang sama. | Engineering | **FIXED** | Diperbarui menjadi `updId <= maxId` di `TelegramService.gs` dan diverifikasi dengan test duplikat di `tests/stage6-telegram.test.mjs`. |
| **DEF-004** | **P1** | **Friksi login OTP berulang saat pengujian mobile/harian (Stage 5):** Meminta OTP lewat email berulang kali memperlambat alur kerja Teknisi saat refresh tab. | Product / Engineering | **FIXED** | Ditambahkan autentikasi **Email + Password** dengan hash iteratif tergaram di Script Properties (`MMU_PWD_<user_id>`, bukan di Sheets) + lockout 5x salah + penyimpanan token sesi di `localStorage`. |
| **DEF-005** | **P2** | **Screenshot otomatis browser subagent:** Chrome lokal tidak mengaktifkan *remote debugging* (`DevToolsActivePort` tidak ditemukan), sehingga screenshot otomatis UI Stage 3 tidak tertangkap oleh subagent. | QA / User | **OPEN (Non-blocking)** | Diverifikasi lewat uji komponen HTML (`stage3-ui.test.mjs`) dan uji manual user pada GAS `/dev`. |
| **DEF-006** | **P2** | **Batas kuota `CacheService` 6 jam & `clasp` OAuth client deprecation (1 Mar 2027):** Sesi maksimum 6 jam mengharuskan login ulang harian; OAuth client bawaan `clasp` harus diganti custom GCP client sebelum 1 Mar 2027. | Ops / Admin | **OPEN (Tracked)** | Didokumentasikan di `docs/technical-decisions.md` dan `docs/staging-release-runbook.md`. |
