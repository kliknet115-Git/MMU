import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MigrationService = require('../src/MigrationService.gs');
const DatabaseService = require('../src/DatabaseService.gs');
const AuthService = require('../src/AuthService.gs');
const AuthorizationService = require('../src/AuthorizationService.gs');
const UserService = require('../src/UserService.gs');

function createMockSpreadsheet() {
  const sheets = new Map();
  return {
    getSheetByName(name) { return sheets.get(name) || null; },
    insertSheet(name) {
      let grid = [];
      const sheet = {
        getName() { return name; },
        getLastRow() { return grid.length; },
        getLastColumn() { return grid.reduce((m, r) => Math.max(m, r.length), 0); },
        setFrozenRows() {},
        getRange(row, col, numRows, numCols) {
          return {
            getValues() {
              const out = [];
              for (let r = 0; r < numRows; r++) {
                const src = grid[row - 1 + r] || [];
                const line = [];
                for (let c = 0; c < numCols; c++) {
                  line.push(col - 1 + c < src.length ? src[col - 1 + c] : '');
                }
                out.push(line);
              }
              return out;
            },
            setValues(values) {
              for (let r = 0; r < numRows; r++) {
                const ri = row - 1 + r;
                while (grid.length <= ri) grid.push([]);
                for (let c = 0; c < numCols; c++) {
                  const ci = col - 1 + c;
                  while (grid[ri].length <= ci) grid[ri].push('');
                  grid[ri][ci] = values[r][c];
                }
              }
            }
          };
        }
      };
      sheets.set(name, sheet);
      return sheet;
    }
  };
}

function createMockProperties() {
  const map = new Map();
  return {
    getProperty(k) { return map.has(k) ? map.get(k) : null; },
    setProperty(k, v) { map.set(k, String(v)); }
  };
}

function createMockCache(clock) {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (clock.nowMs > entry.expiresAtMs) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    put(key, value, ttlSeconds) {
      store.set(key, {
        value: String(value),
        expiresAtMs: clock.nowMs + ttlSeconds * 1000
      });
    },
    remove(key) {
      store.delete(key);
    }
  };
}

function setupStage2Env() {
  const clock = { nowMs: 1796700000000 };
  const ss = createMockSpreadsheet();
  const props = createMockProperties();
  const cache = createMockCache(clock);
  const lock = { waitLock() {}, releaseLock() {} };
  const sentEmails = [];
  const sendEmail = (msg) => sentEmails.push(msg);

  const opts = {
    spreadsheet: ss,
    properties: props,
    cache,
    lock,
    sendEmail,
    get nowMs() { return clock.nowMs; }
  };

  MigrationService.initializeDatabase({ ...opts, maxStage: 1 });

  // Bootstrap 1 Manager + 2 Officers + 3 Technicians (campuran domain Workspace & Gmail sintetis)
  const mgr = UserService.bootstrapInitialManager('Manager Utama', 'mgr@workspace.example.invalid', 'ALL', opts).data.user;
  // Login Manager untuk membuat pengguna uji
  const mgrSession = loginAs('mgr@workspace.example.invalid', opts, sentEmails);

  const ofc1 = UserService.createUser(mgrSession, {
    full_name: 'Officer Mekanik',
    email: 'ofc1@workspace.example.invalid',
    role: 'OFFICER',
    discipline: 'MECHANICAL',
    team_id: 'TEAM_MECH'
  }, opts).data.user;

  const ofc2 = UserService.createUser(mgrSession, {
    full_name: 'Officer Elektrik',
    email: 'ofc2@workspace.example.invalid',
    role: 'OFFICER',
    discipline: 'ELECTRICAL',
    team_id: 'TEAM_ELEC'
  }, opts).data.user;

  const tech1 = UserService.createUser(mgrSession, {
    full_name: 'Teknisi Satu',
    email: 'tech1@gmail.example.invalid',
    role: 'TECHNICIAN',
    discipline: 'MECHANICAL',
    team_id: 'TEAM_MECH',
    supervisor_user_id: ofc1.user_id
  }, opts).data.user;

  const tech2 = UserService.createUser(mgrSession, {
    full_name: 'Teknisi Dua',
    email: 'tech2@gmail.example.invalid',
    role: 'TECHNICIAN',
    discipline: 'ELECTRICAL',
    team_id: 'TEAM_ELEC',
    supervisor_user_id: ofc2.user_id
  }, opts).data.user;

  const inactiveTech = UserService.createUser(mgrSession, {
    full_name: 'Teknisi Nonaktif',
    email: 'inactive@gmail.example.invalid',
    role: 'TECHNICIAN',
    team_id: 'TEAM_MECH',
    supervisor_user_id: ofc1.user_id,
    active: false
  }, opts).data.user;

  return { clock, ss, props, cache, lock, sentEmails, opts, mgr, mgrSession, ofc1, ofc2, tech1, tech2, inactiveTech };
}

