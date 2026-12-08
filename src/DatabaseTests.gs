/**
 * MMU — Stage 1 GAS Runner & Integration Tests.
 * Jalankan fungsi-fungsi di file ini langsung dari Google Apps Script IDE (atau clasp run)
 * untuk memverifikasi database pada Google Spreadsheet DEV.
 */

/**
 * Menyimpan Spreadsheet ID DEV ke Script Properties (jalankan sekali dari GAS IDE).
 * Contoh: setupDevSpreadsheetId('ID_SPREADSHEET_DEV_ANDA')
 * @param {string} spreadsheetId
 * @return {Object}
 */
function setupDevSpreadsheetId(spreadsheetId) {
  return mmuConfigureSpreadsheetId(spreadsheetId, 'DEV');
}

/**
 * Jika script terikat (container-bound) ke Spreadsheet DEV, fungsi ini mengambil ID aktif
 * dan menyimpannya ke Script Properties MMU_SPREADSHEET_ID tanpa hardcode di kode.
 * @return {Object}
 */
function setupDevSpreadsheetFromActive() {
  var activeSs = SpreadsheetApp.getActiveSpreadsheet();
  if (!activeSs) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'NO_ACTIVE_SPREADSHEET',
        message: 'Project ini standalone (tidak terikat Sheet). Gunakan setupDevSpreadsheetId(id) atau isi MMU_SPREADSHEET_ID di Script Properties.'
      },
      requestId: mmuNewUuid()
    };
  }
  return mmuConfigureSpreadsheetId(activeSs.getId(), 'DEV');
}

/**
 * Menginisialisasi 6 tabel inti Stage 1 pada Spreadsheet DEV secara idempotent.
 * @return {Object}
 */
function initStage1Database() {
  var res = initializeDatabase({ maxStage: 1 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menginisialisasi tabel sampai Stage 4 (menambahkan TASK_SUPPORTERS secara idempotent).
 * @return {Object}
 */
function initStage4Database() {
  var res = initializeDatabase({ maxStage: 4 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menginisialisasi tabel sampai Stage 5 (menambahkan 8 tabel eksekusi/blocker/checklist/evidence).
 * @return {Object}
 */
function initStage5Database() {
  var res = initializeDatabase({ maxStage: 5 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menyimpan ID Folder Drive bukti kerja ke Script Properties (jalankan sekali dari GAS IDE).
 * @param {string} folderId
 * @return {Object}
 */
function setupDevDriveFolderId(folderId) {
  return mmuConfigureDriveFolderId(folderId);
}

/**
 * Menginisialisasi tabel sampai Stage 6 (menambahkan TELEGRAM_LINK_CODES, NOTIFICATION_QUEUE, NOTIFICATION_LOG).
 * @return {Object}
 */
function initStage6Database() {
  var res = initializeDatabase({ maxStage: 6 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menyiapkan trigger terjadwal Stage 6 secara idempotent.
 * @return {Object}
 */
function initStage6Triggers() {
  var res = setupStage6Triggers();
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menginisialisasi tabel sampai Stage 7 (menambahkan PERFORMANCE_REVIEWS dan COACHING_NOTES).
 * @return {Object}
 */
function initStage7Database() {
  var res = initializeDatabase({ maxStage: 7 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Mengisi data dummy sintetis Stage 1 secara idempotent.
 * @return {Object}
 */
function seedStage1DummyData() {
  var res = seedStage1SyntheticData();
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Menjalankan health check database Stage 1.
 * @return {Object}
 */
function checkStage1DatabaseHealth() {
  var res = databaseHealthCheck({ maxStage: 1 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

/**
 * Uji integrasi end-to-end Stage 1 di GAS terhadap Spreadsheet DEV.
 * Menguji inisialisasi, idempotensi, insert, lookup, update, soft-deactivate, dan pencegahan duplikat ID.
 * @return {Object}
 */
function runStage1GasSmokeTests() {
  var results = [];
  var assertTrue = function (name, cond, detail) {
    results.push({ name: name, passed: Boolean(cond), detail: detail || '' });
    if (!cond) {
      throw new Error('Test gagal [' + name + ']: ' + (detail || ''));
    }
  };

  var init1 = initializeDatabase({ maxStage: 1 });
  assertTrue('initStage1_first_run', init1.ok === true, JSON.stringify(init1.error));

  var init2 = initializeDatabase({ maxStage: 1 });
  assertTrue(
    'initStage1_idempotent',
    init2.ok === true && init2.data.created.length === 0,
    'Seharusnya tidak membuat ulang sheet pada run kedua'
  );

  var testUserId = mmuGenerateId('TSTUSR');
  var inserted = mmuRepoInsert('USERS', {
    user_id: testUserId,
    full_name: 'Smoke Test User',
    email: 'smoketest.' + testUserId.toLowerCase() + '@mmu.example.invalid',
    role: 'TECHNICIAN',
    discipline: 'MECHANICAL',
    team_id: 'TEAM_TEST',
    active: true,
    notification_enabled: false
  });
  assertTrue('repo_insert_user', inserted.user_id === testUserId);

  var fetched = mmuRepoGetById('USERS', testUserId);
  assertTrue('repo_getById_user', fetched !== null && fetched.full_name === 'Smoke Test User');

  var updated = mmuRepoUpdate('USERS', testUserId, { full_name: 'Smoke Test User Updated' });
  assertTrue('repo_update_user', updated.full_name === 'Smoke Test User Updated');

  var dupBlocked = false;
  try {
    mmuRepoInsert('USERS', { user_id: testUserId, full_name: 'Duplicate' });
  } catch (dupErr) {
    dupBlocked = String(dupErr.message).indexOf('DUPLICATE_ID') > -1;
  }
  assertTrue('repo_prevent_duplicate_id', dupBlocked);

  var deactivated = mmuRepoSoftDeactivate('USERS', testUserId, 'SMOKE_TEST');
  assertTrue('repo_soft_deactivate', deactivated.active === false);

  var health = databaseHealthCheck({ maxStage: 1 });
  assertTrue('database_health_check', health.ok === true, JSON.stringify(health.data));

  Logger.log('Stage 1 GAS Smoke Tests PASSED: ' + JSON.stringify(results, null, 2));
  return { ok: true, tests: results };
}
