import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MigrationService = require('../src/MigrationService.gs');
const AuthService = require('../src/AuthService.gs');
const UserService = require('../src/UserService.gs');
const TaskService = require('../src/TaskService.gs');
const ExecutionService = require('../src/ExecutionService.gs');
const BlockerService = require('../src/BlockerService.gs');
const AbnormalityService = require('../src/AbnormalityService.gs');
const RecurringService = require('../src/RecurringService.gs');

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

function setupStage5Env() {
  const clock = { nowMs: 1796700000000 };
  const ss = createMockSpreadsheet();
  const props = createMockProperties();
  props.setProperty('MMU_DRIVE_EVIDENCE_FOLDER_ID', 'MOCK_DRIVE_FOLDER_12345');
  const cache = createMockCache(clock);
  const lock = { waitLock() {}, releaseLock() {} };
  const sentEmails = [];
  const uploadedFiles = [];

  const opts = {
    spreadsheet: ss,
    properties: props,
    cache,
    lock,
    sendEmail: (m) => sentEmails.push(m),
    saveToDrive: (f) => {
      uploadedFiles.push(f);
      return { id: 'DRV_FILE_' + uploadedFiles.length, name: f.fileName, size: f.byteSize };
    },
    get nowMs() { return clock.nowMs; }
  };

  MigrationService.initializeDatabase({ ...opts, maxStage: 5 });

  UserService.bootstrapInitialManager('Manager', 'mgr@mmu.example.invalid', 'ALL', opts);
  const mgrToken = loginAs('mgr@mmu.example.invalid', opts, sentEmails);

  const ofc = UserService.createUser(mgrToken, {
    full_name: 'Officer Mekanik',
    email: 'ofc@mmu.example.invalid',
    role: 'OFFICER',
    team_id: 'TEAM_MECH'
  }, opts).data.user;
  const ofcToken = loginAs(ofc.email, opts, sentEmails);

  const tech = UserService.createUser(mgrToken, {
    full_name: 'Teknisi 1',
    email: 'tech@mmu.example.invalid',
    role: 'TECHNICIAN',
    team_id: 'TEAM_MECH',
    supervisor_user_id: ofc.user_id
  }, opts).data.user;
  const techToken = loginAs(tech.email, opts, sentEmails);

  return { ss, opts, uploadedFiles, mgrToken, ofc, ofcToken, tech, techToken };
}

test('Migrasi Stage 5 membuat 8 tabel Stage 5 dan belum membuat tabel Stage 6-7', () => {
  const { ss } = setupStage5Env();
  const expectedStage5 = [
    'TASK_TEMPLATES', 'RECURRING_RULES', 'CHECKLIST_TEMPLATES', 'CHECKLIST_ITEMS',
    'TASK_CHECKLIST_RESPONSES', 'TASK_ATTACHMENTS', 'BLOCKERS', 'ABNORMALITY_REPORTS'
  ];
  for (const name of expectedStage5) {
    assert.ok(ss.getSheetByName(name), `Sheet Stage 5 hilang: ${name}`);
  }
  assert.equal(ss.getSheetByName('NOTIFICATION_QUEUE'), null);
  assert.equal(ss.getSheetByName('TELEGRAM_LINK_CODES'), null);
  assert.equal(ss.getSheetByName('PERFORMANCE_REVIEWS'), null);
});