function extractOtpFromEmail(body) {
  const match = String(body).match(/:\s*(\d{6})/);
  assert.ok(match, 'OTP 6 digit harus ada di isi email');
  return match[1];
}

function loginAs(email, opts, sentEmails) {
  const req = AuthService.requestEmailOtp(email, opts);
  assert.equal(req.ok, true, `OTP request gagal untuk ${email}: ${JSON.stringify(req.error)}`);
  const lastMail = sentEmails[sentEmails.length - 1];
  const otp = extractOtpFromEmail(lastMail.body);
  const ver = AuthService.verifyEmailOtp(email, otp, req.data.challengeId, opts);
  assert.equal(ver.ok, true, `OTP verify gagal untuk ${email}: ${JSON.stringify(ver.error)}`);
  return ver.data.sessionToken;
}

test('Siklus login Email OTP berhasil untuk akun Workspace & Gmail, single-use, logout, dan expiry', () => {
  const env = setupStage2Env();
  const { opts, sentEmails, clock } = env;

  // Teknisi dengan email domain gmail sintetis berhasil login
  const req = AuthService.requestEmailOtp('tech1@gmail.example.invalid', opts);
  assert.equal(req.ok, true);
  const otp = extractOtpFromEmail(sentEmails[sentEmails.length - 1].body);

  // OTP salah mengurangi percobaan
  const wrong = AuthService.verifyEmailOtp('tech1@gmail.example.invalid', '000000', req.data.challengeId, opts);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.error.code, 'OTP_WRONG');

  // OTP benar berhasil
  const ver = AuthService.verifyEmailOtp('tech1@gmail.example.invalid', otp, req.data.challengeId, opts);
  assert.equal(ver.ok, true);
  const token = ver.data.sessionToken;
  assert.equal(ver.data.user.role, 'TECHNICIAN');

  // Replay OTP yang sama harus gagal (single-use)
  const replay = AuthService.verifyEmailOtp('tech1@gmail.example.invalid', otp, req.data.challengeId, opts);
  assert.equal(replay.ok, false);

  // Cek sesi aktif
  const active = AuthService.getCurrentSession(token, opts);
  assert.equal(active.ok, true);
  assert.equal(active.data.user.user_id, env.tech1.user_id);

  // Logout membatalkan sesi
  const out = AuthService.logoutSession(token, opts);
  assert.equal(out.ok, true);
  const afterLogout = AuthService.getCurrentSession(token, opts);
  assert.equal(afterLogout.ok, false);
  assert.equal(afterLogout.error.code, 'SESSION_EXPIRED');

  // Uji session expiry setelah TTL habis
  clock.nowMs += 120 * 1000; // lewati cooldown 60 detik
  const token2 = loginAs('tech1@gmail.example.invalid', opts, sentEmails);
  clock.nowMs += 22000 * 1000; // > 21600 detik
  const expired = AuthService.getCurrentSession(token2, opts);
  assert.equal(expired.ok, false);
  assert.equal(expired.error.code, 'SESSION_EXPIRED');
});

test('Pengguna nonaktif diblokir saat minta OTP maupun saat sesi sudah aktif', () => {
  const env = setupStage2Env();
  const { opts, sentEmails, mgrSession, tech1, inactiveTech } = env;

  // User nonaktif sejak awal diblokir
  const denied = AuthService.requestEmailOtp(inactiveTech.email, opts);
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'USER_NOT_ACTIVE');

  // User aktif login, lalu dinonaktifkan Manager di tengah sesi -> request berikutnya langsung ditolak
  const techToken = loginAs(tech1.email, opts, sentEmails);
  const deact = UserService.deactivateUser(mgrSession, tech1.user_id, 'Resign uji', opts);
  assert.equal(deact.ok, true);
  assert.equal(deact.data.user.active, false);

  const blockedAfterDeact = UserService.listUsers(techToken, opts);
  assert.equal(blockedAfterDeact.ok, false);
  assert.equal(blockedAfterDeact.error.code, 'USER_INACTIVE');
});

