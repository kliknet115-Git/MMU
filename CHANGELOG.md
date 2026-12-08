# Changelog

Semua perubahan penting pada proyek **MMU (Maintenance Monitoring Update)** dicatat per stage di file ini.

## [Unreleased]

### Stage 8 — QA, Staging, Pilot, & Release Readiness (2026-12-08)
- **Perbaikan Keamanan P0 (DEF-001):** Mengisolasi seluruh fungsi internal, pembaca secret (`mmuGetTelegramBotToken_`, `mmuGetOrCreateAuthPepper_`), repository DB, migrasi, seed, trigger, dan `DatabaseTests.gs` dengan akhiran `_` serta guard `mmuAssertIdeOwner_()` agar tidak dapat dipanggil oleh browser via `google.script.run`.
- Memperbarui `TriggerService.gs` untuk otomatis membersihkan trigger lama tanpa akhiran `_` saat `setupStage6Triggers_()` dijalankan.
- Menambahkan `docs/qa-defect-register.md`, `docs/staging-release-runbook.md` (prosedur staging, backup/restore, rollback, panduan pengguna pilot, dan lembar pengukuran pilot 30 hari), dan `prompts/08_QA_DEPLOYMENT.md`.
- Menambahkan suite regresi & audit keamanan `tests/stage8-qa.test.mjs`.

### Stage 7 — Weekly & Monthly Performance Review (2026-12-08)
- Memperbarui `src/Config.gs` (`CURRENT_STAGE: 7`, `SCHEMA_VERSION: '1.4.0'`) dan menambahkan `initStage7Database()` pada `src/DatabaseTests.gs` untuk tabel `PERFORMANCE_REVIEWS` dan `COACHING_NOTES`.
- Menambahkan `src/PerformanceService.gs` untuk ringkasan mingguan (`getWeeklyReviewSummary`), scorecard bulanan dengan bobot PRD 5.9 (30/20/20/20/10) dan transparansi angka sumber, pengecualian tugas `CANCELLED`, penandaan hambatan terdokumentasi, klarifikasi karyawan, finalisasi review, dan catatan coaching.
- Menghubungkan endpoint & tampilan **Kinerja / Evaluasi** pada `src/Code.gs`, `src/Index.html`, dan `src/Scripts.html`.
- Menambahkan pengujian rumus hitungan manual & otorisasi pada `tests/stage7-performance.test.mjs`.

### Stage 6 — Telegram Integration & Reminder Engine (2026-12-08)
- Memperbarui `src/appsscript.json` dengan scope `script.external_request` dan `script.scriptapp`, serta `src/Config.gs` (`CURRENT_STAGE: 6`, `SCHEMA_VERSION: '1.3.0'`).
- Menambahkan `src/TelegramService.gs` untuk pairing kode sekali pakai (`/start <code>`), polling `getUpdates` idempotent dengan cursor `MMU_TELEGRAM_LAST_UPDATE_ID`, `/help`, `/status`, disconnect/revoke, dan sanitasi token bot.
- Menambahkan `src/NotificationService.gs` untuk `NOTIFICATION_QUEUE` & `NOTIFICATION_LOG`, idempotency key, `TEST_MODE` ke test chat, penanganan HTTP 429 (`retry_after`) & error permanen 400/403, serta pemisahan status `API_OK` dari status dibaca.
- Menambahkan `src/TriggerService.gs` untuk setup trigger terjadwal yang idempotent.
- Menghubungkan UI pairing Telegram & status admin pada `src/Code.gs`, `src/Index.html`, dan `src/Scripts.html`, serta menambahkan `tests/stage6-telegram.test.mjs`.

### Stage 5 — My Work, Blockers, Abnormality, & Evidence (2026-12-08)
- Memperbarui `src/appsscript.json` dengan scope `https://www.googleapis.com/auth/drive` dan `src/Config.gs` (`CURRENT_STAGE: 5`, `SCHEMA_VERSION: '1.2.0'`, `MMU_DRIVE_EVIDENCE_FOLDER_ID`).
- Menambahkan `initStage5Database()` & `setupDevDriveFolderId()` pada `src/DatabaseTests.gs` untuk menginisialisasi 8 tabel Stage 5 (`TASK_TEMPLATES`, `RECURRING_RULES`, `CHECKLIST_TEMPLATES`, `CHECKLIST_ITEMS`, `TASK_CHECKLIST_RESPONSES`, `TASK_ATTACHMENTS`, `BLOCKERS`, `ABNORMALITY_REPORTS`).
- Menambahkan `src/ExecutionService.gs` (`getMyWorkGrouped`, `addTaskProgressUpdate`, `createChecklistTemplate`, `saveTaskChecklistResponses`, `uploadTaskEvidence`) dan penegakan checklist wajib di `src/TaskService.gs`.
- Menambahkan `src/BlockerService.gs`, `src/AbnormalityService.gs`, dan `src/RecurringService.gs` (generasi tugas harian/mingguan/bulanan yang idempotent).
- Menghubungkan endpoint Stage 5 pada `src/Code.gs` serta tampilan Hambatan & Laporan Abnormalitas pada `src/Index.html` dan `src/Scripts.html`.
- Menambahkan suite pengujian `tests/stage5-execution.test.mjs`.

