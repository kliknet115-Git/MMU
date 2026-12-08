/**
 * MMU — Telegram Bot API Integration & User Pairing Service (Stage 6).
 * Menggunakan mode polling (getUpdates), bukan webhook.
 * Token bot hanya dibaca dari Script Properties dan tidak pernah dikirim ke browser/log.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgTg = require('./Config.gs');
  var _dbTg = require('./DatabaseService.gs');
  var _authzTg = require('./AuthorizationService.gs');
  var MMU_CONFIG = _cfgTg.MMU_CONFIG;
  var mmuNewUuid_ = _cfgTg.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgTg.mmuFormatWibIso;
  var mmuSha256Hex_ = _cfgTg.mmuSha256Hex;
  var mmuConstantTimeEqual_ = _cfgTg.mmuConstantTimeEqual;
  var mmuNormalizeBoolean_ = _cfgTg.mmuNormalizeBoolean;
  var mmuGetOrCreateAuthPepper_ = _cfgTg.mmuGetOrCreateAuthPepper;
  var mmuRepoReadAll_ = _dbTg.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbTg.mmuRepoGetById;
  var mmuRepoInsert_ = _dbTg.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbTg.mmuRepoUpdate;
  var mmuWithWriteLock_ = _dbTg.mmuWithWriteLock;
  var MMU_ROLES = _authzTg.MMU_ROLES;
  var mmuAuthError_ = _authzTg.mmuAuthError;
  var mmuGetAuthCache_ = _authzTg.mmuGetAuthCache;
  var mmuNowMs_ = _authzTg.mmuNowMs;
  var mmuRequireUser_ = _authzTg.mmuRequireUser;
  var mmuRequireRole_ = _authzTg.mmuRequireRole;
}

/**
 * Mengambil ScriptProperties secara aman.
 * @param {Object=} options
 * @return {Object}
 */
function mmuTgGetProps_(options) {
  var opts = options || {};
  if (opts.properties) return opts.properties;
  if (typeof PropertiesService !== 'undefined') {
    return PropertiesService.getScriptProperties();
  }
  throw new Error('PropertiesService tidak tersedia.');
}

/**
 * Mengambil token bot Telegram hanya dari Script Properties.
 * @param {Object=} options
 * @return {string}
 */
function mmuGetTelegramBotToken_(options) {
  var props = mmuTgGetProps_(options);
  var token = props.getProperty(MMU_CONFIG.PROPERTY_KEYS.TELEGRAM_BOT_TOKEN);
  if (!token || !String(token).trim()) {
    throw new Error('Script Property MMU_TELEGRAM_BOT_TOKEN belum dikonfigurasi.');
  }
  return String(token).trim();
}

/**
 * Menghapus kemunculan token bot dari string pesan error/log.
 * @param {string} text
 * @param {string=} token
 * @return {string}
 */
function mmuSanitizeTelegramLog_(text, token) {
  var s = String(text || '');
  if (token) {
    s = s.split(token).join('[REDACTED_BOT_TOKEN]');
  }
  return s.replace(/bot\d{5,}:[A-Za-z0-9_-]{15,}/g, 'bot[REDACTED]');
}

/**
 * Mengecek apakah TEST_MODE Telegram aktif (default true demi keamanan).
 * @param {Object=} options
 * @return {{ testMode: boolean, testChatId: string }}
 */
function mmuGetTelegramTestConfig_(options) {
  var props = mmuTgGetProps_(options);
  var rawMode = props.getProperty(MMU_CONFIG.PROPERTY_KEYS.TELEGRAM_TEST_MODE);
  var testMode = rawMode === null || rawMode === undefined ? true : String(rawMode).toLowerCase() !== 'false';
  var testChatId = String(props.getProperty(MMU_CONFIG.PROPERTY_KEYS.TELEGRAM_TEST_CHAT_ID) || '').trim();
  return { testMode: testMode, testChatId: testChatId };
}

/**
 * Memanggil Telegram Bot API melalui UrlFetchApp (atau mock fetchApi untuk uji).
 * @param {string} method
 * @param {Object=} payload
 * @param {Object=} options
 * @return {{ httpStatus: number, ok: boolean, result: *, errorCode: number|string|null, description: string, retryAfter: number|null, durationMs: number }}
 */
