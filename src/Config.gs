/**
 * MMU — Configuration & Utility Helpers (Stage 1 & Stage 2).
 * Tidak menyimpan Spreadsheet ID, Drive ID, pepper, atau token secara hardcoded.
 */

var MMU_CONFIG = {
  APP_NAME: 'MMU — Maintenance Monitoring Update',
  CURRENT_STAGE: 7,
  SCHEMA_VERSION: '1.4.0',
  TIMEZONE: 'Asia/Jakarta',
  PROPERTY_KEYS: {
    ENV: 'MMU_ENV',
    SPREADSHEET_ID: 'MMU_SPREADSHEET_ID',
    SCHEMA_VERSION: 'MMU_SCHEMA_VERSION',
    AUTH_PEPPER: 'MMU_AUTH_PEPPER',
    AUTH_MODE: 'MMU_AUTH_MODE',
    DRIVE_EVIDENCE_FOLDER_ID: 'MMU_DRIVE_EVIDENCE_FOLDER_ID',
    TELEGRAM_BOT_TOKEN: 'MMU_TELEGRAM_BOT_TOKEN',
    TELEGRAM_TEST_MODE: 'MMU_TELEGRAM_TEST_MODE',
    TELEGRAM_TEST_CHAT_ID: 'MMU_TELEGRAM_TEST_CHAT_ID',
    TELEGRAM_LAST_UPDATE_ID: 'MMU_TELEGRAM_LAST_UPDATE_ID',
    WEBAPP_URL: 'MMU_WEBAPP_URL'
  },
  TELEGRAM: {
    PAIRING_TTL_SECONDS: 600,
    PAIRING_COOLDOWN_SECONDS: 60,
    MAX_QUEUE_ATTEMPTS: 5,
    DEFAULT_WINDOW_START_HOUR: 7,
    DEFAULT_WINDOW_END_HOUR: 19
  },
  DRIVE: {
    MAX_EVIDENCE_BYTES: 5 * 1024 * 1024,
    ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
  },
  AUTH: {
    MODE: 'EMAIL_OTP',
    OTP_LENGTH: 6,
    OTP_TTL_SECONDS: 600,
    OTP_COOLDOWN_SECONDS: 60,
    OTP_MAX_PER_HOUR: 5,
    OTP_MAX_VERIFY_ATTEMPTS: 5,
    SESSION_TTL_SECONDS: 21600 // Batas maksimum CacheService GAS = 6 jam (21600 detik)
  }
};

/**
 * Menghasilkan request/correlation ID unik.
 * @return {string}
 */
