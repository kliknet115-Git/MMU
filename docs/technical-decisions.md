# MMU — Technical Decisions & Stage 0 Verification Note

**Status:** Draft untuk Review User (Stage 0 Gate)  
**Tanggal:** 2026-12-08  
**Referensi:** [PRD/MMU_PRD_v1_0.md](../PRD/MMU_PRD_v1_0.md), [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md), [AGENTS.md](../AGENTS.md)

---

## 1. Alur Pengembangan Lokal & Git

### Keputusan
- Repositori Git lokal diinisialisasi pada branch `main` di root folder proyek.
- Aturan commit: **1 Git commit per stage yang telah lolos review/acceptance checklist**.
- File sensitif & binding lokal dikecualikan melalui `.gitignore`:
  - `.clasp.json` (berisi `scriptId` project GAS lokal/DEV/PROD)
  - `.clasprc.json` (token OAuth `clasp`)
  - `.env`, `.env.*`, `credentials*.json`, `client_secret*.json`, `service-account*.json`
  - `tests/exports/`, `tests/tmp/`, `*.csv`, `*.xlsx`
- Template konfigurasi aman disediakan melalui `.clasp.json.example` (`rootDir: "src"`, `fileExtension: "gs"`).

### Hasil Verifikasi Lokal
- `git` terpasang: `git version 2.55.0.windows.3`.
- Konfigurasi Git global terbaca: `user.name=kliknet115-Git`, `user.email=kliknet115@gmail.com`.
- `node` terpasang: `v24.19.0`; `npm`: `11.17.0`.

---

## 2. Koneksi ke Standalone Google Apps Script via `clasp`

### Keputusan
- MMU menggunakan **Standalone Google Apps Script Project** (tidak terikat / *container-bound* ke satu file Spreadsheet), sehingga:
  - Kode GAS dapat dipisah bersih antara environment **DEV/Staging** dan **Production** (masing-masing punya `scriptId` dan Spreadsheet ID sendiri di Script Properties).
  - Refactoring atau migrasi Spreadsheet di masa depan tidak merusak kode Web App.
- Hanya folder `src/` yang di-push ke GAS (`"rootDir": "src"` di `.clasp.json` dan filter di `.claspignore`).
- Sebelum `clasp push`, developer wajib menjalankan `clasp show-file-status` karena `clasp push` menimpa seluruh set file remote.

### Hasil Verifikasi `clasp`
- `clasp` terpasang secara global versi **`3.4.1`**.
- File `.clasp.json` lokal sudah dikonfigurasi (dikecualikan oleh `.gitignore`) mengarah ke project Apps Script DEV (`rootDir: "src"`, `fileExtension: "gs"`).
- `clasp show-file-status` berhasil memverifikasi bahwa hanya 3 file yang terlacak untuk push:
  - `src\appsscript.json`
  - `src\PoC_Identity.html`
  - `src\Code.gs`
- `clasp show-authorized-user` mengembalikan `unknown user` dengan OAuth client ID `google-provided` (`1072944905499-vm2v2i5dvn0a0d2o4ca36i1vge8cvbn0.apps.googleusercontent.com`).
- Saat menguji koneksi API remote (`clasp list-versions`), Google mengembalikan:
  `{"error":"invalid_grant","error_description":"reauth related error (invalid_rapt)","error_subtype":"invalid_rapt"}`.
  Ini menunjukkan token OAuth `clasp` saat ini terkena kebijakan **RAPT (Reauthentication Policy)** Google Workspace sehingga wajib login ulang melalui browser dengan akun deployer domain Workspace (`dahana.id`).
