/**
 * MMU — Database Initializer, Schema Versioning, & Health Check (Stage 1).
 * Hanya menginisialisasi tabel sampai stage aktif (Stage 1 = 6 tabel inti).
 * Migrasi bersifat idempotent dan tidak pernah menghapus/menimpa data user yang sudah ada.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgMig = require('./Config.gs');
  var _regMig = require('./SchemaRegistry.gs');
  var _dbMig = require('./DatabaseService.gs');
  var MMU_CONFIG = _cfgMig.MMU_CONFIG;
  var mmuNewUuid_ = _cfgMig.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgMig.mmuFormatWibIso;
  var mmuGetTablesForStage_ = _regMig.mmuGetTablesForStage;
  var mmuGetFutureTablesAfterStage_ = _regMig.mmuGetFutureTablesAfterStage;
  var mmuOpenSpreadsheet_ = _dbMig.mmuOpenSpreadsheet;
  var mmuWithWriteLock_ = _dbMig.mmuWithWriteLock;
  var mmuReadSheetMatrix_ = _dbMig.mmuReadSheetMatrix;
  var mmuRepoUpsertSetting_ = _dbMig.mmuRepoUpsertSetting;
}

/**
 * Membandingkan header sheet yang ada dengan definisi skema target.
 * @param {Array<string>} existingHeaders
 * @param {Array<string>} expectedHeaders
 * @return {{ status: string, missingTrailing: Array<string>, mismatchedColumns: Array<Object> }}
 */
function mmuInspectHeaders_(existingHeaders, expectedHeaders) {
  if (!existingHeaders || existingHeaders.length === 0) {
    return { status: 'EMPTY', missingTrailing: expectedHeaders.slice(), mismatchedColumns: [] };
  }

  var mismatches = [];
  var minLen = Math.min(existingHeaders.length, expectedHeaders.length);
  for (var i = 0; i < minLen; i++) {
    if (existingHeaders[i] !== expectedHeaders[i]) {
      mismatches.push({
        index: i,
        expected: expectedHeaders[i],
        actual: existingHeaders[i]
      });
    }
  }

  if (mismatches.length > 0) {
    return { status: 'MISMATCH', missingTrailing: [], mismatchedColumns: mismatches };
  }

  if (existingHeaders.length < expectedHeaders.length) {
    return {
      status: 'MISSING_TRAILING',
      missingTrailing: expectedHeaders.slice(existingHeaders.length),
      mismatchedColumns: []
    };
  }

  return { status: 'MATCH', missingTrailing: [], mismatchedColumns: [] };
}

