import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MigrationService = require('../src/MigrationService.gs');
const DatabaseService = require('../src/DatabaseService.gs');
const AuthService = require('../src/AuthService.gs');
const UserService = require('../src/UserService.gs');
const TaskService = require('../src/TaskService.gs');
const TelegramService = require('../src/TelegramService.gs');
const NotificationService = require('../src/NotificationService.gs');
const TriggerService = require('../src/TriggerService.gs');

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

function setupStage6Env() {
  const clock = { nowMs: 1796700000000 };
  const ss = createMockSpreadsheet();
  const props = createMockProperties({
    MMU_TELEGRAM_BOT_TOKEN: '999999:SYNTHETIC_FAKE_TOKEN_DO_NOT_USE',
    MMU_TELEGRAM_TEST_MODE: 'true',
    MMU_TELEGRAM_TEST_CHAT_ID: '777000111'
  });
  const cache = createMockCache(clock);
  const lock = { waitLock() {}, releaseLock() {} };
  const sentEmails = [];
  const tgCalls = [];
  let nextTgHandler = (method) => {
    if (method === 'getUpdates') return { statusCode: 200, body: { ok: true, result: [] } };
    return { statusCode: 200, body: { ok: true, result: { message_id: 500 + tgCalls.length } } };
  };

  const opts = {
    spreadsheet: ss,
    properties: props,
    cache,
    lock,
    sendEmail: (m) => sentEmails.push(m),
    fetchTelegram: (method, payload) => {
      tgCalls.push({ method, payload });
      return nextTgHandler(method, payload);
    },
    setTgHandler: (fn) => { nextTgHandler = fn; },
    get nowMs() { return clock.nowMs; }
  };

  MigrationService.initializeDatabase({ ...opts, maxStage: 6 });

  UserService.bootstrapInitialManager('Manager', 'mgr@mmu.example.invalid', 'ALL', opts);
  AuthService.setUserPassword(
    (() => {
      const r = AuthService.requestEmailOtp('mgr@mmu.example.invalid', opts);
      const otp = sentEmails[sentEmails.length - 1].body.match(/:\s*(\d{6})/)[1];
      return AuthService.verifyEmailOtp('mgr@mmu.example.invalid', otp, r.data.challengeId, opts).data.sessionToken;
    })(),
    DatabaseService.mmuRepoReadAll('USERS', opts)[0].user_id,
    'ManagerPass123',
    opts
  );
  const mgrToken = AuthService.loginWithPassword('mgr@mmu.example.invalid', 'ManagerPass123', opts).data.sessionToken;

  const tech = UserService.createUser(mgrToken, {
    full_name: 'Teknisi 1',
    email: 'tech1@mmu.example.invalid',
    role: 'TECHNICIAN'
  }, opts).data.user;
  AuthService.setUserPassword(mgrToken, tech.user_id, 'TechPass123', opts);
  const techToken = AuthService.loginWithPassword('tech1@mmu.example.invalid', 'TechPass123', opts).data.sessionToken;

  return { clock, ss, props, opts, tgCalls, mgrToken, tech, techToken };
}

test('Migrasi Stage 6 membuat 3 tabel Telegram & belum membuat tabel Stage 7', () => {
  const { ss } = setupStage6Env();
  assert.ok(ss.getSheetByName('TELEGRAM_LINK_CODES'));
  assert.ok(ss.getSheetByName('NOTIFICATION_QUEUE'));
  assert.ok(ss.getSheetByName('NOTIFICATION_LOG'));
  assert.equal(ss.getSheetByName('PERFORMANCE_REVIEWS'), null);
  assert.equal(ss.getSheetByName('COACHING_NOTES'), null);
});

