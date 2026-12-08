/**
 * MMU — Repository & Batch Google Sheets Data Access Layer (Stage 1).
 * Mapping record selalu berbasis nama header (bukan indeks kolom hardcoded).
 * Menggunakan LockService untuk operasi tulis agar aman dari race condition.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgDb = require('./Config.gs');
  var _regDb = require('./SchemaRegistry.gs');
  var mmuGetSpreadsheetId_ = _cfgDb.mmuGetSpreadsheetId;
  var mmuGenerateId_ = _cfgDb.mmuGenerateId;
  var mmuFormatWibIso_ = _cfgDb.mmuFormatWibIso;
  var mmuGetTableDefinition_ = _regDb.mmuGetTableDefinition;
}

/**
 * Membuka instance Google Spreadsheet target berdasarkan Script Properties.
 * @param {Object=} options
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function mmuOpenSpreadsheet_(options) {
  var opts = options || {};
  if (opts.spreadsheet) {
    return opts.spreadsheet;
  }
  var spreadsheetId = opts.spreadsheetId || mmuGetSpreadsheetId_(opts.properties);
  return SpreadsheetApp.openById(spreadsheetId);
}

/**
 * Menjalankan callback di dalam Script Lock jika tersedia.
 * @param {Function} fn
 * @param {Object=} options
 * @return {*}
 */
function mmuWithWriteLock_(fn, options) {
  var opts = options || {};
  var lock = opts.lock || (
    typeof LockService !== 'undefined' ? LockService.getScriptLock() : null
  );
  if (!lock) {
    return fn();
  }
  var timeoutMs = opts.lockTimeoutMs || 15000;
  lock.waitLock(timeoutMs);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menormalisasi nilai sel yang dibaca dari Google Sheets.
 * @param {*} value
 * @return {*}
 */
function mmuNormalizeCellRead_(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return mmuFormatWibIso_(value);
  }
  return value;
}

/**
 * Menormalisasi nilai sebelum ditulis ke Google Sheets.
 * @param {*} value
 * @return {*}
 */
function mmuNormalizeCellWrite_(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return mmuFormatWibIso_(value);
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return value;
}

/**
 * Membaca header dan seluruh baris mentah sebuah sheet secara batch.
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {{ headers: Array<string>, rows: Array<Array<*>> }}
 */
function mmuReadSheetMatrix_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    return { headers: [], rows: [] };
  }
  var matrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = matrix[0].map(function (h) { return String(h || '').trim(); });
  var rows = matrix.slice(1);
  return { headers: headers, rows: rows };
}

/**
 * Membuat peta { headerName: columnIndex } dan memvalidasi kelengkapan header.
 * @param {Array<string>} sheetHeaders
 * @param {Object} tableDef
 * @return {Object<string, number>}
 */
function mmuBuildHeaderIndexMap_(sheetHeaders, tableDef) {
  var map = {};
  for (var i = 0; i < sheetHeaders.length; i++) {
    var colName = String(sheetHeaders[i] || '').trim();
    if (colName && map[colName] === undefined) {
      map[colName] = i;
    }
  }
  for (var j = 0; j < tableDef.headers.length; j++) {
    var expected = tableDef.headers[j];
    if (map[expected] === undefined) {
      throw new Error(
        'Header kolom "' + expected + '" tidak ditemukan di sheet ' + tableDef.name
      );
    }
  }
  return map;
}

/**
 * Mengonversi 1 baris matrix menjadi objek berdasarkan header sheet.
 * @param {Array<*>} row
 * @param {Array<string>} sheetHeaders
 * @return {{ record: Object, isEmpty: boolean }}
 */
function mmuRowToObject_(row, sheetHeaders) {
  var obj = {};
  var hasNonEmpty = false;
  for (var i = 0; i < sheetHeaders.length; i++) {
    var header = sheetHeaders[i];
    if (!header) {
      continue;
    }
    var raw = i < row.length ? row[i] : '';
    var normalized = mmuNormalizeCellRead_(raw);
    if (normalized !== '') {
      hasNonEmpty = true;
    }
    obj[header] = normalized;
  }
  return { record: obj, isEmpty: !hasNonEmpty };
}

/**
 * Mengonversi objek menjadi array baris sesuai urutan header sheet aktif.
 * @param {Object} record
 * @param {Array<string>} sheetHeaders
 * @return {Array<*>}
 */
function mmuObjectToRow_(record, sheetHeaders) {
  return sheetHeaders.map(function (header) {
    if (!header) {
      return '';
    }
    return mmuNormalizeCellWrite_(record[header]);
  });
}

/**
 * Mengambil sheet tabel yang wajib sudah diinisialisasi.
 * @param {Object} spreadsheet
 * @param {string} tableName
 * @return {{ sheet: Object, tableDef: Object }}
 */
function mmuRequireSheet_(spreadsheet, tableName) {
  var tableDef = mmuGetTableDefinition_(tableName);
  var sheet = spreadsheet.getSheetByName(tableDef.name);
  if (!sheet) {
    throw new Error('Sheet "' + tableDef.name + '" belum ada. Jalankan initializeDatabase_() terlebih dahulu.');
  }
  return { sheet: sheet, tableDef: tableDef };
}

