/**
 * MMU — GAS IDE Runner & Integration Tests (Owner Only).
 * Setiap fungsi dapat dipilih dari dropdown Run di GAS Editor dan wajib lolos mmuAssertIdeOwner_().
 */

function mmuAssertIdeOwner_() {
  if (typeof Session === 'undefined') {
    return;
  }
  var active = '';
  var effective = '';
  try { active = mmuNormalizeEmail_(Session.getActiveUser().getEmail()); } catch (e1) { active = ''; }
  try { effective = mmuNormalizeEmail_(Session.getEffectiveUser().getEmail()); } catch (e2) { effective = ''; }
  if (!effective || active !== effective) {
    throw new Error('FORBIDDEN: Fungsi runner ini hanya dapat dijalankan oleh pemilik script di GAS IDE.');
  }
}

function setupDevSpreadsheetId(spreadsheetId) {
  mmuAssertIdeOwner_();
  return mmuConfigureSpreadsheetId_(spreadsheetId, 'DEV');
}

function setupDevSpreadsheetFromActive() {
  mmuAssertIdeOwner_();
  var activeSs = SpreadsheetApp.getActiveSpreadsheet();
  if (!activeSs) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'NO_ACTIVE_SPREADSHEET',
        message: 'Project ini standalone. Gunakan setupDevSpreadsheetId(id) atau isi MMU_SPREADSHEET_ID di Script Properties.'
      },
      requestId: mmuNewUuid_()
    };
  }
  return mmuConfigureSpreadsheetId_(activeSs.getId(), 'DEV');
}

function initStage1Database() {
  mmuAssertIdeOwner_();
  var res = initializeDatabase_({ maxStage: 1 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function initStage4Database() {
  mmuAssertIdeOwner_();
  var res = initializeDatabase_({ maxStage: 4 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function initStage5Database() {
  mmuAssertIdeOwner_();
  var res = initializeDatabase_({ maxStage: 5 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function initStage6Database() {
  mmuAssertIdeOwner_();
  var res = initializeDatabase_({ maxStage: 6 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function initStage7Database() {
  mmuAssertIdeOwner_();
  var res = initializeDatabase_({ maxStage: 7 });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function initStage6Triggers() {
  mmuAssertIdeOwner_();
  var res = setupStage6Triggers_();
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function setupDevDriveFolderId(folderId) {
  mmuAssertIdeOwner_();
  return mmuConfigureDriveFolderId_(folderId);
}

function seedStage1DummyData() {
  mmuAssertIdeOwner_();
  var res = seedStage1SyntheticData_();
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function checkStage1DatabaseHealth() {
  mmuAssertIdeOwner_();
  var res = databaseHealthCheck_({ maxStage: MMU_CONFIG.CURRENT_STAGE });
  Logger.log(JSON.stringify(res, null, 2));
  return res;
}

function runStage1GasSmokeTests() {
  mmuAssertIdeOwner_();
  var results = [];
  var assertTrue = function (name, cond, detail) {
    results.push({ name: name, passed: Boolean(cond), detail: detail || '' });
    if (!cond) {
      throw new Error('Test gagal [' + name + ']: ' + (detail || ''));
    }
  };

  var init1 = initializeDatabase_({ maxStage: 1 });
  assertTrue('initStage1_first_run', init1.ok === true, JSON.stringify(init1.error));

  var init2 = initializeDatabase_({ maxStage: 1 });
  assertTrue(
    'initStage1_idempotent',
    init2.ok === true && init2.data.created.length === 0,
    'Seharusnya tidak membuat ulang sheet pada run kedua'
  );

  var testUserId = mmuGenerateId_('TSTUSR');
  var inserted = mmuRepoInsert_('USERS', {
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

  var fetched = mmuRepoGetById_('USERS', testUserId);
  assertTrue('repo_getById_user', fetched !== null && fetched.full_name === 'Smoke Test User');

  var updated = mmuRepoUpdate_('USERS', testUserId, { full_name: 'Smoke Test User Updated' });
  assertTrue('repo_update_user', updated.full_name === 'Smoke Test User Updated');

  var dupBlocked = false;
  try {
    mmuRepoInsert_('USERS', { user_id: testUserId, full_name: 'Duplicate' });
  } catch (dupErr) {
    dupBlocked = String(dupErr.message).indexOf('DUPLICATE_ID') > -1;
  }
  assertTrue('repo_prevent_duplicate_id', dupBlocked);

  var deactivated = mmuRepoSoftDeactivate_('USERS', testUserId, 'SMOKE_TEST');
  assertTrue('repo_soft_deactivate', deactivated.active === false);

  var health = databaseHealthCheck_({ maxStage: 1 });
  assertTrue('database_health_check', health.ok === true, JSON.stringify(health.data));

  Logger.log('Stage 1 GAS Smoke Tests PASSED: ' + JSON.stringify(results, null, 2));
  return { ok: true, tests: results };
}