### Stage 4 — Target & Task Management (2026-12-08)
- Menambahkan `src/TargetService.gs` untuk CRUD target oleh Manager, penugasan Officer owner, perhitungan `progress_percent` sesuai `measurement_type` (`NUMERIC`, `COMPLETION`, `PERCENTAGE`), serta audit log.
- Menambahkan `src/TaskService.gs` untuk CRUD task (wajib 1 PIC utama), state machine PRD 5.3 (`OPEN`, `ACKNOWLEDGED`, `IN_PROGRESS`, `BLOCKED`, `SUBMITTED`, `VERIFIED`, `REWORK`, `CANCELLED`), flag turunan `is_overdue`, dukungan `TASK_SUPPORTERS`, riwayat `TASK_UPDATES`, dan `AUDIT_LOG`.
- Menambahkan migrasi Stage 4 `initStage4Database()` pada `src/DatabaseTests.gs` untuk tabel `TASK_SUPPORTERS`.
- Menghubungkan endpoint Stage 4 pada `src/Code.gs` dan dashboard/form Target & Tugas pada `src/Index.html` dan `src/Scripts.html`.
- Menambahkan suite pengujian `tests/stage4-target-task.test.mjs`.

### Stage 3 — UI Shell & Role Dashboards (2026-12-08)
- Menambahkan app shell responsif (*mobile-first*) & tema **Industrial Integrity** (`#1B263B`, `#F8F9FF`, Inter) pada `src/Index.html` dan `src/Styles.html`.
- Menambahkan komponen parsial: `src/partials/Login.html`, `src/partials/DashboardManager.html`, `src/partials/DashboardOfficer.html`, dan `src/partials/DashboardTechnician.html`.
- Menambahkan `src/Scripts.html` dengan navigasi spesifik peran (Manager, Officer, Teknisi), data sintetis statis Stage 3, kartu tugas reusable, serta pratinjau state `Normal`, `Loading`, `Kosong`, dan `Error`.
- Memperbarui `src/Code.gs` untuk merender `Index.html` via `HtmlService.createTemplateFromFile` + `include()`.
- Menambahkan uji struktur & komponen UI `tests/stage3-ui.test.mjs`.

### Stage 2 — Authentication & Role-Based Access (2026-12-08)
- Memperbarui `src/appsscript.json` dengan scope `script.send_mail` dan akses Web App `ANYONE` (dilindungi sesi server-side).
- Memperbarui `src/Config.gs` dengan helper `mmuSha256Hex`, `mmuConstantTimeEqual`, `mmuNormalizeBoolean`, `mmuNormalizeEmail`, dan pengelolaan `MMU_AUTH_PEPPER` di Script Properties.
- Menambahkan `src/AuthService.gs` untuk autentikasi **Email + Password** (hash salted+peppered disimpan hanya di Script Properties, bukan di Sheets) & cadangan Email OTP, beserta session token di `CacheService`.
- Menambahkan `src/AuthorizationService.gs` (`mmuRequireUser`, `mmuRequireRole`, `mmuRequireRecordScope`) yang memuat role & status aktif langsung dari `USERS` di server dan menegakkan Permission Matrix PRD 3.4.
- Menambahkan `src/UserService.gs` (`listUsers`, `getUserById`, `createUser`, `updateUser`, `deactivateUser`, `bootstrapInitialManager`) lengkap dengan pencatatan `AUDIT_LOG`.
- Memperbarui `src/Code.gs` dan menambahkan `src/AuthVerify.html` sebagai halaman uji login OTP, cek sesi, cek scope direktori, dan logout.
- Menambahkan suite uji `tests/stage2-auth.test.mjs` untuk lifecycle OTP/sesi dan matriks izin lintas role.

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
