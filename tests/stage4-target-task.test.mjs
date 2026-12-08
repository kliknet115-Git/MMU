import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MigrationService = require('../src/MigrationService.gs');
const DatabaseService = require('../src/DatabaseService.gs');
const AuthService = require('../src/AuthService.gs');
const UserService = require('../src/UserService.gs');
const TargetService = require('../src/TargetService.gs');
const TaskService = require('../src/TaskService.gs');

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
      if (clock.nowMs > entry.expiresAtMs) { store.delete(key); return null; }
      return entry.value;
    },
    put(key, value, ttlSeconds) {
      store.set(key, { value: String(value), expiresAtMs: clock.nowMs + ttlSeconds * 1000 });
    },
    remove(key) { store.delete(key); }
  };
}

function loginAs(email, opts, sentEmails) {
  const req = AuthService.requestEmailOtp(email, opts);
  assert.equal(req.ok, true);
  const otp = sentEmails[sentEmails.length - 1].body.match(/:\s*(\d{6})/)[1];
  const ver = AuthService.verifyEmailOtp(email, otp, req.data.challengeId, opts);
  assert.equal(ver.ok, true);
  return ver.data.sessionToken;
}

function setupStage4Env() {
  const clock = { nowMs: 1796700000000 };
  const ss = createMockSpreadsheet();
  const props = createMockProperties();
  const cache = createMockCache(clock);
  const lock = { waitLock() {}, releaseLock() {} };
  const sentEmails = [];
  const opts = {
    spreadsheet: ss,
    properties: props,
    cache,
    lock,
    sendEmail: (m) => sentEmails.push(m),
    get nowMs() { return clock.nowMs; }
  };

  MigrationService.initializeDatabase({ ...opts, maxStage: 4 });

  UserService.bootstrapInitialManager('Manager', 'mgr@mmu.example.invalid', 'ALL', opts);
  const mgrToken = loginAs('mgr@mmu.example.invalid', opts, sentEmails);

  const ofc1 = UserService.createUser(mgrToken, {
    full_name: 'Officer Mekanik',
    email: 'ofc1@mmu.example.invalid',
    role: 'OFFICER',
    team_id: 'TEAM_MECH'
  }, opts).data.user;
  const ofc1Token = loginAs(ofc1.email, opts, sentEmails);

  const ofc2 = UserService.createUser(mgrToken, {
    full_name: 'Officer Elektrik',
    email: 'ofc2@mmu.example.invalid',
    role: 'OFFICER',
    team_id: 'TEAM_ELEC'
  }, opts).data.user;
  const ofc2Token = loginAs(ofc2.email, opts, sentEmails);

  const tech1 = UserService.createUser(mgrToken, {
    full_name: 'Teknisi 1',
    email: 'tech1@mmu.example.invalid',
    role: 'TECHNICIAN',
    team_id: 'TEAM_MECH',
    supervisor_user_id: ofc1.user_id
  }, opts).data.user;
  const tech1Token = loginAs(tech1.email, opts, sentEmails);

  const tech2 = UserService.createUser(mgrToken, {
    full_name: 'Teknisi 2',
    email: 'tech2@mmu.example.invalid',
    role: 'TECHNICIAN',
    team_id: 'TEAM_ELEC',
    supervisor_user_id: ofc2.user_id
  }, opts).data.user;
  const tech2Token = loginAs(tech2.email, opts, sentEmails);

  return { ss, opts, mgrToken, ofc1, ofc1Token, ofc2, ofc2Token, tech1, tech1Token, tech2, tech2Token };
}

test('Migrasi Stage 4 membuat TASK_SUPPORTERS dan tidak membuat tabel Stage 5-7', () => {
  const { ss } = setupStage4Env();
  assert.ok(ss.getSheetByName('TASK_SUPPORTERS'));
  assert.equal(ss.getSheetByName('BLOCKERS'), null);
  assert.equal(ss.getSheetByName('NOTIFICATION_QUEUE'), null);
  assert.equal(ss.getSheetByName('PERFORMANCE_REVIEWS'), null);
});