function mmuCallTelegramApi_(method, payload, options) {
  var opts = options || {};
  var token = mmuGetTelegramBotToken_(opts);
  var url = 'https://api.telegram.org/bot' + token + '/' + method;
  var startMs = Date.now();

  try {
    var statusCode = 0;
    var rawBody = '';

    if (typeof opts.fetchTelegram === 'function') {
      var mockRes = opts.fetchTelegram(method, payload || {});
      statusCode = Number(mockRes.statusCode || 200);
      rawBody = typeof mockRes.body === 'string' ? mockRes.body : JSON.stringify(mockRes.body || {});
    } else {
      var response = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(payload || {}),
        muteHttpExceptions: true
      });
      statusCode = response.getResponseCode();
      rawBody = response.getContentText();
    }

    var durationMs = Math.max(1, Date.now() - startMs);
    var parsed = {};
    try {
      parsed = rawBody ? JSON.parse(rawBody) : {};
    } catch (eParse) {
      return {
        httpStatus: statusCode,
        ok: false,
        result: null,
        errorCode: statusCode || 'INVALID_JSON',
        description: 'Respons Telegram bukan JSON valid.',
        retryAfter: null,
        durationMs: durationMs
      };
    }

    return {
      httpStatus: statusCode,
      ok: Boolean(parsed.ok) && statusCode >= 200 && statusCode < 300,
      result: parsed.result !== undefined ? parsed.result : null,
      errorCode: parsed.error_code || (parsed.ok ? null : statusCode),
      description: mmuSanitizeTelegramLog_(parsed.description || '', token),
      retryAfter: parsed.parameters && parsed.parameters.retry_after
        ? Number(parsed.parameters.retry_after)
        : null,
      durationMs: durationMs
    };
  } catch (err) {
    return {
      httpStatus: 0,
      ok: false,
      result: null,
      errorCode: 'NETWORK_ERROR',
      description: mmuSanitizeTelegramLog_(err && err.message ? err.message : 'Gagal menghubungi Telegram API', token),
      retryAfter: null,
      durationMs: Math.max(1, Date.now() - startMs)
    };
  }
}

/**
 * Menghasilkan kode pairing Telegram acak 8 karakter (sekali pakai, 10 menit).
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function generateTelegramPairingCode(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var actor = ctx.user;
    var cache = mmuGetAuthCache_(opts);
    var props = mmuTgGetProps_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(props);
    var nowMs = mmuNowMs_(opts);

    var cdKey = 'MMU_TG_PAIR_CD_' + actor.user_id;
    var lastReq = cache.get(cdKey);
    if (lastReq && (nowMs - Number(lastReq)) < MMU_CONFIG.TELEGRAM.PAIRING_COOLDOWN_SECONDS * 1000) {
      throw mmuAuthError_('RATE_LIMITED', 'Tunggu 60 detik sebelum membuat kode pairing baru.');
    }

    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var seedHex = mmuSha256Hex_(mmuNewUuid_() + ':' + nowMs + ':' + actor.user_id);
    var plainCode = '';
    for (var i = 0; i < 8; i++) {
      var idx = parseInt(seedHex.slice(i * 2, i * 2 + 2), 16) % alphabet.length;
      plainCode += alphabet.charAt(idx);
    }

    var codeHash = mmuSha256Hex_(pepper + ':TGPAIR:' + plainCode);
    var expiresAtMs = nowMs + MMU_CONFIG.TELEGRAM.PAIRING_TTL_SECONDS * 1000;
    var expiresAtIso = mmuFormatWibIso_(new Date(expiresAtMs));

    mmuRepoInsert_('TELEGRAM_LINK_CODES', {
      user_id: actor.user_id,
      code_hash: codeHash,
      expires_at: expiresAtIso,
      consumed_at: '',
      consumed_chat_id: '',
      attempt_count: 0,
      status: 'PENDING'
    }, opts);

    cache.put(cdKey, String(nowMs), MMU_CONFIG.TELEGRAM.PAIRING_COOLDOWN_SECONDS);

    return {
      ok: true,
      data: {
        pairingCode: plainCode,
        commandExample: '/start ' + plainCode,
        expiresAt: expiresAtIso,
        ttlMinutes: Math.round(MMU_CONFIG.TELEGRAM.PAIRING_TTL_SECONDS / 60)
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'PAIRING_CODE_FAILED', message: err.message || 'Gagal membuat kode pairing.' },
      requestId: requestId
    };
  }
}

/**
 * Memutus koneksi Telegram milik user sendiri atau oleh Manager (revoke).
 * @param {string} sessionToken
 * @param {string=} targetUserId
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function disconnectTelegram(sessionToken, targetUserId, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var targetId = targetUserId ? String(targetUserId).trim() : ctx.user.user_id;
    if (targetId !== ctx.user.user_id) {
      mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);
    }

    var targetUser = mmuRepoGetById_('USERS', targetId, opts);
    if (!targetUser) throw mmuAuthError_('NOT_FOUND', 'Pengguna tidak ditemukan.');

    mmuRepoUpdate_('USERS', targetId, {
      telegram_chat_id: '',
      telegram_username: '',
      telegram_link_status: 'UNLINKED',
      notification_enabled: false,
      updated_by: ctx.user.user_id
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'TELEGRAM_DISCONNECTED',
      entity_type: 'USER',
      entity_id: targetId,
      before_json: JSON.stringify({ telegram_link_status: targetUser.telegram_link_status }),
      after_json: JSON.stringify({ telegram_link_status: 'UNLINKED' }),
      reason: targetId === ctx.user.user_id ? 'Diputus oleh pengguna' : 'Dicabut oleh Manager'
    }, opts);

    return {
      ok: true,
      data: { disconnected: true, user_id: targetId },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'DISCONNECT_FAILED', message: err.message || 'Gagal memutus Telegram.' },
      requestId: requestId
    };
  }
}

/**
 * Memproses 1 pesan masuk dari Telegram getUpdates secara idempotent.
 * Mendukung /start <code>, /start, /help, /status (tanpa edit tugas lewat chat).
 * @param {Object} message
 * @param {Object=} options
 * @return {Object}
 */