- **Catatan risiko penting:**
  1. Pastikan **Apps Script API** aktif di `https://script.google.com/home/usersettings` pada akun deployer Workspace, lalu jalankan `clasp logout` dan `clasp login` secara interaktif di browser sebelum `clasp push`.
  2. `clasp` memperingatkan bahwa OAuth client bawaan (`google-provided`) dijadwalkan dinonaktifkan pada **1 Maret 2027**. Untuk penggunaan jangka panjang/produksi, proyek perlu bermigrasi ke **custom Google Cloud OAuth Client** sendiri (`clasp login --creds client_secret.json`) yang file secret-nya disimpan di luar repositori Git.
  3. Di environment Windows sandbox Antigravity, perintah `clasp` tidak dapat mengakses `%USERPROFILE%\.clasprc.json` di dalam sandbox sehingga eksekusi `clasp` memerlukan izin di luar sandbox (*unsandboxed*).
  4. **Catatan tipe project GAS:** Pastikan apakah Script ID DEV yang dibuat berjenis **standalone** atau **container-bound** pada Spreadsheet DEV. PRD menyarankan project **standalone** agar terpisah dari file Spreadsheet, namun jika saat ini sudah dibuat terikat pada Spreadsheet DEV, hal tersebut tetap bisa dipakai untuk fase DEV selama ID Spreadsheet tetap disimpan di Script Properties (`MMU_SPREADSHEET_ID`) dan tidak di-hardcode.

### Prosedur Re-Autentikasi & Push PoC Stage 0
```powershell
# 1. Login ulang dengan akun deployer Workspace (@dahana.id) di browser
clasp logout
clasp login

# 2. Pastikan Apps Script API aktif di https://script.google.com/home/usersettings

# 3. Verifikasi akses ke project & push PoC Stage 0
clasp list-versions
clasp show-file-status
clasp push
```

---

## 3. Mode Deployment GAS & Pengambilan Identitas Server-Side

### Analisis Mode Eksekusi (`executeAs`)
| Opsi `executeAs` | Cara Kerja | Implikasi untuk MMU | Keputusan |
|---|---|---|---|
| `USER_DEPLOYING` ("Execute as: Me") | Script berjalan dengan otoritas akun deployer/owner. | Spreadsheet utama, Folder Drive bukti kerja, Script Properties (termasuk Bot Token), dan time-driven trigger cukup diakses oleh akun deployer. Teknisi/Officer **tidak perlu** diberi akses langsung ke Google Sheet mentah (mencegah bypass RBAC). | **DIPILIH** |
| `USER_ACCESSING` ("Execute as: User accessing") | Script berjalan sebagai user yang membuka Web App. | Setiap user (10–30 orang) harus diberi akses langsung ke Spreadsheet & Folder Drive, sehingga siapa pun bisa membuka Sheet langsung dan melihat/mengubah baris user lain. | **DITOLAK** |

### Analisis Opsi Akses Web App (`access`) & `Session.getActiveUser().getEmail()`
Dengan `executeAs: USER_DEPLOYING`, perilaku `Session.getActiveUser().getEmail()` di Google Apps Script bergantung pada nilai `access` dan jenis akun Google:

1. `access: "MYSELF"`
   - Hanya deployer yang bisa mengakses Web App.
   - **Dipilih khusus untuk Stage 0–1 (PoC & fondasi DB)** agar Web App tidak terbuka sebelum layer autentikasi Stage 2 siap.
2. `access: "DOMAIN"` (Hanya akun dalam 1 domain Google Workspace yang sama)
   - Memerlukan akun deployer dan seluruh pengguna (Manager, Officer, Teknisi) berada pada **satu domain Google Workspace yang sama**.
   - `Session.getActiveUser().getEmail()` umumnya mengembalikan email domain Workspace tersebut secara terverifikasi oleh Google (tetap wajib diuji di deployment nyata pada PoC Stage 0).
   - **Gagal total** jika ada pengguna memakai `@gmail.com` pribadi atau akun deployer sendiri adalah `@gmail.com`.
3. `access: "ANYONE"` ("Anyone with a Google account")
   - Demi privasi Google, ketika `executeAs: USER_DEPLOYING`, `Session.getActiveUser().getEmail()` akan mengembalikan string kosong `""` untuk pengguna `@gmail.com` pribadi maupun pengguna di luar domain Workspace deployer.
4. `access: "ANYONE_ANONYMOUS"` ("Anyone")
   - `Session.getActiveUser().getEmail()` **selalu** mengembalikan `""`.
   - Hanya boleh digunakan jika seluruh endpoint/payload dilindungi oleh autentikasi aplikasi server-side (Email OTP + session token server-side), dan `doGet` tidak pernah mengembalikan data bisnis tanpa session valid.

---

## 4. Gerbang Keputusan Metode Autentikasi (Account Model)