test('Target CRUD, measurement calculation, role guard, dan audit log', () => {
  const { opts, mgrToken, ofc1, ofc1Token, tech1Token } = setupStage4Env();

  // Officer & Technician tidak boleh membuat target
  const ofcCreate = TargetService.createTarget(ofc1Token, {
    title: 'Illegal Target',
    owner_user_id: ofc1.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31'
  }, opts);
  assert.equal(ofcCreate.ok, false);
  assert.equal(ofcCreate.error.code, 'FORBIDDEN');

  const techCreate = TargetService.createTarget(tech1Token, {
    title: 'Illegal Target 2',
    owner_user_id: ofc1.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31'
  }, opts);
  assert.equal(techCreate.ok, false);
  assert.equal(techCreate.error.code, 'FORBIDDEN');

  // Manager membuat target NUMERIC
  const created = TargetService.createTarget(mgrToken, {
    title: 'Inspeksi Panel MCC',
    target_type: 'MONTHLY',
    owner_user_id: ofc1.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    measurement_type: 'NUMERIC',
    unit: 'panel',
    baseline_value: 0,
    target_value: 20,
    actual_value: 5
  }, opts);
  assert.equal(created.ok, true);
  assert.equal(created.data.target.progress_percent, 25);

  // Update actual_value memperbarui progress_percent sesuai rumus NUMERIC
  const updated = TargetService.updateTarget(mgrToken, created.data.target.target_id, {
    actual_value: 15
  }, opts);
  assert.equal(updated.ok, true);
  assert.equal(updated.data.target.progress_percent, 75);

  // Perubahan period_end wajib disertai reason
  const missingReason = TargetService.updateTarget(mgrToken, created.data.target.target_id, {
    period_end: '2027-01-05'
  }, opts);
  assert.equal(missingReason.ok, false);
  assert.equal(missingReason.error.code, 'REASON_REQUIRED');
});