function mmuHandleIncomingTelegramMessage_(message, options) {
  var opts = options || {};
  if (!message || !message.chat || !message.chat.id) {
    return { action: 'IGNORED_NO_CHAT' };
  }

  var chatId = String(message.chat.id);
  var username = message.from && message.from.username ? String(message.from.username) : '';
  var text = String(message.text || '').trim();
  var props = mmuTgGetProps_(opts);
  var pepper = mmuGetOrCreateAuthPepper_(props);
  var nowMs = mmuNowMs_(opts);
  var nowIso = mmuFormatWibIso_(new Date(nowMs));

  if (text.indexOf('/start') === 0) {
    var parts = text.split(/\s+/);
    if (parts.length < 2) {
      mmuCallTelegramApi_('sendMessage', {
        chat_id: chatId,
        text: 'Halo! Untuk menghubungkan akun MMU Anda:\n1. Login ke aplikasi web MMU.\n2. Buka Profil/Pengaturan -> Hubungkan Telegram.\n3. Kirim perintah: /start KODE_ANDA'
      }, opts);
      return { action: 'START_HELP_SENT' };
    }

    var candidateCode = String(parts[1] || '').trim().toUpperCase();
    var candidateHash = mmuSha256Hex_(pepper + ':TGPAIR:' + candidateCode);
    var codes = mmuRepoReadAll_('TELEGRAM_LINK_CODES', opts);
    var matchedCode = null;
    for (var i = 0; i < codes.length; i++) {
      if (mmuConstantTimeEqual_(codes[i].code_hash, candidateHash)) {
        matchedCode = codes[i];
        break;
      }
    }

    if (!matchedCode || matchedCode.status !== 'PENDING') {
      mmuCallTelegramApi_('sendMessage', {
        chat_id: chatId,
        text: 'Kode pairing tidak valid atau sudah pernah digunakan. Buat kode baru di aplikasi MMU.'
      }, opts);
      return { action: 'PAIRING_REJECTED_INVALID' };
    }

    if (String(matchedCode.expires_at) < nowIso) {
      mmuRepoUpdate_('TELEGRAM_LINK_CODES', matchedCode.link_id, {
        status: 'EXPIRED'
      }, opts);
      mmuCallTelegramApi_('sendMessage', {
        chat_id: chatId,
        text: 'Kode pairing sudah kedaluwarsa. Silakan buat kode baru di aplikasi MMU.'
      }, opts);
      return { action: 'PAIRING_REJECTED_EXPIRED' };
    }

    var user = mmuRepoGetById_('USERS', matchedCode.user_id, opts);
    if (!user || !mmuNormalizeBoolean_(user.active)) {
      mmuCallTelegramApi_('sendMessage', {
        chat_id: chatId,
        text: 'Akun MMU Anda tidak aktif. Hubungi Manager/Admin.'
      }, opts);
      return { action: 'PAIRING_REJECTED_INACTIVE' };
    }

    mmuRepoUpdate_('TELEGRAM_LINK_CODES', matchedCode.link_id, {
      status: 'CONSUMED',
      consumed_at: nowIso,
      consumed_chat_id: chatId
    }, opts);

    mmuRepoUpdate_('USERS', user.user_id, {
      telegram_chat_id: chatId,
      telegram_username: username,
      telegram_link_status: 'LINKED',
      notification_enabled: true,
      updated_by: 'TELEGRAM_BOT'
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: user.user_id,
      action: 'TELEGRAM_PAIRED',
      entity_type: 'USER',
      entity_id: user.user_id,
      before_json: JSON.stringify({ telegram_link_status: user.telegram_link_status }),
      after_json: JSON.stringify({ telegram_link_status: 'LINKED' }),
      reason: 'Pairing Telegram via /start berhasil'
    }, opts);

    mmuCallTelegramApi_('sendMessage', {
      chat_id: chatId,
      text: 'Akun MMU Anda (' + user.full_name + ' — ' + user.role + ') berhasil terhubung dengan Telegram.'
    }, opts);
    return { action: 'PAIRED', userId: user.user_id };
  }

  if (text === '/status') {
    var users = mmuRepoReadAll_('USERS', opts);
    var linkedUser = users.find(function (u) {
      return String(u.telegram_chat_id) === chatId && u.telegram_link_status === 'LINKED';
    });
    var statusText = linkedUser
      ? 'Terhubung dengan akun MMU: ' + linkedUser.full_name + ' (' + linkedUser.role + ').'
      : 'Telegram ini belum terhubung ke akun MMU.';
    mmuCallTelegramApi_('sendMessage', { chat_id: chatId, text: statusText }, opts);
    return { action: 'STATUS_SENT', linked: Boolean(linkedUser) };
  }

  if (text === '/help') {
    mmuCallTelegramApi_('sendMessage', {
      chat_id: chatId,
      text: 'Perintah MMU Bot:\n/start KODE — Hubungkan akun MMU\n/status — Cek status koneksi\n/help — Bantuan\n\nCatatan: Pembaruan tugas dilakukan di aplikasi web MMU.'
    }, opts);
    return { action: 'HELP_SENT' };
  }

  return { action: 'UNHANDLED_COMMAND' };
}

