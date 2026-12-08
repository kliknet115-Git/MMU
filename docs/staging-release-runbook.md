# MMU — Panduan Staging, Backup/Restore, Rollback, & Pilot 30 Hari

**Status Rilis:** Siap Staging / Uji Pilot Terbatas (Jangan aktifkan produksi tanpa persetujuan eksplisit user)

---

## 1. Pemisahan Environment (DEV vs STAGING/PROD)

1. Gunakan **Google Apps Script project** dan **Google Spreadsheet** serta **Folder Drive** terpisah antara **DEV** dan **PROD**.
2. File `.clasp.json` hanya mengarah ke environment yang sedang dikerjakan dan **tidak pernah di-commit ke Git**.
3. Pastikan seluruh Script Properties terisi pada environment target:
   - `MMU_ENV`: `STAGING` atau `PROD`
   - `MMU_SPREADSHEET_ID`: ID Spreadsheet environment tersebut
   - `MMU_DRIVE_EVIDENCE_FOLDER_ID`: ID folder Drive terkontrol (akses folder dibatasi hanya pemilik/deployer)
   - `MMU_TELEGRAM_BOT_TOKEN`: Token bot dari `@BotFather` (bot terpisah untuk DEV vs PROD sangat disarankan)
   - `MMU_TELEGRAM_TEST_MODE`: **`true`** selama verifikasi staging; ubah ke **`false`** HANYA setelah pilot disetujui
   - `MMU_TELEGRAM_TEST_CHAT_ID`: Chat ID admin/tester selama `TEST_MODE=true`
   - `MMU_WEBAPP_URL`: URL Web App `/exec` deployment terkait

---

## 2. Langkah Deployment Staging

1. Pastikan seluruh pengujian lokal lulus:
   ```powershell
   node --test tests/*.mjs
   ```
2. Periksa status Git & file yang akan di-push:
   ```powershell
   git status
   clasp show-file-status
   ```
3. Push ke project GAS target, lalu jalankan di Editor Apps Script (`DatabaseTests.gs`):
   - `initStage7Database_()` — memastikan ke-20 tab PRD lengkap tanpa duplikasi
   - `checkStage1DatabaseHealth_()` — memastikan `healthy: true`
   - `initStage6Triggers_()` — memastikan trigger `pollTelegramUpdates_` & `runScheduledMmuJobs_` terpasang tanpa duplikat
4. Buat versi & deployment Web App:
   - **Deploy → Manage deployments → Edit → Version: New version → Deploy**
   - Pastikan **Execute as: Me** dan **Who has access: Anyone** (atau sesuai kebijakan domain).
   - Catat nomor versi (mis. `v1.0-staging`).
5. **Uji smoke test staging** dengan `MMU_TELEGRAM_TEST_MODE = true` sebelum mengajak peserta pilot.

---

## 3. Prosedur Backup & Restore Data

### Backup Rutin (Mingguan / Sebelum Migrasi atau Rilis)
1. **Google Sheets Database:**
   - Buka Spreadsheet MMU → **File → Make a copy** (simpan di folder arsip Drive dengan nama `MMU_BACKUP_YYYY-MM-DD`, atau **File → Download → `.xlsx`** ke penyimpanan terenkripsi internal — jangan commit ke Git!).
2. **Script Properties:**
   - Catat daftar key & konfigurasi non-rahasia (`MMU_ENV`, `MMU_SPREADSHEET_ID`, `MMU_DRIVE_EVIDENCE_FOLDER_ID`, `MMU_TELEGRAM_TEST_MODE`) di pengelola rahasia/vault admin (jangan simpan plaintext token di Spreadsheet atau Git).
3. **Google Drive Evidence Folder:**
   - Pastikan folder bukti kerja berada di Drive organisasi dengan backup/retention standar perusahaan dan tidak dibagikan secara publik (`Restricted`).

