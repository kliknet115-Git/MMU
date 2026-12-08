import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MigrationService = require('../src/MigrationService.gs');
const DatabaseService = require('../src/DatabaseService.gs');
const AuthService = require('../src/AuthService.gs');
const UserService = require('../src/UserService.gs');
const TargetService = require('../src/TargetService.gs');
const TaskService = require('../src/TaskService.gs');
const ExecutionService = require('../src/ExecutionService.gs');
const BlockerService = require('../src/BlockerService.gs');
const AbnormalityService = require('../src/AbnormalityService.gs');
const RecurringService = require('../src/RecurringService.gs');
const TelegramService = require('../src/TelegramService.gs');
const NotificationService = require('../src/NotificationService.gs');
const TriggerService = require('../src/TriggerService.gs');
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

function createMockProperties(initial = {}) {
  const map = new Map(Object.entries(initial));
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

test('QA Security Audit (DEF-001): seluruh fungsi internal/secret/DB/trigger di src/*.gs berakhir dengan _ dan tidak terbuka ke google.script.run', () => {
  const srcDir = path.join(process.cwd(), 'src');
  const gsFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith('.gs'));

  // Hanya controller terautentikasi di Code.gs & service ber-sessionToken yang boleh tanpa '_'
  const allowedPublicInCode = new Set([
    'doGet', 'authRequestOtp', 'authVerifyOtp', 'authLoginPassword',
    'authSetUserPassword', 'authChangeMyPassword', 'authGetSession', 'authLogout',
    'userList', 'userGetById', 'userCreate', 'userUpdate', 'userDeactivate',
    'targetList', 'targetCreate', 'targetUpdate',
    'taskList', 'taskGetDetail', 'taskCreate', 'taskUpdate', 'taskTransitionStatus', 'taskAddSupporter',
    'executionGetMyWork', 'executionAddProgress', 'executionSaveChecklist', 'executionUploadEvidence',
    'blockerCreate', 'blockerList', 'blockerUpdateStatus',
    'abnormalitySubmit', 'abnormalityList', 'abnormalityTriage', 'recurringCreate',
    'telegramGeneratePairingCode', 'telegramDisconnect', 'telegramGetAdminStatus', 'telegramSendTestReminder',
    'performanceWeeklySummary', 'performanceListReviews', 'performanceCreateReview',
    'performanceAddComment', 'performanceFinalizeReview', 'performanceCreateCoaching'
  ]);

  for (const file of gsFiles) {
    const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const matches = [...content.matchAll(/^function\s+([A-Za-z0-9_]+)\s*\(([^)]*)\)/gm)];
    for (const m of matches) {
      const fnName = m[1];
      const params = m[2];
      if (fnName.endsWith('_')) continue;

      if (file === 'Code.gs') {
        assert.ok(allowedPublicInCode.has(fnName), `Fungsi tak dikenal terbuka di Code.gs: ${fnName}`);
      } else if (file === 'DatabaseTests.gs') {
        const afterFn = content.slice(m.index + m[0].length, m.index + m[0].length + 80);
        assert.match(afterFn, /mmuAssertIdeOwner_\(\);/, `Runner ${fnName} wajib dilindungi mmuAssertIdeOwner_()`);
      } else {
        // Setiap fungsi publik non-underscore di file service wajib mensyaratkan sessionToken sebagai parameter pertama
        assert.match(
          params.trim(),
          /^sessionToken\b/,
          `Fungsi global non-underscore ${file}:${fnName}(${params}) wajib memakai '_' atau mensyaratkan sessionToken!`
        );
      }
    }
  }
});