test('Alur My Work Teknisi: checklist wajib tidak bisa dilewati, validasi upload Drive, dan rework', () => {
  const { opts, uploadedFiles, ofcToken, tech, techToken } = setupStage5Env();

  const tpl = ExecutionService.createChecklistTemplate(ofcToken, {
    name: 'Checklist Pompa',
    items: [
      { item_text: 'Pastikan LOTO terpasang', required: true },
      { item_text: 'Periksa vibrasi bearing', required: true }
    ]
  }, opts);
  assert.equal(tpl.ok, true);

  const task = TaskService.createTask(ofcToken, {
    title: 'PM Pompa P-101',
    priority: 'HIGH',
    primary_pic_user_id: tech.user_id,
    due_at: '2026-12-08T17:00:00+07:00',
    checklist_required: true
  }, opts).data.task;

  assert.equal(TaskService.transitionTaskStatus(techToken, task.task_id, 'ACKNOWLEDGED', {}, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(techToken, task.task_id, 'IN_PROGRESS', {}, opts).ok, true);

  // Progress update tercatat
  const prog = ExecutionService.addTaskProgressUpdate(techToken, task.task_id, 60, 'LOTO terpasang, cek bearing', opts);
  assert.equal(prog.ok, true);

  // Submit tanpa checklist wajib harus ditolak
  const submitBlocked = TaskService.transitionTaskStatus(techToken, task.task_id, 'SUBMITTED', {
    checklist_template_id: tpl.data.template.checklist_template_id
  }, opts);
  assert.equal(submitBlocked.ok, false);
  assert.equal(submitBlocked.error.code, 'CHECKLIST_REQUIRED');

  // Isi baru 1 item wajib -> masih ditolak
  ExecutionService.saveTaskChecklistResponses(techToken, task.task_id, [
    { checklist_item_id: tpl.data.items[0].checklist_item_id, response_value: 'PASS' }
  ], opts);
  const submitPartial = TaskService.transitionTaskStatus(techToken, task.task_id, 'SUBMITTED', {
    checklist_template_id: tpl.data.template.checklist_template_id
  }, opts);
  assert.equal(submitPartial.ok, false);
  assert.equal(submitPartial.error.code, 'CHECKLIST_REQUIRED');

  // Lengkapi item wajib kedua
  ExecutionService.saveTaskChecklistResponses(techToken, task.task_id, [
    { checklist_item_id: tpl.data.items[1].checklist_item_id, response_value: 'PASS', note: 'Normal' }
  ], opts);

  // Upload tipe file terlarang (.exe) ditolak server
  const badUpload = ExecutionService.uploadTaskEvidence(techToken, task.task_id, {
    fileName: 'malware.exe',
    mimeType: 'application/x-msdownload',
    base64Data: 'AAAA'
  }, opts);
  assert.equal(badUpload.ok, false);
  assert.equal(badUpload.error.code, 'INVALID_FILE_TYPE');

  // Upload file > 5 MB ditolak server
  const hugeBase64 = 'A'.repeat(7_500_000);
  const bigUpload = ExecutionService.uploadTaskEvidence(techToken, task.task_id, {
    fileName: 'huge.jpg',
    mimeType: 'image/jpeg',
    base64Data: hugeBase64
  }, opts);
  assert.equal(bigUpload.ok, false);
  assert.equal(bigUpload.error.code, 'FILE_TOO_LARGE');

  // Upload gambar valid berhasil ke folder Drive terkontrol
  const goodUpload = ExecutionService.uploadTaskEvidence(techToken, task.task_id, {
    fileName: 'bearing.jpg',
    mimeType: 'image/jpeg',
    base64Data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  }, opts);
  assert.equal(goodUpload.ok, true);
  assert.equal(uploadedFiles.length, 1);
  assert.equal(uploadedFiles[0].folderId, 'MOCK_DRIVE_FOLDER_12345');

  // Submit setelah checklist lengkap berhasil
  const submitted = TaskService.transitionTaskStatus(techToken, task.task_id, 'SUBMITTED', {
    checklist_template_id: tpl.data.template.checklist_template_id
  }, opts);
  assert.equal(submitted.ok, true);

  // Teknisi tidak boleh memverifikasi sendiri
  const selfVerify = TaskService.transitionTaskStatus(techToken, task.task_id, 'VERIFIED', {}, opts);
  assert.equal(selfVerify.error.code, 'FORBIDDEN');

  // Officer mengembalikan untuk rework dengan alasan jelas
  const rework = TaskService.transitionTaskStatus(ofcToken, task.task_id, 'REWORK', {
    reason: 'Foto kopling kurang jelas'
  }, opts);
  assert.equal(rework.ok, true);

  const myWork = ExecutionService.getMyWorkGrouped(techToken, opts);
  assert.equal(myWork.ok, true);
  assert.equal(myWork.data.groups.rework.length, 1);
});

test('Blocker wajib owner & expected_resolution_at serta tidak menghapus deadline/overdue', () => {
  const { opts, ofc, ofcToken, tech, techToken } = setupStage5Env();

  const task = TaskService.createTask(ofcToken, {
    title: 'Ganti Gasket S-02',
    primary_pic_user_id: tech.user_id,
    due_at: '2020-01-01T16:00:00+07:00'
  }, opts).data.task;
  TaskService.transitionTaskStatus(techToken, task.task_id, 'ACKNOWLEDGED', {}, opts);
  TaskService.transitionTaskStatus(techToken, task.task_id, 'IN_PROGRESS', {}, opts);

  // Tanpa expected_resolution_at ditolak
  const missingDate = BlockerService.createBlocker(techToken, {
    task_id: task.task_id,
    blocker_type: 'material',
    description: 'Gasket habis',
    owner_user_id: ofc.user_id
  }, opts);
  assert.equal(missingDate.ok, false);

  // Dengan owner & tanggal selesai berhasil, task jadi BLOCKED namun due_at asli tetap terjaga
  const created = BlockerService.createBlocker(techToken, {
    task_id: task.task_id,
    blocker_type: 'material',
    description: 'Gasket DN50 kosong di gudang',
    impact: 'Pipa steam tidak bisa dirakit',
    support_required: 'Pengadaan cepat',
    owner_user_id: ofc.user_id,
    expected_resolution_at: '2026-12-12'
  }, opts);
  assert.equal(created.ok, true);

  const detail = TaskService.getTaskDetail(ofcToken, task.task_id, opts);
  assert.equal(detail.data.task.status, 'BLOCKED');
  assert.equal(detail.data.task.due_at, '2020-01-01T16:00:00+07:00');
  assert.equal(detail.data.task.is_overdue, true);

  // Officer menyelesaikan blocker
  const resolved = BlockerService.updateBlockerStatus(
    ofcToken,
    created.data.blocker.blocker_id,
    'RESOLVED',
    'Material sudah tersedia di gudang',
    opts
  );
  assert.equal(resolved.ok, true);
  assert.equal(resolved.data.blocker.status, 'RESOLVED');
});

test('Abnormality report oleh Teknisi dan triase oleh Officer', () => {
  const { opts, ofcToken, tech, techToken } = setupStage5Env();

  const rep = AbnormalityService.submitAbnormalityReport(techToken, {
    report_type: 'ABNORMALITY',
    equipment_location: 'Pump House A / P-102',
    description: 'Rembesan oli pada housing bearing',
    severity: 'HIGH'
  }, opts);
  assert.equal(rep.ok, true);
  assert.match(rep.data.safetyNotice, /LOTO/);

  // Teknisi tidak boleh melakukan triase
  const techTriage = AbnormalityService.triageAbnormalityReport(
    techToken,
    rep.data.report.report_id,
    'REJECT',
    { triage_note: 'Illegal' },
    opts
  );
  assert.equal(techTriage.ok, false);
  assert.equal(techTriage.error.code, 'FORBIDDEN');

  // Officer menerima & membuat task otomatis
  const accepted = AbnormalityService.triageAbnormalityReport(
    ofcToken,
    rep.data.report.report_id,
    'ACCEPT_CREATE_TASK',
    { primary_pic_user_id: tech.user_id, due_at: '2026-12-15T16:00:00+07:00' },
    opts
  );
  assert.equal(accepted.ok, true);
  assert.equal(accepted.data.report.status, 'ACCEPTED_TASK_CREATED');
  assert.ok(accepted.data.createdTaskId);
});

test('Recurring task generation bersifat idempotent saat dijalankan berulang pada periode yang sama', () => {
  const { opts, ofcToken, tech } = setupStage5Env();

  const rec = RecurringService.createRecurringTemplate(ofcToken, {
    title: 'Inspeksi Harian Pompa Hydrant',
    frequency: 'DAILY',
    default_pic_user_id: tech.user_id,
    start_date: '2026-12-08'
  }, opts);
  assert.equal(rec.ok, true);

  const run1 = RecurringService.generateDueRecurringTasks({ ...opts, targetDateWib: '2026-12-08' });
  assert.equal(run1.ok, true);
  assert.equal(run1.data.generatedCount, 1);

  // Run kedua pada tanggal yang sama tidak boleh membuat task duplikat
  const run2 = RecurringService.generateDueRecurringTasks({ ...opts, targetDateWib: '2026-12-08' });
  assert.equal(run2.ok, true);
  assert.equal(run2.data.generatedCount, 0);

  // Hari berikutnya menghasilkan 1 task baru
  const runNextDay = RecurringService.generateDueRecurringTasks({ ...opts, targetDateWib: '2026-12-09' });
  assert.equal(runNextDay.ok, true);
  assert.equal(runNextDay.data.generatedCount, 1);
});
