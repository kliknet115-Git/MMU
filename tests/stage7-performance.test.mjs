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
const BlockerService = require('../src/BlockerService.gs');
const PerformanceService = require('../src/PerformanceService.gs');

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

function setupStage7Env() {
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

  MigrationService.initializeDatabase({ ...opts, maxStage: 7 });
  UserService.bootstrapInitialManager('Manager', 'mgr@mmu.example.invalid', 'ALL', opts);
  const mgrRow = DatabaseService.mmuRepoReadAll('USERS', opts)[0];
  AuthService.setupUserPasswordFromIde('mgr@mmu.example.invalid', 'ManagerPass123', { ...opts, skipOwnerCheck: true });
  const mgrToken = AuthService.loginWithPassword('mgr@mmu.example.invalid', 'ManagerPass123', opts).data.sessionToken;

  const ofc = UserService.createUser(mgrToken, {
    full_name: 'Officer 1',
    email: 'ofc1@mmu.example.invalid',
    role: 'OFFICER',
    team_id: 'TEAM_MECH'
  }, opts).data.user;
  AuthService.setUserPassword(mgrToken, ofc.user_id, 'OfcPass123', opts);
  const ofcToken = AuthService.loginWithPassword(ofc.email, 'OfcPass123', opts).data.sessionToken;

  const tech = UserService.createUser(mgrToken, {
    full_name: 'Teknisi 1',
    email: 'tech1@mmu.example.invalid',
    role: 'TECHNICIAN',
    team_id: 'TEAM_MECH',
    supervisor_user_id: ofc.user_id
  }, opts).data.user;
  AuthService.setUserPassword(mgrToken, tech.user_id, 'TechPass123', opts);
  const techToken = AuthService.loginWithPassword(tech.email, 'TechPass123', opts).data.sessionToken;

  return { ss, opts, mgrToken, ofc, ofcToken, tech, techToken };
}

test('Migrasi Stage 7 membuat PERFORMANCE_REVIEWS dan COACHING_NOTES', () => {
  const { ss } = setupStage7Env();
  assert.ok(ss.getSheetByName('PERFORMANCE_REVIEWS'));
  assert.ok(ss.getSheetByName('COACHING_NOTES'));
});

test('Perhitungan scorecard bulanan sesuai rumus hitungan manual (30/20/20/20/10), kecualikan CANCELLED, dan tandai blocker', () => {
  const { opts, mgrToken, ofc, ofcToken, tech } = setupStage7Env();

  // Target: progress 80% -> target_score = 80
  const tgt = TargetService.createTarget(mgrToken, {
    title: 'Target PM Desember',
    owner_user_id: ofc.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    measurement_type: 'PERCENTAGE',
    target_value: 100,
    actual_value: 80
  }, opts).data.target;

  // Buat 5 tugas di Desember:
  // T1: VERIFIED tepat waktu (submitted_at <= due_at), tanpa rework -> onTime, quality ok, updated
  // T2: VERIFIED terlambat (submitted_at > due_at), pernah REWORK -> NOT onTime, rework, updated
  // T3: BLOCKED dengan blocker terdokumentasi -> NOT verified, NOT onTime, documentedBlocker, updated
  // T4: OPEN tanpa update progres -> NOT verified, NOT onTime, NOT updated (tapi saat createTask ada 1 CREATED update, bukan PROGRESS/STATUS_CHANGE)
  // T5: CANCELLED -> harus dikecualikan dari denominator! (eligible = 4)
  const t1 = DatabaseService.mmuRepoInsert('TASKS', {
    title: 'T1 OnTime',
    priority: 'NORMAL',
    status: 'VERIFIED',
    primary_pic_user_id: tech.user_id,
    assigned_officer_user_id: ofc.user_id,
    target_id: tgt.target_id,
    due_at: '2026-12-10T16:00:00+07:00',
    submitted_at: '2026-12-10T14:00:00+07:00',
    verified_at: '2026-12-10T15:00:00+07:00'
  }, opts);
  DatabaseService.mmuRepoInsert('TASK_UPDATES', {
    task_id: t1.task_id, user_id: tech.user_id, update_type: 'STATUS_CHANGE', to_status: 'VERIFIED'
  }, opts);

  const t2 = DatabaseService.mmuRepoInsert('TASKS', {
    title: 'T2 Late Rework',
    priority: 'NORMAL',
    status: 'VERIFIED',
    primary_pic_user_id: tech.user_id,
    assigned_officer_user_id: ofc.user_id,
    target_id: tgt.target_id,
    due_at: '2026-12-10T16:00:00+07:00',
    submitted_at: '2026-12-12T10:00:00+07:00',
    verified_at: '2026-12-12T12:00:00+07:00'
  }, opts);
  DatabaseService.mmuRepoInsert('TASK_UPDATES', {
    task_id: t2.task_id, user_id: ofc.user_id, update_type: 'STATUS_CHANGE', from_status: 'SUBMITTED', to_status: 'REWORK'
  }, opts);

  const t3 = DatabaseService.mmuRepoInsert('TASKS', {
    title: 'T3 Blocked',
    priority: 'HIGH',
    status: 'BLOCKED',
    primary_pic_user_id: tech.user_id,
    assigned_officer_user_id: ofc.user_id,
    target_id: tgt.target_id,
    due_at: '2026-12-11T16:00:00+07:00'
  }, opts);
  DatabaseService.mmuRepoInsert('TASK_UPDATES', {
    task_id: t3.task_id, user_id: tech.user_id, update_type: 'PROGRESS', progress_percent: 20, note: 'Menunggu material'
  }, opts);
  BlockerService.createBlocker(ofcToken, {
    task_id: t3.task_id,
    blocker_type: 'material',
    description: 'Menunggu part impor',
    owner_user_id: ofc.user_id,
    expected_resolution_at: '2026-12-18'
  }, opts);

  DatabaseService.mmuRepoInsert('TASKS', {
    title: 'T4 Open No Update',
    priority: 'LOW',
    status: 'OPEN',
    primary_pic_user_id: tech.user_id,
    assigned_officer_user_id: ofc.user_id,
    target_id: tgt.target_id,
    due_at: '2026-12-15T16:00:00+07:00'
  }, opts);

  DatabaseService.mmuRepoInsert('TASKS', {
    title: 'T5 Cancelled',
    priority: 'LOW',
    status: 'CANCELLED',
    primary_pic_user_id: tech.user_id,
    assigned_officer_user_id: ofc.user_id,
    target_id: tgt.target_id,
    due_at: '2026-12-15T16:00:00+07:00'
  }, opts);

  // Hitungan manual:
  // - target_score = 80.0 (30% -> 24.0)
  // - on_time_score = 1 / 4 * 100 = 25.0 (20% -> 5.0)
  // - quality_score = (2 - 1) / 2 * 100 = 50.0 (20% -> 10.0)
  // - initiative_score = 85.0 (rubrik reviewer, 20% -> 17.0)
  // - discipline_score = 3 / 4 * 100 = 75.0 (10% -> 7.5)
  // - overall_score = 24.0 + 5.0 + 10.0 + 17.0 + 7.5 = 63.5
  const calc = PerformanceService.mmuCalculateScorecardMetrics(
    tech.user_id,
    '2026-12-01',
    '2026-12-31',
    { initiative_score: 85, initiative_evidence: 'Mengusulkan perbaikan guard pompa' },
    opts
  );

  assert.equal(calc.breakdown.eligibleTaskCount, 4);
  assert.equal(calc.breakdown.cancelledExcludedCount, 1);
  assert.equal(calc.breakdown.documentedBlockerCount, 1);
  assert.match(calc.breakdown.blockerReviewNotice, /hambatan terdokumentasi/);

  assert.equal(calc.scores.target_score, 80);
  assert.equal(calc.scores.on_time_score, 25);
  assert.equal(calc.scores.quality_score, 50);
  assert.equal(calc.scores.initiative_score, 85);
  assert.equal(calc.scores.discipline_score, 75);
  assert.equal(calc.scores.overall_score, 63.5);
});