/**
 * Membaca seluruh record valid pada sebuah tabel.
 * Baris kosong dilewati; baris tanpa primary key diabaikan dari hasil normal dan ditandai di warnings jika diminta.
 * @param {string} tableName
 * @param {Object=} options
 * @return {Array<Object>}
 */
function mmuRepoReadAll_(tableName, options) {
  var ss = mmuOpenSpreadsheet_(options);
  var ref = mmuRequireSheet_(ss, tableName);
  var matrix = mmuReadSheetMatrix_(ref.sheet);
  if (matrix.headers.length === 0) {
    throw new Error('Sheet "' + tableName + '" kosong tanpa baris header.');
  }
  mmuBuildHeaderIndexMap_(matrix.headers, ref.tableDef);

  var records = [];
  var pk = ref.tableDef.primaryKey;
  for (var r = 0; r < matrix.rows.length; r++) {
    var parsed = mmuRowToObject_(matrix.rows[r], matrix.headers);
    if (parsed.isEmpty) {
      continue;
    }
    var pkVal = String(parsed.record[pk] || '').trim();
    if (!pkVal) {
      // Baris rusak tanpa ID tidak menghentikan pembacaan seluruh tabel.
      continue;
    }
    records.push(parsed.record);
  }
  return records;
}

/**
 * Mencari 1 record berdasarkan ID (primary key).
 * @param {string} tableName
 * @param {string} id
 * @param {Object=} options
 * @return {Object|null}
 */
function mmuRepoGetById_(tableName, id, options) {
  var targetId = String(id || '').trim();
  if (!targetId) {
    return null;
  }
  var tableDef = mmuGetTableDefinition_(tableName);
  var pk = tableDef.primaryKey;
  var rows = mmuRepoReadAll_(tableName, options);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][pk]) === targetId) {
      return rows[i];
    }
  }
  return null;
}

/**
 * Mengembalikan daftar record dengan filter fungsi atau object { field: value }.
 * @param {string} tableName
 * @param {(Function|Object)=} filter
 * @param {Object=} options
 * @return {Array<Object>}
 */