test('Alur Manager -> Officer -> Technician, state machine PRD, derived overdue, supporters, dan audit', () => {
  const { opts, mgrToken, ofc1, ofc1Token, ofc2Token, tech1, tech1Token, tech2, tech2Token } = setupStage4Env();

  const tgt = TargetService.createTarget(mgrToken, {
    title: 'PM Pompa Desember',
    target_type: 'MONTHLY',
    owner_user_id: ofc1.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    measurement_type: 'PERCENTAGE',
    target_value: 100
  }, opts).data.target;

  // Technician tidak boleh membuat task
  const techCreateTask = TaskService.createTask(tech1Token, {
    title: 'Illegal',
    primary_pic_user_id: tech1.user_id,
    due_at: '2026-12-10T16:00:00+07:00'
  }, opts);
  assert.equal(techCreateTask.ok, false);
  assert.equal(techCreateTask.error.code, 'FORBIDDEN');

  // Officer 1 tidak boleh menugaskan Teknisi tim lain (tech2)
  const crossTeamAssign = TaskService.createTask(ofc1Token, {
    title: 'Cross team',
    primary_pic_user_id: tech2.user_id,
    due_at: '2026-12-10T16:00:00+07:00'
  }, opts);
  assert.equal(crossTeamAssign.ok, false);
  assert.equal(crossTeamAssign.error.code, 'FORBIDDEN');

  // Officer 1 membuat task tertaut target untuk tech1 dengan supporter
  const tskRes = TaskService.createTask(ofc1Token, {
    title: 'PM Bearing Pompa P-101',
    category: 'Preventive Maintenance',
    equipment_location: 'Pump House A',
    priority: 'HIGH',
    primary_pic_user_id: tech1.user_id,
    target_id: tgt.target_id,
    due_at: '2020-01-01T16:00:00+07:00', // masa lalu -> is_overdue turunan = true
    supporter_user_ids: [tech2.user_id, tech1.user_id] // duplikat PIC harus diabaikan
  }, opts);
  assert.equal(tskRes.ok, true);
  const taskId = tskRes.data.task.task_id;
  assert.equal(tskRes.data.task.status, 'OPEN');

  // Derived overdue aktif di listTasks dan status tetap OPEN (bukan OVERDUE)
  const tech1List = TaskService.listTasks(tech1Token, {}, opts);
  assert.equal(tech1List.ok, true);
  assert.equal(tech1List.data.tasks.length, 1);
  assert.equal(tech1List.data.tasks[0].is_overdue, true);
  assert.equal(tech1List.data.tasks[0].status, 'OPEN');

  // Supporter tercatat hanya tech2
  const detail = TaskService.getTaskDetail(ofc1Token, taskId, opts);
  assert.equal(detail.ok, true);
  assert.equal(detail.data.supporters.length, 1);
  assert.equal(detail.data.supporters[0].user_id, tech2.user_id);

  // Transisi terlarang: OPEN -> VERIFIED ditolak
  const jumpFail = TaskService.transitionTaskStatus(ofc1Token, taskId, 'VERIFIED', {}, opts);
  assert.equal(jumpFail.ok, false);
  assert.equal(jumpFail.error.code, 'INVALID_STATUS_TRANSITION');

  // OVERDUE tidak boleh disimpan sebagai status
  const overdueStatusFail = TaskService.transitionTaskStatus(ofc1Token, taskId, 'OVERDUE', {}, opts);
  assert.equal(overdueStatusFail.ok, false);
  assert.equal(overdueStatusFail.error.code, 'INVALID_STATUS');

  // Transisi valid oleh Technician: OPEN -> ACKNOWLEDGED -> IN_PROGRESS -> SUBMITTED
  assert.equal(TaskService.transitionTaskStatus(tech1Token, taskId, 'ACKNOWLEDGED', {}, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(tech1Token, taskId, 'IN_PROGRESS', {}, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(tech1Token, taskId, 'SUBMITTED', { progress_percent: 100 }, opts).ok, true);

  // Technician TIDAK boleh verifikasi task miliknya sendiri
  const selfVerify = TaskService.transitionTaskStatus(tech1Token, taskId, 'VERIFIED', {}, opts);
  assert.equal(selfVerify.ok, false);
  assert.equal(selfVerify.error.code, 'FORBIDDEN');

  // Officer tim lain (ofc2) TIDAK boleh verifikasi task tim ofc1
  const crossVerify = TaskService.transitionTaskStatus(ofc2Token, taskId, 'VERIFIED', {}, opts);
  assert.equal(crossVerify.ok, false);
  assert.equal(crossVerify.error.code, 'FORBIDDEN');

  // Rework tanpa alasan ditolak
  const reworkNoReason = TaskService.transitionTaskStatus(ofc1Token, taskId, 'REWORK', {}, opts);
  assert.equal(reworkNoReason.ok, false);
  assert.equal(reworkNoReason.error.code, 'REASON_REQUIRED');

  // Officer 1 mengembalikan ke REWORK dengan alasan, lalu Technician submit ulang, lalu Officer 1 VERIFIED
  assert.equal(TaskService.transitionTaskStatus(ofc1Token, taskId, 'REWORK', { reason: 'Lengkapi foto baut' }, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(tech1Token, taskId, 'SUBMITTED', {}, opts).ok, true);
  const verified = TaskService.transitionTaskStatus(ofc1Token, taskId, 'VERIFIED', { note: 'Sesuai standar' }, opts);
  assert.equal(verified.ok, true);
  assert.equal(verified.data.task.status, 'VERIFIED');

  // Ubah deadline tanpa alasan ditolak; dengan alasan berhasil dan masuk AUDIT_LOG
  const noReasonDeadline = TaskService.updateTask(ofc1Token, taskId, { due_at: '2026-12-20T16:00:00+07:00' }, opts);
  assert.equal(noReasonDeadline.ok, false);
  assert.equal(noReasonDeadline.error.code, 'REASON_REQUIRED');

  const okDeadline = TaskService.updateTask(ofc1Token, taskId, {
    due_at: '2026-12-20T16:00:00+07:00',
    reason: 'Penyesuaian jadwal shutdown'
  }, opts);
  assert.equal(okDeadline.ok, true);

  const audits = DatabaseService.mmuRepoReadAll('AUDIT_LOG', opts);
  assert.ok(audits.some((a) => a.action === 'TASK_VERIFIED' && a.entity_id === taskId));
  assert.ok(audits.some((a) => a.action === 'TASK_DEADLINE_CHANGED' && a.entity_id === taskId));
});