test('Rate limit OTP & batas salah percobaan OTP memblokir brute-force', () => {
  const env = setupStage2Env();
  const { opts, clock, tech2 } = env;

  const r1 = AuthService.requestEmailOtp(tech2.email, opts);
  assert.equal(r1.ok, true);

  // Cooldown 60 detik menolak permintaan langsung berikutnya
  const rFast = AuthService.requestEmailOtp(tech2.email, opts);
  assert.equal(rFast.ok, false);
  assert.equal(rFast.error.code, 'OTP_RATE_LIMITED');

  // 5 kali salah OTP mengunci tantangan
  for (let i = 1; i <= 4; i++) {
    const w = AuthService.verifyEmailOtp(tech2.email, '999999', r1.data.challengeId, opts);
    assert.equal(w.error.code, 'OTP_WRONG');
  }
  const locked = AuthService.verifyEmailOtp(tech2.email, '999999', r1.data.challengeId, opts);
  assert.equal(locked.ok, false);
  assert.equal(locked.error.code, 'OTP_MAX_ATTEMPTS');

  clock.nowMs += 65 * 1000;
  const r2 = AuthService.requestEmailOtp(tech2.email, opts);
  assert.equal(r2.ok, true);
});

test('Permission matrix: Technician tidak bisa baca user lain, ubah role, edit task orang lain, atau verifikasi task sendiri', () => {
  const env = setupStage2Env();
  const { opts, sentEmails, mgr, ofc1, ofc2, tech1, tech2 } = env;

  const tech1Token = loginAs(tech1.email, opts, sentEmails);
  const ofc1Token = loginAs(ofc1.email, opts, sentEmails);

  // 1. Spoofing identitas dari client ditolak
  assert.throws(
    () => AuthorizationService.mmuRequireUser({ userId: mgr.user_id, role: 'MANAGER', email: mgr.email }, opts),
    (err) => err.code === 'UNAUTHORIZED'
  );

  // 2. Technician listUsers hanya melihat dirinya sendiri
  const listAsTech = UserService.listUsers(tech1Token, opts);
  assert.equal(listAsTech.ok, true);
  assert.equal(listAsTech.data.users.length, 1);
  assert.equal(listAsTech.data.users[0].user_id, tech1.user_id);

  // 3. Technician mencoba membaca profil Technician lain -> FORBIDDEN
  const readOtherTech = UserService.getUserById(tech1Token, tech2.user_id, opts);
  assert.equal(readOtherTech.ok, false);
  assert.equal(readOtherTech.error.code, 'FORBIDDEN');

  // 4. Technician mencoba mengubah role dirinya sendiri menjadi MANAGER -> FORBIDDEN
  const elevateSelf = UserService.updateUser(tech1Token, tech1.user_id, { role: 'MANAGER' }, opts);
  assert.equal(elevateSelf.ok, false);
  assert.equal(elevateSelf.error.code, 'FORBIDDEN');

  // 5. Officer mencoba membuat user atau mengubah role -> FORBIDDEN
  const ofcCreateUser = UserService.createUser(ofc1Token, {
    full_name: 'Illegal User',
    email: 'illegal@mmu.example.invalid',
    role: 'TECHNICIAN'
  }, opts);
  assert.equal(ofcCreateUser.ok, false);
  assert.equal(ofcCreateUser.error.code, 'FORBIDDEN');

  // 6. Officer hanya melihat dirinya + timnya di listUsers (tidak termasuk tech2 dari TEAM_ELEC)
  const listAsOfc1 = UserService.listUsers(ofc1Token, opts);
  assert.equal(listAsOfc1.ok, true);
  const ofc1VisibleIds = listAsOfc1.data.users.map((u) => u.user_id);
  assert.ok(ofc1VisibleIds.includes(ofc1.user_id));
  assert.ok(ofc1VisibleIds.includes(tech1.user_id));
  assert.equal(ofc1VisibleIds.includes(tech2.user_id), false);

  // 7. Uji scope TASK & TARGET lewat mmuRequireRecordScope
  const taskOwnedByTech1 = {
    task_id: 'TSK_1',
    primary_pic_user_id: tech1.user_id,
    assigned_officer_user_id: ofc1.user_id
  };
  const taskOwnedByTech2 = {
    task_id: 'TSK_2',
    primary_pic_user_id: tech2.user_id,
    assigned_officer_user_id: ofc2.user_id
  };

  // Technician bisa baca & update progress task miliknya sendiri
  assert.equal(AuthorizationService.mmuRequireRecordScope(tech1, 'TASK', taskOwnedByTech1, 'UPDATE_PROGRESS', opts), true);

  // Technician TIDAK boleh verifikasi task miliknya sendiri
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(tech1, 'TASK', taskOwnedByTech1, 'VERIFY', opts),
    (err) => err.code === 'FORBIDDEN'
  );

  // Technician TIDAK boleh ubah owner/deadline task miliknya sendiri
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(tech1, 'TASK', taskOwnedByTech1, 'CHANGE_OWNER_DEADLINE', opts),
    (err) => err.code === 'FORBIDDEN'
  );

  // Technician TIDAK boleh membaca atau mengedit task milik Technician lain
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(tech1, 'TASK', taskOwnedByTech2, 'READ', opts),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(tech1, 'TASK', taskOwnedByTech2, 'UPDATE_PROGRESS', opts),
    (err) => err.code === 'FORBIDDEN'
  );

  // Officer 1 boleh verifikasi task timnya, tapi TIDAK boleh verifikasi task tim Officer 2
  assert.equal(AuthorizationService.mmuRequireRecordScope(ofc1, 'TASK', taskOwnedByTech1, 'VERIFY', opts), true);
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(ofc1, 'TASK', taskOwnedByTech2, 'VERIFY', opts),
    (err) => err.code === 'FORBIDDEN'
  );

  // Officer TIDAK boleh membuat TARGET departemen atau mengakses SETTINGS
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(ofc1, 'TARGET', null, 'CREATE', opts),
    (err) => err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => AuthorizationService.mmuRequireRecordScope(ofc1, 'SETTINGS', null, 'READ', opts),
    (err) => err.code === 'FORBIDDEN'
  );

  // Manager boleh mengubah role user & tercatat di AUDIT_LOG
  const roleChange = UserService.updateUser(env.mgrSession, tech1.user_id, {
    role: 'OFFICER',
    reason: 'Promosi uji'
  }, opts);
  assert.equal(roleChange.ok, true);
  assert.equal(roleChange.data.user.role, 'OFFICER');
  const audits = DatabaseService.mmuRepoReadAll('AUDIT_LOG', opts);
  assert.ok(audits.some((a) => a.action === 'USER_ROLE_CHANGED' && a.entity_id === tech1.user_id));

  // Manager tidak bisa menonaktifkan dirinya sendiri
  const selfDeact = UserService.deactivateUser(env.mgrSession, mgr.user_id, 'Test', opts);
  assert.equal(selfDeact.ok, false);
  assert.equal(selfDeact.error.code, 'SELF_DEACTIVATE_BLOCKED');
});