/**
 * Melakukan polling getUpdates secara idempotent menggunakan cursor MMU_TELEGRAM_LAST_UPDATE_ID.
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function pollTelegramUpdates_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var result = mmuWithWriteLock_(function () {
      var props = mmuTgGetProps_(opts);
      var lastId = Number(props.getProperty(MMU_CONFIG.PROPERTY_KEYS.TELEGRAM_LAST_UPDATE_ID) || '0');
      var apiRes = mmuCallTelegramApi_('getUpdates', {
        offset: lastId > 0 ? lastId + 1 : 0,
        limit: 50,
        timeout: 0
      }, opts);

      if (!apiRes.ok) {
        throw new Error(apiRes.description || 'Gagal memanggil Telegram getUpdates.');
      }

      var updates = Array.isArray(apiRes.result) ? apiRes.result : [];
      var processed = 0;
      var skipped = 0;
      var maxId = lastId;

      updates.forEach(function (upd) {
        var updId = Number(upd.update_id || 0);
        if (updId <= maxId) {
          skipped++;
          return;
        }
        if (upd.message) {
          mmuHandleIncomingTelegramMessage_(upd.message, opts);
        }
        maxId = updId;
        processed++;
      });

      if (maxId > lastId) {
        props.setProperty(MMU_CONFIG.PROPERTY_KEYS.TELEGRAM_LAST_UPDATE_ID, String(maxId));
      }

      return { lastUpdateId: maxId, processed: processed, skipped: skipped };
    }, opts);

    return { ok: true, data: result, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'POLL_FAILED', message: err.message || 'Gagal polling Telegram.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuGetTelegramBotToken: mmuGetTelegramBotToken_,
    mmuSanitizeTelegramLog: mmuSanitizeTelegramLog_,
    mmuGetTelegramTestConfig: mmuGetTelegramTestConfig_,
    mmuCallTelegramApi: mmuCallTelegramApi_,
    generateTelegramPairingCode: generateTelegramPairingCode,
    disconnectTelegram: disconnectTelegram,
    pollTelegramUpdates: pollTelegramUpdates_
  };
}