### Restore (Pemulihan)
1. Jika terjadi kerusakan data pada salah satu tab:
   - Hentikan sementara trigger di GAS Editor (**Triggers** → hapus/jeda sementara `runScheduledMmuJobs_`).
   - Pulihkan data tab terdampak dari salinan `MMU_BACKUP_YYYY-MM-DD` (atau arahkan `MMU_SPREADSHEET_ID` di Script Properties ke Spreadsheet salinan cadangan yang sudah diverifikasi).
   - Jalankan `checkStage1DatabaseHealth()` untuk memverifikasi keutuhan header dan keunikan primary key.
   - Aktifkan kembali trigger melalui `initStage6Triggers()`.

---

## 4. Rencana Rollback Produksi

Jika ditemukan bug P0 setelah deployment versi baru:
1. Buka Editor Apps Script → **Deploy → Manage deployments**.
2. Klik **Edit** pada deployment aktif → ubah dropdown **Version** kembali ke versi stabil sebelumnya → klik **Deploy**.
3. Jika migrasi skema sempat menyentuh Sheet, pulihkan tab terkait dari backup pra-rilis sesuai Section 3.
4. Aktifkan kembali `MMU_TELEGRAM_TEST_MODE = true` sementara bila masalah menyentuh pengiriman notifikasi.

---

## 5. Panduan Singkat Pengguna Pilot

### Manager Maintenance
- Masuk ke Web App dengan Email + Password.
- Buat target departemen di menu **Target** dan tugaskan Officer penanggung jawab.
- Pantau tugas terlambat dan blocker kritis di **Ringkasan**.
- Kelola pengguna & reset password via layanan Manager; tinjau evaluasi di **Evaluasi / Kinerja**.

### Officer Maintenance
- Pantau tugas menunggu verifikasi & belum diakui di **Ringkasan Tim**.
- Buat tugas dari target di **Tugas Tim** dengan **1 PIC utama Teknisi** dan batas waktu jelas.
- Lakukan triase laporan abnormalitas di **Laporan** dan selesaikan hambatan tim di **Hambatan**.
- Periksa hasil kerja `SUBMITTED` → **Verifikasi** atau **Rework** dengan alasan jelas.

### Teknisi
- Buka **Kerja Saya** untuk melihat fokus utama *"Apa yang harus saya kerjakan berikutnya?"*.
- Klik **Akui Tugas** → **Mulai Kerjakan** → lengkapi checklist & **Unggah Bukti** (JPG/PNG/PDF ≤ 5 MB) → **Kirim Verifikasi**.
- Jika ada kendala material/alat/izin kerja, klik **Lapor Hambatan** (sertakan penanggung jawab & perkiraan selesai).
- Gunakan **Lapor Abnormalitas** untuk temuan lapangan (tetap patuhi izin kerja & LOTO).
- Hubungkan bot Telegram melalui menu **Profil → Buat Kode Pairing**.

---

## 6. Lembar Pengukuran Pilot 30 Hari (PRD Bagian 12)

| Minggu | Fokus Pilot | Metrik yang Diukur | Baseline Awal | Target Akhir Pilot | Hasil Aktual | Catatan |
|---|---|---|---:|---:|---:|---|
| **Minggu 1** | 1 Officer + 1 kelompok Teknisi | Tugas aktif memiliki 1 PIC & due date | ___% | 100% | ___% | |
| **Minggu 2** | Seluruh Officer + pairing Telegram | Akun aktif terhubung Telegram (`LINKED`) | ___% | ≥ 95% | ___% | |
| **Minggu 3** | Kedisiplinan update & penyelesaian blocker | Kepatuhan update harian/mingguan; blocker memiliki owner | ___% | ≥ 95% / 100% | ___% | |
| **Minggu 4** | Review mingguan/bulanan pertama | Tingkat selesai tepat waktu (`≥ 90%`), overdue (`< 10%`), penurunan follow-up manual Manager (`≥ 30%`) | ___ | Sesuai target | ___ | |