test('Login Email + Password: hash tersimpan di Script Properties (bukan Sheets), lockout salah 5x, ganti password, dan blokir user nonaktif', () => {
  const env = setupStage2Env();
  const { opts, props, mgrSession, tech2, inactiveTech } = env;

  // Teknisi tidak boleh mengatur password user lain
  const tech2Token = loginAs(tech2.email, opts, env.sentEmails);
  const techSetPwd = AuthService.setUserPassword(tech2Token, tech2.user_id, 'PasswordBaru123', opts);
  assert.equal(techSetPwd.ok, false);
  assert.equal(techSetPwd.error.code, 'FORBIDDEN');

  // Manager mengatur password awal untuk tech2
  const mgrSetPwd = AuthService.setUserPassword(mgrSession, tech2.user_id, 'Rahasia1234', opts);
  assert.equal(mgrSetPwd.ok, true);

  // Hash tersimpan di Script Properties, bukan di Google Sheets USERS
  const storedProp = props.getProperty('MMU_PWD_' + tech2.user_id);
  assert.ok(storedProp);
  assert.equal(storedProp.includes('Rahasia1234'), false);

  // Login password berhasil
  const loginOk = AuthService.loginWithPassword(tech2.email, 'Rahasia1234', opts);
  assert.equal(loginOk.ok, true);
  assert.equal(loginOk.data.user.user_id, tech2.user_id);

  // User ganti password sendiri
  const changed = AuthService.changeMyPassword(loginOk.data.sessionToken, 'Rahasia1234', 'BaruAman999', opts);
  assert.equal(changed.ok, true);
  assert.equal(AuthService.loginWithPassword(tech2.email, 'Rahasia1234', opts).ok, false);
  assert.equal(AuthService.loginWithPassword(tech2.email, 'BaruAman999', opts).ok, true);

  // Salah password 5x memicu rate-limit lockout
  for (let i = 0; i < 5; i++) {
    const fail = AuthService.loginWithPassword(tech2.email, 'SalahTerus', opts);
    assert.equal(fail.error.code, 'INVALID_CREDENTIALS');
  }
  const locked = AuthService.loginWithPassword(tech2.email, 'BaruAman999', opts);
  assert.equal(locked.ok, false);
  assert.equal(locked.error.code, 'LOGIN_RATE_LIMITED');

  // Akun nonaktif diblokir
  AuthService.setUserPassword(mgrSession, inactiveTech.user_id, 'Inactive123', opts);
  const inactiveLogin = AuthService.loginWithPassword(inactiveTech.email, 'Inactive123', opts);
  assert.equal(inactiveLogin.ok, false);
});