test('Alur review mingguan/bulanan, klarifikasi karyawan, coaching, dan batas otorisasi', () => {
  const { opts, ofc, ofcToken, tech, techToken } = setupStage7Env();

  // Teknisi tidak boleh membuat review
  const techCreate = PerformanceService.createPerformanceReview(techToken, {
    subject_user_id: tech.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31'
  }, opts);
  assert.equal(techCreate.ok, false);
  assert.equal(techCreate.error.code, 'FORBIDDEN');

  // Officer tidak boleh menilai dirinya sendiri
  const ofcSelf = PerformanceService.createPerformanceReview(ofcToken, {
    subject_user_id: ofc.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31'
  }, opts);
  assert.equal(ofcSelf.ok, false);
  assert.equal(ofcSelf.error.code, 'FORBIDDEN');

  // Officer menilai Teknisi timnya
  const rev = PerformanceService.createPerformanceReview(ofcToken, {
    review_period_type: 'MONTHLY',
    subject_user_id: tech.user_id,
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    initiative_score: 90,
    summary: 'Kerja aman dan konsisten'
  }, opts);
  assert.equal(rev.ok, true);

  // Teknisi menambahkan klarifikasi pada review miliknya
  const comment = PerformanceService.addEmployeeReviewComment(
    techToken,
    rev.data.review.review_id,
    'Tugas T3 terlambat karena menunggu part impor.',
    opts
  );
  assert.equal(comment.ok, true);
  assert.match(comment.data.review.employee_comment, /part impor/);

  // Officer memfinalisasi dan membuat coaching note
  const fin = PerformanceService.finalizePerformanceReview(ofcToken, rev.data.review.review_id, opts);
  assert.equal(fin.ok, true);
  assert.equal(fin.data.review.status, 'FINALIZED');

  const coach = PerformanceService.createCoachingNote(ofcToken, {
    employee_user_id: tech.user_id,
    related_review_id: rev.data.review.review_id,
    topic: 'Pelaporan progres harian',
    agreed_action: 'Update progres sebelum pukul 16:00 WIB',
    due_date: '2026-12-20'
  }, opts);
  assert.equal(coach.ok, true);
  assert.equal(coach.data.coaching.status, 'OPEN');
});