function mmuRepoList_(tableName, filter, options) {
  var rows = mmuRepoReadAll_(tableName, options);
  if (!filter) {
    return rows;
  }
  if (typeof filter === 'function') {
    return rows.filter(filter);
  }
  var keys = Object.keys(filter);
  return rows.filter(function (row) {
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (row[k] !== filter[k]) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Menyisipkan record baru secara atomik dengan pengecekan duplikat ID.
 * @param {string} tableName
 * @param {Object} recordInput
 * @param {Object=} options
 * @return {Object}
 */
function mmuRepoInsert_(tableName, recordInput, options) {
  if (!recordInput || typeof recordInput !== 'object' || Array.isArray(recordInput)) {
    throw new Error('Record input untuk insert harus berupa objek.');
  }

  return mmuWithWriteLock_(function () {
    var ss = mmuOpenSpreadsheet_(options);
    var ref = mmuRequireSheet_(ss, tableName);
    var matrix = mmuReadSheetMatrix_(ref.sheet);
    var headerMap = mmuBuildHeaderIndexMap_(matrix.headers, ref.tableDef);
    var pk = ref.tableDef.primaryKey;

    var record = Object.assign({}, recordInput);
    var suppliedId = record[pk] !== undefined && record[pk] !== null ? String(record[pk]).trim() : '';
    var finalId = suppliedId || mmuGenerateId_(ref.tableDef.idPrefix);
    record[pk] = finalId;

    var pkIdx = headerMap[pk];
    for (var r = 0; r < matrix.rows.length; r++) {
      var existingId = String(mmuNormalizeCellRead_(matrix.rows[r][pkIdx]) || '').trim();
      if (existingId && existingId === finalId) {
        throw new Error('DUPLICATE_ID: ID "' + finalId + '" sudah ada di tabel ' + tableName);
      }
    }

    var nowIso = mmuFormatWibIso_();
    if (headerMap.created_at !== undefined && !record.created_at) {
      record.created_at = nowIso;
    }
    if (headerMap.updated_at !== undefined && !record.updated_at) {
      record.updated_at = nowIso;
    }

    var rowValues = mmuObjectToRow_(record, matrix.headers);
    var nextRow = ref.sheet.getLastRow() + 1;
    ref.sheet.getRange(nextRow, 1, 1, matrix.headers.length).setValues([rowValues]);

    return mmuRowToObject_(rowValues, matrix.headers).record;
  }, options);
}

/**
 * Memperbarui record berdasarkan ID menggunakan batch write dan Script Lock.
 * @param {string} tableName
 * @param {string} id
 * @param {Object} patch
 * @param {Object=} options
 * @return {Object}
 */
function mmuRepoUpdate_(tableName, id, patch, options) {
  var targetId = String(id || '').trim();
  if (!targetId) {
    throw new Error('ID record wajib diisi untuk update.');
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Patch untuk update harus berupa objek.');
  }

  return mmuWithWriteLock_(function () {
    var ss = mmuOpenSpreadsheet_(options);
    var ref = mmuRequireSheet_(ss, tableName);
    var matrix = mmuReadSheetMatrix_(ref.sheet);
    var headerMap = mmuBuildHeaderIndexMap_(matrix.headers, ref.tableDef);
    var pk = ref.tableDef.primaryKey;
    var pkIdx = headerMap[pk];

    if (patch[pk] !== undefined && String(patch[pk]).trim() !== targetId) {
      throw new Error('Primary key "' + pk + '" tidak boleh diubah melalui update.');
    }

    var foundRowOffset = -1;
    var currentObj = null;
    for (var r = 0; r < matrix.rows.length; r++) {
      var existingId = String(mmuNormalizeCellRead_(matrix.rows[r][pkIdx]) || '').trim();
      if (existingId === targetId) {
        foundRowOffset = r;
        currentObj = mmuRowToObject_(matrix.rows[r], matrix.headers).record;
        break;
      }
    }

    if (foundRowOffset === -1) {
      throw new Error('NOT_FOUND: Record "' + targetId + '" tidak ditemukan di tabel ' + tableName);
    }

    var updated = Object.assign({}, currentObj);
    var patchKeys = Object.keys(patch);
    for (var i = 0; i < patchKeys.length; i++) {
      var key = patchKeys[i];
      if (key === pk) {
        continue;
      }
      if (headerMap[key] !== undefined) {
        updated[key] = patch[key];
      }
    }

    if (headerMap.updated_at !== undefined && patch.updated_at === undefined) {
      updated.updated_at = mmuFormatWibIso_();
    }

    var rowValues = mmuObjectToRow_(updated, matrix.headers);
    var sheetRowNumber = foundRowOffset + 2;
    ref.sheet.getRange(sheetRowNumber, 1, 1, matrix.headers.length).setValues([rowValues]);

    return mmuRowToObject_(rowValues, matrix.headers).record;
  }, options);
}

/**
 * Menonaktifkan record secara soft-delete sesuai aturan tabel (tidak menghapus baris historis).
 * @param {string} tableName
 * @param {string} id
 * @param {string=} actorUserId
 * @param {string=} reason
 * @param {Object=} options
 * @return {Object}
 */
function mmuRepoSoftDeactivate_(tableName, id, actorUserId, reason, options) {
  var tableDef = mmuGetTableDefinition_(tableName);
  if (!tableDef.softDelete) {
    throw new Error('Tabel "' + tableName + '" bersifat append-only / tidak mendukung softDeactivate.');
  }

  var patch = {};
  patch[tableDef.softDelete.field] = tableDef.softDelete.inactiveValue;
  if (tableDef.headers.indexOf('updated_by') > -1 && actorUserId) {
    patch.updated_by = actorUserId;
  }
  if (tableDef.headers.indexOf('cancel_reason') > -1 && reason) {
    patch.cancel_reason = reason;
  }

  return mmuRepoUpdate_(tableName, id, patch, options);
}

/**
 * Melakukan upsert idempotent pada tabel APP_SETTINGS berdasarkan setting_key.
 * @param {string} settingKey
 * @param {*} settingValue
 * @param {string=} description
 * @param {string=} actorUserId
 * @param {Object=} options
 * @return {Object}
 */
function mmuRepoUpsertSetting_(settingKey, settingValue, description, actorUserId, options) {
  var key = String(settingKey || '').trim();
  if (!key) {
    throw new Error('setting_key wajib diisi.');
  }
  var existing = mmuRepoGetById_('APP_SETTINGS', key, options);
  var nowIso = mmuFormatWibIso_();
  var actor = actorUserId || 'SYSTEM';

  if (existing) {
    return mmuRepoUpdate_('APP_SETTINGS', key, {
      setting_value: String(settingValue),
      description: description !== undefined ? description : existing.description,
      updated_by: actor,
      updated_at: nowIso
    }, options);
  }

  return mmuRepoInsert_('APP_SETTINGS', {
    setting_key: key,
    setting_value: String(settingValue),
    description: description || '',
    updated_by: actor,
    updated_at: nowIso
  }, options);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuOpenSpreadsheet: mmuOpenSpreadsheet_,
    mmuWithWriteLock: mmuWithWriteLock_,
    mmuReadSheetMatrix: mmuReadSheetMatrix_,
    mmuBuildHeaderIndexMap: mmuBuildHeaderIndexMap_,
    mmuRepoReadAll: mmuRepoReadAll_,
    mmuRepoGetById: mmuRepoGetById_,
    mmuRepoList: mmuRepoList_,
    mmuRepoInsert: mmuRepoInsert_,
    mmuRepoUpdate: mmuRepoUpdate_,
    mmuRepoSoftDeactivate: mmuRepoSoftDeactivate_,
    mmuRepoUpsertSetting: mmuRepoUpsertSetting_
  };
}
