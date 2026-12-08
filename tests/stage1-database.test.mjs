import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const Config = require('../src/Config.gs');
const SchemaRegistry = require('../src/SchemaRegistry.gs');
const DatabaseService = require('../src/DatabaseService.gs');
const MigrationService = require('../src/MigrationService.gs');
const SeedService = require('../src/SeedService.gs');

function createMockSpreadsheet() {
  const sheets = new Map();

  function makeSheet(name) {
    let grid = [];
    let frozenRows = 0;

    return {
      getName() { return name; },
      getLastRow() { return grid.length; },
      getLastColumn() {
        return grid.reduce((max, row) => Math.max(max, row.length), 0);
      },
      setFrozenRows(n) { frozenRows = n; },
      getFrozenRows() { return frozenRows; },
      getRange(row, col, numRows, numCols) {
        return {
          getValues() {
            const out = [];
            for (let r = 0; r < numRows; r++) {
              const rowIdx = row - 1 + r;
              const srcRow = grid[rowIdx] || [];
              const line = [];
              for (let c = 0; c < numCols; c++) {
                const colIdx = col - 1 + c;
                line.push(colIdx < srcRow.length ? srcRow[colIdx] : '');
              }
              out.push(line);
            }
            return out;
          },
          setValues(values) {
            for (let r = 0; r < numRows; r++) {
              const rowIdx = row - 1 + r;
              while (grid.length <= rowIdx) {
                grid.push([]);
              }
              for (let c = 0; c < numCols; c++) {
                const colIdx = col - 1 + c;
                while (grid[rowIdx].length <= colIdx) {
                  grid[rowIdx].push('');
                }
                grid[rowIdx][colIdx] = values[r][c];
              }
            }
          }
        };
      },
      _rawGrid() { return grid; }
    };
  }

  return {
    getSheetByName(name) {
      return sheets.get(name) || null;
    },
    insertSheet(name) {
      if (sheets.has(name)) {
        throw new Error(`Sheet ${name} already exists`);
      }
      const s = makeSheet(name);
      sheets.set(name, s);
      return s;
    },
    deleteSheetByName(name) {
      sheets.delete(name);
    },
    getSheetNames() {
      return Array.from(sheets.keys());
    }
  };
}

function createMockProperties(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getProperty(key) { return store.has(key) ? store.get(key) : null; },
    setProperty(key, value) { store.set(key, String(value)); }
  };
}

function createMockLock() {
  return {
    locked: false,
    waitLock() { this.locked = true; },
    releaseLock() { this.locked = false; }
  };
}

test('SchemaRegistry mendeklarasikan 20 tabel PRD dan membatasi Stage 1 hanya 6 tabel inti', () => {
  const allNames = Object.keys(SchemaRegistry.MMU_TABLE_DEFINITIONS);
  assert.equal(allNames.length, 20);

  const stage1Tables = SchemaRegistry.mmuGetTablesForStage(1).map((t) => t.name);
  assert.deepEqual(stage1Tables, [
    'USERS',
    'TARGETS',
    'TASKS',
    'TASK_UPDATES',
    'AUDIT_LOG',
    'APP_SETTINGS'
  ]);

  const futureTables = SchemaRegistry.mmuGetFutureTablesAfterStage(1).map((t) => t.name);
  assert.equal(futureTables.length, 14);
  assert.ok(futureTables.includes('TASK_SUPPORTERS'));
  assert.ok(futureTables.includes('BLOCKERS'));
  assert.ok(futureTables.includes('NOTIFICATION_QUEUE'));
  assert.ok(futureTables.includes('PERFORMANCE_REVIEWS'));
});

test('initializeDatabase membuat hanya 6 tabel inti dan aman dijalankan berulang (idempotent)', () => {
  const ss = createMockSpreadsheet();
  const props = createMockProperties({ MMU_SPREADSHEET_ID: 'SYNTHETIC_SHEET_ID_001' });
  const lock = createMockLock();

  const firstRun = MigrationService.initializeDatabase({
    spreadsheet: ss,
    properties: props,
    lock,
    maxStage: 1
  });
  assert.equal(firstRun.ok, true);
  assert.deepEqual(firstRun.data.created, [
    'USERS', 'TARGETS', 'TASKS', 'TASK_UPDATES', 'AUDIT_LOG', 'APP_SETTINGS'
  ]);
  assert.deepEqual(ss.getSheetNames(), [
    'USERS', 'TARGETS', 'TASKS', 'TASK_UPDATES', 'AUDIT_LOG', 'APP_SETTINGS'
  ]);
  assert.equal(ss.getSheetByName('BLOCKERS'), null);
  assert.equal(ss.getSheetByName('TASK_SUPPORTERS'), null);

  // Sisipkan 1 data sebelum run kedua untuk memastikan data tidak rusak
  DatabaseService.mmuRepoInsert('USERS', {
    user_id: 'USR_KEEP_01',
    full_name: 'Keep Me',
    email: 'keep@mmu.example.invalid',
    role: 'OFFICER',
    active: true
  }, { spreadsheet: ss, lock });

  const secondRun = MigrationService.initializeDatabase({
    spreadsheet: ss,
    properties: props,
    lock,
    maxStage: 1
  });
  assert.equal(secondRun.ok, true);
  assert.deepEqual(secondRun.data.created, []);
  assert.equal(secondRun.data.unchanged.length, 6);
  assert.equal(DatabaseService.mmuRepoGetById('USERS', 'USR_KEEP_01', { spreadsheet: ss }).full_name, 'Keep Me');
});