function mmuNewUuid_() {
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
function mmuGenerateId_(prefix) {
  var cleanPrefix = String(prefix || 'REC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  var compactUuid = mmuNewUuid_().replace(/-/g, '').slice(0, 12).toUpperCase();
  return cleanPrefix + '_' + compactUuid;
}

/**
 * Mengembalikan timestamp ISO saat ini dalam zona waktu Asia/Jakarta (+07:00).
 * @param {Date=} dateInput
 * @return {string}
 */
function mmuFormatWibIso_(dateInput) {
  var d = dateInput instanceof Date ? dateInput : new Date();
  if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
    return Utilities.formatDate(d, MMU_CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  var wibMs = d.getTime() + 7 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().replace('Z', '+07:00');
}

/**
 * Menghitung hash SHA-256 dalam format hex lowercase.
 * @param {string} input
 * @return {string}
 */
function mmuSha256Hex_(input) {
  var str = String(input || '');
  if (typeof Utilities !== 'undefined' && Utilities.computeDigest) {
    var digest = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      str,
      Utilities.Charset.UTF_8
    );
    return digest.map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    }).join('');
  }
  var nodeCrypto = require('node:crypto');
  return nodeCrypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

/**
 * Perbandingan string konstan-waktu sederhana untuk hash.
 * @param {string} a
 * @param {string} b
 * @return {boolean}
 */
function mmuConstantTimeEqual_(a, b) {
  var s1 = String(a || '');
  var s2 = String(b || '');
  if (s1.length !== s2.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Menormalisasi boolean dari Google Sheets (boolean, 'TRUE', 'true', 1).
 * @param {*} value
 * @return {boolean}
 */
function mmuNormalizeBoolean_(value) {
  if (value === true || value === 1) {
    return true;
  }
  if (typeof value === 'string') {
    var norm = value.trim().toLowerCase();
    return norm === 'true' || norm === '1' || norm === 'yes';
  }
  return false;
}

/**
 * Menormalisasi format email.
 * @param {string} email
 * @return {string}
 */
function mmuNormalizeEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

/**
 * Membaca Spreadsheet ID dari Apps Script Script Properties.
 * @param {Object=} propertiesOverride
 * @return {string}
 */
function mmuGetSpreadsheetId_(propertiesOverride) {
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
 * Membaca Drive Evidence Folder ID dari Script Properties.
 * @param {Object=} propertiesOverride
 * @return {string}
 */
function mmuGetDriveEvidenceFolderId_(propertiesOverride) {
  var props = propertiesOverride || (
    typeof PropertiesService !== 'undefined'
      ? PropertiesService.getScriptProperties()
      : null
  );
  if (!props || typeof props.getProperty !== 'function') {
    throw new Error('PropertiesService tidak tersedia untuk MMU_DRIVE_EVIDENCE_FOLDER_ID.');
  }
  var folderId = props.getProperty(MMU_CONFIG.PROPERTY_KEYS.DRIVE_EVIDENCE_FOLDER_ID);
  if (!folderId || !String(folderId).trim()) {
    throw new Error(
      'Script Property MMU_DRIVE_EVIDENCE_FOLDER_ID belum dikonfigurasi. Jalankan setupDevDriveFolderId(folderId) atau isi di Project Settings.'
    );
  }
  return String(folderId).trim();
}

/**
 * Menyimpan Drive Evidence Folder ID ke Script Properties.
 * @param {string} folderId
 * @param {Object=} propertiesOverride
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function mmuConfigureDriveFolderId_(folderId, propertiesOverride) {
  var requestId = mmuNewUuid_();
  try {
    var trimmed = String(folderId || '').trim();
    if (!trimmed || trimmed.length < 10 || /\s/.test(trimmed)) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_FOLDER_ID', message: 'Drive Folder ID tidak valid.' },
        requestId: requestId
      };
    }
    var props = propertiesOverride || PropertiesService.getScriptProperties();
    props.setProperty(MMU_CONFIG.PROPERTY_KEYS.DRIVE_EVIDENCE_FOLDER_ID, trimmed);
    return { ok: true, data: { configured: true }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'CONFIG_ERROR', message: err.message || 'Gagal menyimpan Drive Folder ID.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil atau membuat auth pepper rahasia di Script Properties.
 * @param {Object=} propertiesOverride
 * @return {string}
 */
function mmuGetOrCreateAuthPepper_(propertiesOverride) {
  var props = propertiesOverride || (
    typeof PropertiesService !== 'undefined'
      ? PropertiesService.getScriptProperties()
      : null
  );
  if (!props || typeof props.getProperty !== 'function') {
    throw new Error('PropertiesService tidak tersedia untuk MMU_AUTH_PEPPER.');
  }
  var pepper = props.getProperty(MMU_CONFIG.PROPERTY_KEYS.AUTH_PEPPER);
  if (!pepper) {
    pepper = mmuNewUuid_() + '-' + mmuNewUuid_();
    props.setProperty(MMU_CONFIG.PROPERTY_KEYS.AUTH_PEPPER, pepper);
  }
  return pepper;
}

/**
 * Menyimpan Spreadsheet ID ke Apps Script Script Properties (internal setup).
 * @param {string} spreadsheetId
 * @param {string=} envName
 * @param {Object=} propertiesOverride
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function mmuConfigureSpreadsheetId_(spreadsheetId, envName, propertiesOverride) {
  var requestId = mmuNewUuid_();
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
    mmuNewUuid: mmuNewUuid_,
    mmuGenerateId: mmuGenerateId_,
    mmuFormatWibIso: mmuFormatWibIso_,
    mmuSha256Hex: mmuSha256Hex_,
    mmuConstantTimeEqual: mmuConstantTimeEqual_,
    mmuNormalizeBoolean: mmuNormalizeBoolean_,
    mmuNormalizeEmail: mmuNormalizeEmail_,
    mmuGetSpreadsheetId: mmuGetSpreadsheetId_,
    mmuGetDriveEvidenceFolderId: mmuGetDriveEvidenceFolderId_,
    mmuConfigureDriveFolderId: mmuConfigureDriveFolderId_,
    mmuGetOrCreateAuthPepper: mmuGetOrCreateAuthPepper_,
    mmuConfigureSpreadsheetId: mmuConfigureSpreadsheetId_
  };
}