Berdasarkan PRD Bagian 5.1 & 9.5, terdapat dua opsi arsitektur autentikasi untuk **Stage 2**:

### Opsi A — Google Workspace Domain SSO + Server-Side Allowlist (Direkomendasikan jika 100% Workspace)
- **Syarat mutlak:** Akun deployer DAN seluruh 10–30 user MMU menggunakan email dalam **1 domain Google Workspace yang sama**, dan PoC Stage 0 (`stage0AuthProbe`) membuktikan `Session.getActiveUser().getEmail()` terisi non-kosong untuk akun non-deployer di domain tersebut.
- **Konfigurasi `appsscript.json`:** `executeAs: "USER_DEPLOYING"`, `access: "DOMAIN"`.
- **Alur:** Backend membaca `Session.getActiveUser().getEmail()`, mencocokkan ke tabel `USERS` (`active = TRUE`), memuat `role` & scope dari server.

### Opsi B — Verified Email OTP + Server-Side Session (Wajib jika Akun Campuran / `@gmail.com`)
- **Kapan wajib dipakai:** Jika sebagian/seluruh user (atau akun deployer) menggunakan `@gmail.com` pribadi atau domain berbeda, atau jika uji PoC Stage 0 menghasilkan `activeUserEmail === ""`.
- **Konfigurasi `appsscript.json`:** `executeAs: "USER_DEPLOYING"`, `access: "ANYONE"` (atau `"ANYONE_ANONYMOUS"` bila ada user tanpa login Google di HP).
- **Alur keamanan:**
  1. User memasukkan email di layar login (`doGet` hanya mengirim shell login publik, tanpa data bisnis).
  2. Backend memverifikasi email ada di `USERS` dengan `active = TRUE` (tanpa membocorkan enumerasi akun secara berlebihan).
  3. Backend menghasilkan kode OTP acak 6-digit berumur singkat (mis. 10 menit), menyimpan hash OTP + batas percobaan + cooldown di `CacheService` / `PropertiesService` (bukan plaintext di Sheet), lalu mengirim OTP ke email user melalui `MailApp` / `GmailApp` (terikat kuota harian GAS: ~100/hari untuk consumer `@gmail.com`, ~1.500/hari untuk Google Workspace).
  4. Setelah OTP terverifikasi server-side, backend membuat `session_token` acak kriptografis, menyimpannya di `CacheService` (dengan TTL dan idle/absolute expiry), dan mengembalikan token ke sesi client hanya untuk dikirim sebagai bukti session yang divalidasi ulang terhadap record server di setiap panggilan `google.script.run`.
  5. Email/role dari client **tidak pernah dipercaya** tanpa validasi `session_token` server-side.

> **Keputusan Resmi Stage 0 (Disetujui User — 2026-12-08) & Pembaruan UX Login (2026-12-08):**  
> Karena pengguna MMU merupakan **kombinasi akun Workspace `dahana.id` dan `@gmail.com` pribadi**, sistem menggunakan `executeAs: "USER_DEPLOYING"` dan `access: "ANYONE"` dengan sesi server-side.  
> Atas masukan user agar alur masuk lebih cepat tanpa bolak-balik cek email, metode login utama menggunakan **Email + Password** dengan hash tergaram (*salted + peppered SHA-256 iteratif*) yang disimpan **hanya di Apps Script Script Properties** (`MMU_PWD_<user_id>`, bukan di Google Sheets) serta rate-limit 5 percobaan salah. Endpoint OTP tetap dipertahankan sebagai cadangan.

---

## 5. Otorisasi dan Penyimpanan Upload Google Drive