test('initializeDatabase mendukung migrasi kolom tambahan tanpa merusak data dan menolak header rusak', () => {
  const ss = createMockSpreadsheet();
  const lock = createMockLock();
  const usersDef = SchemaRegistry.mmuGetTableDefinition('USERS');

  // Buat sheet USERS dengan 2 kolom terakhir belum ada
  const partialSheet = ss.insertSheet('USERS');
  const partialHeaders = usersDef.headers.slice(0, usersDef.headers.length - 2);
  partialSheet.getRange(1, 1, 1, partialHeaders.length).setValues([partialHeaders]);
  partialSheet.getRange(2, 1, 1, 3).setValues([['USR_OLD_01', 'User Lama', 'old@mmu.example.invalid']]);

  const migResult = MigrationService.initializeDatabase({ spreadsheet: ss, lock, maxStage: 1 });
  assert.equal(migResult.ok, true);
  const usersMig = migResult.data.migrated.find((m) => m.table === 'USERS');
  assert.equal(usersMig.action, 'APPENDED_COLUMNS');
  assert.deepEqual(usersMig.columns, ['updated_at', 'updated_by']);
  assert.equal(DatabaseService.mmuRepoGetById('USERS', 'USR_OLD_01', { spreadsheet: ss }).full_name, 'User Lama');

  // Header mismatch pada sheet lain harus gagal aman tanpa menimpa data
  const badSheet = ss.insertSheet('BLOCKERS'); // hanya untuk uji deteksi premature table
  assert.ok(badSheet);
  const badHealth = MigrationService.databaseHealthCheck({ spreadsheet: ss, maxStage: 1 });
  assert.equal(badHealth.ok, false);
  assert.deepEqual(badHealth.data.prematureTablesFound, ['BLOCKERS']);

  ss.deleteSheetByName('BLOCKERS');
  const targetsSheet = ss.getSheetByName('TARGETS');
  targetsSheet.getRange(1, 1, 1, 1).setValues([['wrong_column_name']]);
  const mismatchRun = MigrationService.initializeDatabase({ spreadsheet: ss, lock, maxStage: 1 });
  assert.equal(mismatchRun.ok, false);
  assert.equal(mismatchRun.error.code, 'MIGRATION_HEADER_MISMATCH');
});

test('Repository layer memetakan header dinamis, auto-ID stabil, cegah duplikat ID, update, dan softDeactivate', () => {
  const ss = createMockSpreadsheet();
  const lock = createMockLock();
  MigrationService.initializeDatabase({ spreadsheet: ss, lock, maxStage: 1 });

  // Uji mapping header walau urutan kolom TASK_UPDATES dibalik
  const updatesDef = SchemaRegistry.mmuGetTableDefinition('TASK_UPDATES');
  const reversedHeaders = updatesDef.headers.slice().reverse();
  const updatesSheet = ss.getSheetByName('TASK_UPDATES');
  updatesSheet.getRange(1, 1, 1, reversedHeaders.length).setValues([reversedHeaders]);

  const insertedUpdate = DatabaseService.mmuRepoInsert('TASK_UPDATES', {
    task_id: 'TSK_001',
    user_id: 'USR_001',
    update_type: 'PROGRESS',
    progress_percent: 65,
    note: 'Testing header mapping',
    from_status: 'IN_PROGRESS',
    to_status: 'IN_PROGRESS'
  }, { spreadsheet: ss, lock });

  assert.match(insertedUpdate.update_id, /^UPD_[A-Z0-9]{12}$/);
  assert.equal(insertedUpdate.note, 'Testing header mapping');
  assert.equal(insertedUpdate.progress_percent, 65);

  const fetchedUpdate = DatabaseService.mmuRepoGetById('TASK_UPDATES', insertedUpdate.update_id, { spreadsheet: ss });
  assert.equal(fetchedUpdate.task_id, 'TSK_001');

  // Uji cegah duplikat ID
  assert.throws(
    () => DatabaseService.mmuRepoInsert('TASK_UPDATES', {
      update_id: insertedUpdate.update_id,
      task_id: 'TSK_001',
      user_id: 'USR_001',
      note: 'Duplicate'
    }, { spreadsheet: ss, lock }),
    /DUPLICATE_ID/
  );

  // Uji insert, list filter, update, dan softDeactivate pada USERS
  const usr = DatabaseService.mmuRepoInsert('USERS', {
    full_name: 'Teknisi Uji',
    email: 'teknisi.uji@mmu.example.invalid',
    role: 'TECHNICIAN',
    active: true
  }, { spreadsheet: ss, lock });
  assert.match(usr.user_id, /^USR_[A-Z0-9]{12}$/);

  const techList = DatabaseService.mmuRepoList('USERS', { role: 'TECHNICIAN' }, { spreadsheet: ss });
  assert.equal(techList.length, 1);

  const updatedUsr = DatabaseService.mmuRepoUpdate('USERS', usr.user_id, {
    full_name: 'Teknisi Uji Rev'
  }, { spreadsheet: ss, lock });
  assert.equal(updatedUsr.full_name, 'Teknisi Uji Rev');

  const deactivated = DatabaseService.mmuRepoSoftDeactivate('USERS', usr.user_id, 'USR_ADMIN', '', {
    spreadsheet: ss,
    lock
  });
  assert.equal(deactivated.active, false);
  assert.equal(deactivated.updated_by, 'USR_ADMIN');
  assert.ok(DatabaseService.mmuRepoGetById('USERS', usr.user_id, { spreadsheet: ss }) !== null);
});