test('Pairing code single-use, tidak kedaluwarsa, idempotent polling update_id, dan token tidak bocor', () => {
  const { clock, opts, tgCalls, tech, techToken } = setupStage6Env();

  const pairRes = TelegramService.generateTelegramPairingCode(techToken, opts);
  assert.equal(pairRes.ok, true);
  const code = pairRes.data.pairingCode;

  // Simulasikan /start <code> melalui getUpdates
  opts.setTgHandler((method) => {
    if (method === 'getUpdates') {
      return {
        statusCode: 200,
        body: {
          ok: true,
          result: [
            { update_id: 101, message: { chat: { id: 888111 }, from: { username: 'tech_tg' }, text: '/start ' + code } },
            { update_id: 101, message: { chat: { id: 888111 }, from: { username: 'tech_tg' }, text: '/start ' + code } } // duplikat
          ]
        }
      };
    }
    return { statusCode: 200, body: { ok: true, result: { message_id: 901 } } };
  });

  const poll1 = TelegramService.pollTelegramUpdates(opts);
  assert.equal(poll1.ok, true);
  assert.equal(poll1.data.processed, 1);
  assert.equal(poll1.data.skipped, 1);

  const updatedTech = DatabaseService.mmuRepoGetById('USERS', tech.user_id, opts);
  assert.equal(String(updatedTech.telegram_chat_id), '888111');
  assert.equal(updatedTech.telegram_link_status, 'LINKED');

  // Coba pakai ulang kode yang sama -> harus ditolak
  clock.nowMs += 65 * 1000;
  opts.setTgHandler((method) => {
    if (method === 'getUpdates') {
      return {
        statusCode: 200,
        body: { ok: true, result: [{ update_id: 102, message: { chat: { id: 999222 }, text: '/start ' + code } }] }
      };
    }
    return { statusCode: 200, body: { ok: true, result: { message_id: 902 } } };
  });
  const poll2 = TelegramService.pollTelegramUpdates(opts);
  assert.equal(poll2.ok, true);
  assert.equal(String(DatabaseService.mmuRepoGetById('USERS', tech.user_id, opts).telegram_chat_id), '888111');

  // Token bot tidak pernah muncul di log/respon
  assert.equal(JSON.stringify(tgCalls).includes('SYNTHETIC_FAKE_TOKEN'), false);
});

test('TEST_MODE mengarahkan pesan ke test chat, idempotency queue cegah duplikat, 429 retry, dan 403 permanent failed', () => {
  const { opts, tgCalls, mgrToken, tech } = setupStage6Env();

  // Buat task jatuh tempo hari ini
  const todayYmd = '2026-12-08';
  TaskService.createTask(mgrToken, {
    title: 'PM Kompresor C-01',
    primary_pic_user_id: tech.user_id,
    due_at: todayYmd + 'T16:00:00+07:00'
  }, opts);

  // Schedule 2x pada hari yang sama -> hanya masuk antrean 1x
  const s1 = NotificationService.scheduleReminders({ ...opts, nowWibIso: todayYmd + 'T08:00:00+07:00' });
  const s2 = NotificationService.scheduleReminders({ ...opts, nowWibIso: todayYmd + 'T09:00:00+07:00' });
  assert.equal(s1.data.queuedCount, 1);
  assert.equal(s2.data.queuedCount, 0);

  // Simulasikan HTTP 429 rate-limit -> status RETRY
  opts.setTgHandler(() => ({
    statusCode: 429,
    body: { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 15 } }
  }));
  const pRetry = NotificationService.processNotificationQueue(opts);
  assert.equal(pRetry.data.retry, 1);

  // Simulasikan sukses dalam TEST_MODE -> terkirim ke MMU_TELEGRAM_TEST_CHAT_ID (777000111) dan API_OK
  opts.setTgHandler(() => ({
    statusCode: 200,
    body: { ok: true, result: { message_id: 777 } }
  }));
  const pOk = NotificationService.processNotificationQueue({ ...opts, nowMs: opts.nowMs + 20000 });
  assert.equal(pOk.data.apiOk, 1);
  const lastSend = tgCalls[tgCalls.length - 1];
  assert.equal(String(lastSend.payload.chat_id), '777000111');
  const qItem = DatabaseService.mmuRepoReadAll('NOTIFICATION_QUEUE', opts)[0];
  assert.equal(qItem.status, 'API_OK');
  assert.match(qItem.api_response_summary, /bukan bukti dibaca/);

  // Simulasikan error permanen 403 Forbidden -> FAILED tanpa retry
  NotificationService.enqueueNotification({
    idempotency_key: 'TEST_403',
    recipient_user_id: tech.user_id,
    event_type: 'TEST',
    entity_id: 'E1',
    message_text: 'Test block'
  }, opts);
  opts.setTgHandler(() => ({
    statusCode: 403,
    body: { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }
  }));
  const pFail = NotificationService.processNotificationQueue(opts);
  assert.equal(pFail.data.failed, 1);
});

test('setupStage6Triggers idempotent dan tidak membuat trigger duplikat', () => {
  const createdTriggers = [];
  const mockScriptApp = {
    getProjectTriggers() { return createdTriggers; },
    newTrigger(handler) {
      return {
        timeBased() {
          return {
            everyMinutes() {
              return {
                create() {
                  createdTriggers.push({ getHandlerFunction: () => handler });
                }
              };
            }
          };
        }
      };
    }
  };

  const r1 = TriggerService.setupStage6Triggers({ scriptApp: mockScriptApp });
  assert.equal(r1.ok, true);
  assert.equal(r1.data.created.length, 2);

  const r2 = TriggerService.setupStage6Triggers({ scriptApp: mockScriptApp });
  assert.equal(r2.ok, true);
  assert.equal(r2.data.created.length, 0);
  assert.equal(createdTriggers.length, 2);
});
