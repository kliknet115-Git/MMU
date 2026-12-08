# Changelog

Semua perubahan penting pada proyek **MMU (Maintenance Monitoring Update)** dicatat per stage di file ini.

## [Unreleased]

### Stage 0 — Project Setup & Technical Proof (2026-12-08)
- Menata struktur direktori proyek (`PRD/`, `prompts/`, `docs/`, `src/`, `tests/`).
- Memindahkan `MMU_PRD_v1_0.md` dan `MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md` ke `PRD/` agar sesuai dengan `AGENTS.md`.
- Menginisialisasi repositori Git (`main`), `.gitignore`, `.claspignore`, dan `.clasp.json.example`.
- Menyiapkan manifest GAS `src/appsscript.json` (`Asia/Jakarta`, runtime `V8`, `USER_DEPLOYING`, akses awal `MYSELF`).
- Menambahkan PoC minimal Stage 0 (`src/Code.gs`, `src/PoC_Identity.html`) untuk verifikasi identitas server-side dan konektivitas `google.script.run`.
- Menyusun dokumen keputusan teknis di `docs/technical-decisions.md`.
- Menambahkan pengujian konfigurasi lokal di `tests/stage0-checks.mjs`.