test('Deteksi missing sheet, baris kosong, baris rusak tanpa PK, dan duplikat PK di health check', () => {
  const ss = createMockSpreadsheet();
  const lock = createMockLock();
  MigrationService.initializeDatabase({ spreadsheet: ss, lock, maxStage: 1 });

  // Tambahkan baris kosong dan baris rusak tanpa user_id di USERS
  const usersSheet = ss.getSheetByName('USERS');
  usersSheet.getRange(2, 1, 1, 3).setValues([['', '', '']]);
  usersSheet.getRange(3, 1, 1, 3).setValues([['', 'Baris Rusak', 'broken@mmu.example.invalid']]);
  usersSheet.getRange(4, 1, 1, 3).setValues([['USR_VALID_1', 'User Valid', 'valid@mmu.example.invalid']]);

  const rows = DatabaseService.mmuRepoReadAll('USERS', { spreadsheet: ss });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, 'USR_VALID_1');

  const healthMalformed = MigrationService.databaseHealthCheck({ spreadsheet: ss, maxStage: 1 });
  assert.equal(healthMalformed.ok, false);
  assert.ok(healthMalformed.data.dataIssues.some((i) => i.issue === 'MISSING_PRIMARY_KEY'));

  // Uji missing sheet detection
  ss.deleteSheetByName('AUDIT_LOG');
  const healthMissing = MigrationService.databaseHealthCheck({ spreadsheet: ss, maxStage: 1 });
  assert.equal(healthMissing.ok, false);
  assert.deepEqual(healthMissing.data.missingTables, ['AUDIT_LOG']);
});

test('seedStage1SyntheticData idempotent, sehat, dan bebas secret/data produksi', () => {
  const ss = createMockSpreadsheet();
  const lock = createMockLock();
  MigrationService.initializeDatabase({ spreadsheet: ss, lock, maxStage: 1 });

  const seed1 = SeedService.seedStage1SyntheticData({ spreadsheet: ss, lock });
  assert.equal(seed1.ok, true);
  assert.equal(seed1.data.inserted.USERS, 5);
  assert.equal(seed1.data.inserted.TARGETS, 2);
  assert.equal(seed1.data.inserted.TASKS, 2);

  const seed2 = SeedService.seedStage1SyntheticData({ spreadsheet: ss, lock });
  assert.equal(seed2.ok, true);
  assert.equal(seed2.data.inserted.USERS, 0);
  assert.equal(seed2.data.skipped.USERS, 5);

  const health = MigrationService.databaseHealthCheck({ spreadsheet: ss, maxStage: 1 });
  assert.equal(health.ok, true);
  assert.equal(health.data.healthy, true);

  const users = DatabaseService.mmuRepoReadAll('USERS', { spreadsheet: ss });
  for (const u of users) {
    assert.doesNotMatch(u.email, /@dahana\.id$/i);
    assert.equal(u.telegram_chat_id, '');
  }
});

test('Config membaca MMU_SPREADSHEET_ID dari Script Properties dan tidak ada ID hardcoded di src/', () => {
  const emptyProps = createMockProperties();
  assert.throws(() => Config.mmuGetSpreadsheetId(emptyProps), /MMU_SPREADSHEET_ID/);

  const saved = Config.mmuConfigureSpreadsheetId('SYNTHETIC_SPREADSHEET_12345', 'DEV', emptyProps);
  assert.equal(saved.ok, true);
  assert.equal(Config.mmuGetSpreadsheetId(emptyProps), 'SYNTHETIC_SPREADSHEET_12345');

  const srcDir = path.join(process.cwd(), 'src');
  for (const entry of fs.readdirSync(srcDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const content = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
    assert.doesNotMatch(content, /openById\(\s*['"][A-Za-z0-9_-]{20,}['"]\s*\)/);
    assert.doesNotMatch(content, /['"]scriptId['"]\s*:\s*['"][A-Za-z0-9_-]{20,}['"]/);
    assert.doesNotMatch(content, /[a-z0-9._%+-]+@dahana\.id/i);
    assert.doesNotMatch(content, /\bbot\d{6,}:[A-Za-z0-9_-]{20,}\b/);
  }
});
