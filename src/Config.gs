/**
 * MMU — Stage 1 Configuration & Utility Helpers.
 * Tidak menyimpan Spreadsheet ID, Drive ID, atau token secara hardcoded.
 */

var MMU_CONFIG = {
  APP_NAME: 'MMU — Maintenance Monitoring Update',
  CURRENT_STAGE: 1,
  SCHEMA_VERSION: '1.0.0',
  TIMEZONE: 'Asia/Jakarta',
  PROPERTY_KEYS: {
    ENV: 'MMU_ENV',
    SPREADSHEET_ID: 'MMU_SPREADSHEET_ID',
    SCHEMA_VERSION: 'MMU_SCHEMA_VERSION'
  }
};

/**
 * Menghasilkan request/correlation ID unik.
 * @return {string}
 */
function mmuNewUuid() {
  if (typeof Utilities !== 'undefined' && Utilities.getUuid) {
    return Utilities.getUuid();
  }
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'uuid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * Menghasilkan business ID stabil dengan prefix tertentu (bukan nomor baris).
 * @param {string} prefix
 * @return {string}
 */
function mmuGenerateId(prefix) {
  var cleanPrefix = String(prefix || 'REC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  var compactUuid = mmuNewUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
  return cleanPrefix + '_' + compactUuid;
}

/**
 * Mengembalikan timestamp ISO saat ini dalam zona waktu Asia/Jakarta (+07:00).
 * @param {Date=} dateInput
 * @return {string}
 */
function mmuFormatWibIso(dateInput) {
  var d = dateInput instanceof Date ? dateInput : new Date();
  if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
    return Utilities.formatDate(d, MMU_CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  var wibMs = d.getTime() + 7 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().replace('Z', '+07:00');
}

/**
 * Membaca Spreadsheet ID dari Apps Script Script Properties.
 * @param {Object=} propertiesOverride
 * @return {string}
 */
function mmuGetSpreadsheetId(propertiesOverride) {
  var props = propertiesOverride || (
    typeof PropertiesService !== 'undefined'
      ? PropertiesService.getScriptProperties()
      : null
  );
  if (!props || typeof props.getProperty !== 'function') {
    throw new Error('PropertiesService tidak tersedia untuk membaca MMU_SPREADSHEET_ID.');
  }
  var spreadsheetId = props.getProperty(MMU_CONFIG.PROPERTY_KEYS.SPREADSHEET_ID);
  if (!spreadsheetId || !String(spreadsheetId).trim()) {
    throw new Error(
      'Script Property MMU_SPREADSHEET_ID belum dikonfigurasi. Jalankan setupDevSpreadsheetId(spreadsheetId) atau isi di Project Settings.'
    );
  }
  return String(spreadsheetId).trim();
}

/**
 * Menyimpan Spreadsheet ID ke Apps Script Script Properties (internal setup).
 * @param {string} spreadsheetId
 * @param {string=} envName
 * @param {Object=} propertiesOverride
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function mmuConfigureSpreadsheetId(spreadsheetId, envName, propertiesOverride) {
  var requestId = mmuNewUuid();
  try {
    var trimmed = String(spreadsheetId || '').trim();
    if (!trimmed || trimmed.length < 10 || /\s/.test(trimmed)) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_SPREADSHEET_ID', message: 'Spreadsheet ID tidak valid.' },
        requestId: requestId
      };
    }

    var props = propertiesOverride || PropertiesService.getScriptProperties();
    props.setProperty(MMU_CONFIG.PROPERTY_KEYS.SPREADSHEET_ID, trimmed);
    if (envName) {
      props.setProperty(MMU_CONFIG.PROPERTY_KEYS.ENV, String(envName).trim().toUpperCase());
    }

    return {
      ok: true,
      data: {
        configured: true,
        env: props.getProperty(MMU_CONFIG.PROPERTY_KEYS.ENV) || 'DEV'
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'CONFIG_ERROR', message: err.message || 'Gagal menyimpan konfigurasi Spreadsheet ID.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_CONFIG: MMU_CONFIG,
    mmuNewUuid: mmuNewUuid,
    mmuGenerateId: mmuGenerateId,
    mmuFormatWibIso: mmuFormatWibIso,
    mmuGetSpreadsheetId: mmuGetSpreadsheetId,
    mmuConfigureSpreadsheetId: mmuConfigureSpreadsheetId
  };
}