### Keputusan
- Karena Web App berjalan sebagai `executeAs: "USER_DEPLOYING"`, seluruh operasi upload bukti kerja (`TASK_ATTACHMENTS`, `ABNORMALITY_REPORTS`) dieksekusi oleh backend GAS menggunakan akun deployer ke **1 folder Drive terkontrol** (`DRIVE_EVIDENCE_FOLDER_ID` di Script Properties).
- **Keuntungan keamanan:** Teknisi tidak perlu diberi akses tulis/hapus langsung ke folder Drive induk (mencegah penghapusan bukti kerja orang lain).
- **Kontrol yang diterapkan di Stage 5:**
  - Validasi server-side untuk ekstensi/MIME type yang diizinkan (mis. `image/jpeg`, `image/png`, `image/webp`, `application/pdf`) dan batas ukuran file (memperhatikan batas payload `google.script.run` ~50 MB praktis jauh lebih kecil, mis. batas MVP 5–10 MB per file).
  - Jangan set izin file menjadi `ANYONE_WITH_LINK` / publik. Untuk preview di Web App, backend hanya menyalurkan metadata atau file untuk user yang memiliki hak akses terhadap task terkait (`requireRecordScope`), atau menggunakan mekanisme proxy/signed retrieval sesuai hasil uji akun di Stage 5.
  - Tabel Sheets hanya menyimpan `drive_file_id`, `file_name`, `mime_type`, `file_size`, `uploaded_by`, dan `uploaded_at`.

---

## 6. OAuth Scopes & Script Properties (Tanpa Secret Nyata)

### OAuth Scopes (`appsscript.json`)
- **Stage 0 (aktif saat ini — prinsip least privilege):**
  - `https://www.googleapis.com/auth/userinfo.email` — diperlukan untuk menguji ketersediaan `Session.getActiveUser().getEmail()` pada PoC identitas.
- **Stage berikutnya (akan ditambahkan bertahap hanya pada stage yang membutuhkannya):**
  - Stage 1+: `https://www.googleapis.com/auth/spreadsheets` (akses Google Sheets database)
  - Stage 2 (jika Opsi B Email OTP dipilih): `https://www.googleapis.com/auth/script.send_mail` (atau `MailApp` scope pengiriman OTP)
  - Stage 5+: `https://www.googleapis.com/auth/drive.file` atau `https://www.googleapis.com/auth/drive` (diuji di Stage 5 agar cukup untuk folder evidence yang dikonfigurasi)
  - Stage 6+: `https://www.googleapis.com/auth/script.external_request` (`UrlFetchApp` ke Telegram Bot API) dan `https://www.googleapis.com/auth/script.scriptapp` (installable time-driven triggers)

### Daftar Script Properties (Placeholder — Nilai Asli Tidak Pernah di Git)
| Key Script Property | Dipakai Mulai | Deskripsi |
|---|---|---|
| `MMU_ENV` | Stage 0/1 | Lingkungan eksekusi (`DEV`, `STAGING`, atau `PROD`) |
| `MMU_SPREADSHEET_ID` | Stage 1 | ID Google Spreadsheet database MMU (berbeda per env) |
| `MMU_AUTH_MODE` | Stage 2 | Mode auth aktif (`WORKSPACE_DOMAIN` atau `EMAIL_OTP`) |
| `MMU_SESSION_TTL_MINUTES` | Stage 2 | Masa berlaku sesi server-side |
| `MMU_DRIVE_EVIDENCE_FOLDER_ID` | Stage 5 | ID folder Drive terkontrol untuk bukti kerja |
| `MMU_TELEGRAM_BOT_TOKEN` | Stage 6 | Token Bot Telegram dari `@BotFather` (**RAHASIA**) |
| `MMU_TELEGRAM_TEST_MODE` | Stage 6 | `"true"` / `"false"` — mengarahkan pesan hanya ke test chat |
| `MMU_TELEGRAM_TEST_CHAT_ID` | Stage 6 | Chat ID pengujian saat `TEST_MODE=true` |
| `MMU_TELEGRAM_LAST_UPDATE_ID` | Stage 6 | Cursor `update_id` terakhir untuk polling `getUpdates` |

---

## 7. Keputusan Stage 0 yang Sudah Ditetapkan

1. **Metode Autentikasi (Stage 2):** **Opsi B — Verified Email OTP + Server-Side Session**, karena pengguna merupakan kombinasi akun `@dahana.id` dan `@gmail.com`.
2. **Environment & `clasp`:** Project GAS DEV sudah tertaut secara lokal di `.clasp.json` (gitignored) dan PoC Stage 0 sudah ter-push dan terverifikasi di `/dev`.
3. **Spreadsheet ID:** ID Spreadsheet DEV tidak di-hardcode di kode/Git, dan akan disimpan di Apps Script Script Properties (`MMU_SPREADSHEET_ID`) pada Stage 1.