test('QA Security Audit: tidak ada token bot, password plaintext, atau ID produksi yang tersimpan di repo/sheets', () => {
  const rootDir = process.cwd();
  for (const entry of fs.readdirSync(path.join(rootDir, 'src'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const text = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
    assert.doesNotMatch(text, /\bbot\d{6,}:[A-Za-z0-9_-]{20,}\b/);
    assert.doesNotMatch(text, /openById\(\s*['"][A-Za-z0-9_-]{20,}['"]\s*\)/);
    assert.doesNotMatch(text, /getFolderById\(\s*['"][A-Za-z0-9_-]{20,}['"]\s*\)/);
  }
  assert.equal(fs.existsSync(path.join(rootDir, 'docs', 'qa-defect-register.md')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'docs', 'staging-release-runbook.md')), true);
});

test('QA End-to-End Regression: seluruh alur PRD Stage 1–7 berjalan konsisten dan database sehat', () => {
  const clock = { nowMs: 1796700000000 };
  const ss = createMockSpreadsheet();
  const props = createMockProperties({
    MMU_DRIVE_EVIDENCE_FOLDER_ID: 'QA_DRIVE_FOLDER_01',
    MMU_TELEGRAM_BOT_TOKEN: '888888:QA_SYNTHETIC_TOKEN',
    MMU_TELEGRAM_TEST_MODE: 'true',
    MMU_TELEGRAM_TEST_CHAT_ID: '555444333'
  });
  const cache = createMockCache(clock);
  const lock = { waitLock() {}, releaseLock() {} };
  const tgOutbox = [];
  const opts = {
    spreadsheet: ss,
    properties: props,
    cache,
    lock,
    fetchTelegram: (method, payload) => {
      if (method === 'sendMessage') tgOutbox.push(payload);
      return { statusCode: 200, body: { ok: true, result: method === 'getUpdates' ? [] : { message_id: 100 + tgOutbox.length } } };
    },
    saveToDrive: (f) => ({ id: 'QA_DRV_' + f.fileName, name: f.fileName, size: f.byteSize }),
    get nowMs() { return clock.nowMs; }
  };

  // 1. Inisialisasi seluruh 20 tabel secara idempotent
  const initRes = MigrationService.initializeDatabase({ ...opts, maxStage: 7 });
  assert.equal(initRes.ok, true);
  assert.equal(initRes.data.created.length, 20);
  assert.equal(MigrationService.databaseHealthCheck({ ...opts, maxStage: 7 }).ok, true);

  // 2. Setup Manager, Officer, Technician & login password
  UserService.bootstrapInitialManager('Manager QA', 'mgr.qa@mmu.example.invalid', 'ALL', opts);
  AuthService.setupUserPasswordFromIde('mgr.qa@mmu.example.invalid', 'MgrQaPass123', { ...opts, skipOwnerCheck: true });
  const mgrToken = AuthService.loginWithPassword('mgr.qa@mmu.example.invalid', 'MgrQaPass123', opts).data.sessionToken;

  const ofc = UserService.createUser(mgrToken, {
    full_name: 'Officer QA', email: 'ofc.qa@mmu.example.invalid', role: 'OFFICER', team_id: 'T1'
  }, opts).data.user;
  AuthService.setUserPassword(mgrToken, ofc.user_id, 'OfcQaPass123', opts);
  const ofcToken = AuthService.loginWithPassword(ofc.email, 'OfcQaPass123', opts).data.sessionToken;

  const tech = UserService.createUser(mgrToken, {
    full_name: 'Tech QA', email: 'tech.qa@mmu.example.invalid', role: 'TECHNICIAN', team_id: 'T1', supervisor_user_id: ofc.user_id
  }, opts).data.user;
  AuthService.setUserPassword(mgrToken, tech.user_id, 'TechQaPass123', opts);
  const techToken = AuthService.loginWithPassword(tech.email, 'TechQaPass123', opts).data.sessionToken;

  // Pastikan USERS Sheet tidak pernah menyimpan password atau hash
  const userRow = DatabaseService.mmuRepoGetById('USERS', tech.user_id, opts);
  assert.equal(JSON.stringify(userRow).includes('TechQaPass123'), false);

  // 3. Manager buat Target -> Officer buat Task -> Teknisi kerjakan + bukti + submit -> Officer verifikasi
  const tgt = TargetService.createTarget(mgrToken, {
    title: 'QA Target', owner_user_id: ofc.user_id, period_start: '2026-12-01', period_end: '2026-12-31',
    measurement_type: 'PERCENTAGE', target_value: 100, actual_value: 100
  }, opts).data.target;

  const tsk = TaskService.createTask(ofcToken, {
    title: 'QA Task', primary_pic_user_id: tech.user_id, target_id: tgt.target_id, due_at: '2026-12-20T16:00:00+07:00'
  }, opts).data.task;

  assert.equal(TaskService.transitionTaskStatus(techToken, tsk.task_id, 'ACKNOWLEDGED', {}, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(techToken, tsk.task_id, 'IN_PROGRESS', {}, opts).ok, true);
  assert.equal(ExecutionService.uploadTaskEvidence(techToken, tsk.task_id, {
    fileName: 'qa.png', mimeType: 'image/png', base64Data: 'iVBORw0KGgo='
  }, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(techToken, tsk.task_id, 'SUBMITTED', {}, opts).ok, true);
  assert.equal(TaskService.transitionTaskStatus(ofcToken, tsk.task_id, 'VERIFIED', {}, opts).ok, true);

  // 4. Abnormality, Blocker, Recurring, Telegram TEST_MODE, & Scorecard
  const abn = AbnormalityService.submitAbnormalityReport(techToken, {
    report_type: 'ABNORMALITY', equipment_location: 'Pump QA', description: 'Getaran tinggi'
  }, opts);
  assert.equal(abn.ok, true);

  const rec = RecurringService.createRecurringTemplate(ofcToken, {
    title: 'Cek Harian QA', frequency: 'DAILY', default_pic_user_id: tech.user_id, start_date: '2026-12-08'
  }, opts);
  assert.equal(rec.ok, true);
  assert.equal(RecurringService.generateDueRecurringTasks({ ...opts, targetDateWib: '2026-12-08' }).data.generatedCount, 1);
  assert.equal(RecurringService.generateDueRecurringTasks({ ...opts, targetDateWib: '2026-12-08' }).data.generatedCount, 0);

  NotificationService.enqueueNotification({
    idempotency_key: 'QA_TEST_1', recipient_user_id: tech.user_id, event_type: 'TASK_ASSIGNED', entity_id: tsk.task_id, message_text: 'QA Test'
  }, opts);
  const sent = NotificationService.processNotificationQueue(opts);
  assert.equal(sent.data.apiOk, 1);
  assert.equal(String(tgOutbox[0].chat_id), '555444333');

  const review = PerformanceService.createPerformanceReview(ofcToken, {
    review_period_type: 'MONTHLY', subject_user_id: tech.user_id, period_start: '2026-12-01', period_end: '2026-12-31', initiative_score: 90
  }, opts);
  assert.equal(review.ok, true);

  const healthFinal = MigrationService.databaseHealthCheck({ ...opts, maxStage: 7 });
  assert.equal(healthFinal.ok, true);
});