/**
 * Menginisialisasi skema database secara idempotent sampai stage yang diminta (default Stage 1).
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function initializeDatabase_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  var targetStage = opts.maxStage !== undefined ? Number(opts.maxStage) : MMU_CONFIG.CURRENT_STAGE;

  try {
    var result = mmuWithWriteLock_(function () {
      var ss = mmuOpenSpreadsheet_(opts);
      var allowedTables = mmuGetTablesForStage_(targetStage);
      var futureTables = mmuGetFutureTablesAfterStage_(targetStage).map(function (t) { return t.name; });

      var created = [];
      var unchanged = [];
      var migrated = [];
      var errors = [];

      for (var i = 0; i < allowedTables.length; i++) {
        var def = allowedTables[i];
        var sheet = ss.getSheetByName(def.name);

        if (!sheet) {
          sheet = ss.insertSheet(def.name);
          sheet.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
          if (typeof sheet.setFrozenRows === 'function') {
            sheet.setFrozenRows(1);
          }
          created.push(def.name);
          continue;
        }

        var matrix = mmuReadSheetMatrix_(sheet);
        if (matrix.headers.length === 0 && sheet.getLastRow() === 0) {
          sheet.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
          if (typeof sheet.setFrozenRows === 'function') {
            sheet.setFrozenRows(1);
          }
          migrated.push({ table: def.name, action: 'WROTE_EMPTY_HEADER' });
          continue;
        }

        var inspection = mmuInspectHeaders_(matrix.headers, def.headers);
        if (inspection.status === 'MATCH') {
          unchanged.push(def.name);
        } else if (inspection.status === 'MISSING_TRAILING') {
          var startCol = matrix.headers.length + 1;
          sheet.getRange(1, startCol, 1, inspection.missingTrailing.length)
            .setValues([inspection.missingTrailing]);
          migrated.push({
            table: def.name,
            action: 'APPENDED_COLUMNS',
            columns: inspection.missingTrailing
          });
        } else {
          errors.push({
            table: def.name,
            code: 'HEADER_MISMATCH',
            details: inspection.mismatchedColumns
          });
        }
      }

      if (errors.length === 0) {
        var repoOpts = {
          spreadsheet: ss,
          lock: { waitLock: function () {}, releaseLock: function () {} }
        };
        mmuRepoUpsertSetting_(
          'schema_version',
          MMU_CONFIG.SCHEMA_VERSION,
          'Versi skema database Google Sheets MMU',
          'SYSTEM_MIGRATION',
          repoOpts
        );
        mmuRepoUpsertSetting_(
          'active_stage',
          String(targetStage),
          'Stage implementasi aktif untuk inisialisasi tabel',
          'SYSTEM_MIGRATION',
          repoOpts
        );
        mmuRepoUpsertSetting_(
          'timezone',
          MMU_CONFIG.TIMEZONE,
          'Zona waktu standar aplikasi MMU',
          'SYSTEM_MIGRATION',
          repoOpts
        );

        var props = opts.properties || (
          typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties() : null
        );
        if (props && typeof props.setProperty === 'function') {
          props.setProperty(MMU_CONFIG.PROPERTY_KEYS.SCHEMA_VERSION, MMU_CONFIG.SCHEMA_VERSION);
        }
      }

      return {
        schemaVersion: MMU_CONFIG.SCHEMA_VERSION,
        stage: targetStage,
        initializedAt: mmuFormatWibIso_(),
        created: created,
        unchanged: unchanged,
        migrated: migrated,
        futureTablesDeferred: futureTables,
        errors: errors
      };
    }, opts);

    if (result.errors.length > 0) {
      return {
        ok: false,
        data: result,
        error: {
          code: 'MIGRATION_HEADER_MISMATCH',
          message: 'Terdapat ketidakcocokan header pada sheet yang sudah ada. Data tidak diubah.'
        },
        requestId: requestId
      };
    }

    return {
      ok: true,
      data: result,
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'INIT_DATABASE_FAILED',
        message: err.message || 'Gagal menginisialisasi database.'
      },
      requestId: requestId
    };
  }
}

/**
 * Memeriksa kesehatan struktur database, kelengkapan sheet, header, duplikat ID, dan baris rusak.
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function databaseHealthCheck_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  var targetStage = opts.maxStage !== undefined ? Number(opts.maxStage) : MMU_CONFIG.CURRENT_STAGE;

  try {
    var ss = mmuOpenSpreadsheet_(opts);
    var expectedTables = mmuGetTablesForStage_(targetStage);
    var futureTables = mmuGetFutureTablesAfterStage_(targetStage);

    var missingTables = [];
    var headerMismatches = [];
    var dataIssues = [];
    var tableSummary = [];

    for (var i = 0; i < expectedTables.length; i++) {
      var def = expectedTables[i];
      var sheet = ss.getSheetByName(def.name);
      if (!sheet) {
        missingTables.push(def.name);
        continue;
      }

      var matrix = mmuReadSheetMatrix_(sheet);
      var inspection = mmuInspectHeaders_(matrix.headers, def.headers);
      if (inspection.status !== 'MATCH') {
        headerMismatches.push({
          table: def.name,
          status: inspection.status,
          details: inspection
        });
      }

      var pkIdx = matrix.headers.indexOf(def.primaryKey);
      var seenIds = {};
      var validRowCount = 0;

      for (var r = 0; r < matrix.rows.length; r++) {
        var row = matrix.rows[r];
        var isRowBlank = row.every(function (cell) {
          return cell === '' || cell === null || cell === undefined;
        });
        if (isRowBlank) {
          continue;
        }

        if (pkIdx === -1) {
          continue;
        }

        var rawId = row[pkIdx];
        var pkVal = rawId === null || rawId === undefined ? '' : String(rawId).trim();
        if (!pkVal) {
          dataIssues.push({
            table: def.name,
            sheetRow: r + 2,
            issue: 'MISSING_PRIMARY_KEY'
          });
          continue;
        }

        if (seenIds[pkVal]) {
          dataIssues.push({
            table: def.name,
            sheetRow: r + 2,
            id: pkVal,
            issue: 'DUPLICATE_PRIMARY_KEY'
          });
        } else {
          seenIds[pkVal] = true;
          validRowCount++;
        }
      }

      tableSummary.push({
        table: def.name,
        headerCount: matrix.headers.length,
        validRows: validRowCount
      });
    }

    var prematureTablesFound = [];
    for (var j = 0; j < futureTables.length; j++) {
      if (ss.getSheetByName(futureTables[j].name)) {
        prematureTablesFound.push(futureTables[j].name);
      }
    }

    var healthy =
      missingTables.length === 0 &&
      headerMismatches.length === 0 &&
      dataIssues.length === 0 &&
      prematureTablesFound.length === 0;

    return {
      ok: healthy,
      data: {
        healthy: healthy,
        stage: targetStage,
        schemaVersion: MMU_CONFIG.SCHEMA_VERSION,
        checkedAt: mmuFormatWibIso_(),
        tableSummary: tableSummary,
        missingTables: missingTables,
        headerMismatches: headerMismatches,
        prematureTablesFound: prematureTablesFound,
        futureTablesRegisteredCount: futureTables.length,
        dataIssues: dataIssues
      },
      error: healthy ? null : {
        code: 'DATABASE_HEALTH_ISSUES',
        message: 'Ditemukan masalah struktur atau integritas data pada database.'
      },
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'HEALTH_CHECK_FAILED',
        message: err.message || 'Gagal menjalankan pemeriksaan kesehatan database.'
      },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuInspectHeaders: mmuInspectHeaders_,
    initializeDatabase: initializeDatabase_,
    databaseHealthCheck: databaseHealthCheck_
  };
}
