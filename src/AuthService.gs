/**
 * MMU — Verified Email OTP & Server-Side Session Service (Stage 2).
 * Mengimplementasikan Opsi B dari docs/technical-decisions.md untuk akun kombinasi
 * Google Workspace (@dahana.id) dan @gmail.com pribadi.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgAuth = require('./Config.gs');
  var _dbAuth = require('./DatabaseService.gs');
  var _authz = require('./AuthorizationService.gs');
  var MMU_CONFIG = _cfgAuth.MMU_CONFIG;
  var mmuNewUuid_ = _cfgAuth.mmuNewUuid;
  var mmuGenerateId_ = _cfgAuth.mmuGenerateId;
  var mmuFormatWibIso_ = _cfgAuth.mmuFormatWibIso;
  var mmuSha256Hex_ = _cfgAuth.mmuSha256Hex;
  var mmuConstantTimeEqual_ = _cfgAuth.mmuConstantTimeEqual;
  var mmuNormalizeBoolean_ = _cfgAuth.mmuNormalizeBoolean;
  var mmuNormalizeEmail_ = _cfgAuth.mmuNormalizeEmail;
  var mmuGetOrCreateAuthPepper_ = _cfgAuth.mmuGetOrCreateAuthPepper;
  var mmuRepoReadAll_ = _dbAuth.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbAuth.mmuRepoGetById;
  var mmuRepoInsert_ = _dbAuth.mmuRepoInsert;
  var mmuGetAuthCache_ = _authz.mmuGetAuthCache;
  var mmuNowMs_ = _authz.mmuNowMs;
  var mmuSanitizeUserForClient_ = _authz.mmuSanitizeUserForClient;
  var mmuRequireUser_ = _authz.mmuRequireUser;
  var mmuRequireRole_ = _authz.mmuRequireRole;
  var MMU_ROLES = _authz.MMU_ROLES;
}

/**
 * Menghasilkan kode OTP numerik 6 digit secara acak di server.
 * @return {string}
 */
function mmuGenerateOtpCode_() {
  var seedHex = mmuSha256Hex_(mmuNewUuid_() + ':' + Date.now() + ':' + Math.random());
  var num = parseInt(seedHex.slice(0, 8), 16) % 1000000;
  var str = String(num);
  while (str.length < MMU_CONFIG.AUTH.OTP_LENGTH) {
    str = '0' + str;
  }
  return str;
}

/**
 * Mencatat event autentikasi ke AUDIT_LOG secara aman tanpa pernah menyimpan OTP/token.
 * @param {string} actorUserId
 * @param {string} action
 * @param {string} entityId
 * @param {string} reason
 * @param {Object=} options
 */
function mmuLogAuthAudit_(actorUserId, action, entityId, reason, options) {
  try {
    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: actorUserId || 'ANONYMOUS',
      action: action,
      entity_type: 'AUTH_SESSION',
      entity_id: entityId || '',
      before_json: '{}',
      after_json: '{}',
      reason: reason || ''
    }, options);
  } catch (ignoreAuditErr) {
    // Jangan gagalkan alur penolakan auth bila audit log sementara gagal, namun tetap jaga tanpa secret.
  }
}

/**
 * Mengirim email OTP melalui MailApp atau adapter uji.
 * @param {string} recipientEmail
 * @param {string} fullName
 * @param {string} otpCode
 * @param {number} ttlMinutes
 * @param {Object=} options
 */
function mmuDispatchOtpEmail_(recipientEmail, fullName, otpCode, ttlMinutes, options) {
  var opts = options || {};
  var subject = '[MMU] Kode Verifikasi Login (OTP)';
  var body = [
    'Halo ' + (fullName || 'Pengguna MMU') + ',',
    '',
    'Kode verifikasi login MMU Anda adalah: ' + otpCode,
    'Kode ini berlaku selama ' + ttlMinutes + ' menit dan hanya dapat digunakan 1 kali.',
    '',
    'Jika Anda tidak meminta kode ini, abaikan email ini.',
    'Jangan bagikan kode ini kepada siapa pun.'
  ].join('\n');

  if (typeof opts.sendEmail === 'function') {
    opts.sendEmail({ to: recipientEmail, subject: subject, body: body });
    return;
  }
  if (typeof MailApp !== 'undefined' && typeof MailApp.sendEmail === 'function') {
    MailApp.sendEmail(recipientEmail, subject, body);
    return;
  }
  throw new Error('Layanan pengiriman email (MailApp) tidak tersedia.');
}

/**
 * Langkah 1 Login OTP: Meminta pengiriman kode OTP ke email pengguna terdaftar dan aktif.
 * @param {string} emailInput
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function requestEmailOtp_(emailInput, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};

  try {
    var email = mmuNormalizeEmail_(emailInput);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_EMAIL', message: 'Format email tidak valid.' },
        requestId: requestId
      };
    }

    var cache = mmuGetAuthCache_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(opts.properties);
    var nowMs = mmuNowMs_(opts);
    var emailHash = mmuSha256Hex_(pepper + ':EMAIL:' + email);

    // Rate limit 1: cooldown antar request OTP
    var cooldownKey = 'MMU_OTP_CD_' + emailHash;
    var lastReqRaw = cache.get(cooldownKey);
    if (lastReqRaw) {
      var lastReqMs = Number(lastReqRaw);
      if (nowMs - lastReqMs < MMU_CONFIG.AUTH.OTP_COOLDOWN_SECONDS * 1000) {
        return {
          ok: false,
          data: null,
          error: {
            code: 'OTP_RATE_LIMITED',
            message: 'Terlalu cepat meminta OTP. Silakan tunggu 1 menit sebelum mencoba lagi.'
          },
          requestId: requestId
        };
      }
    }

    // Rate limit 2: batas maksimum per jam
    var hourBucketKey = 'MMU_OTP_HR_' + emailHash;
    var hourCount = Number(cache.get(hourBucketKey) || '0');
    if (hourCount >= MMU_CONFIG.AUTH.OTP_MAX_PER_HOUR) {
      return {
        ok: false,
        data: null,
        error: {
          code: 'OTP_HOURLY_LIMIT',
          message: 'Batas permintaan OTP per jam tercapai. Silakan coba lagi nanti.'
        },
        requestId: requestId
      };
    }

    // Cari user di server USERS
    var users = mmuRepoReadAll_('USERS', opts);
    var matchedUser = null;
    for (var i = 0; i < users.length; i++) {
      if (mmuNormalizeEmail_(users[i].email) === email) {
        matchedUser = users[i];
        break;
      }
    }

    if (!matchedUser || !mmuNormalizeBoolean_(matchedUser.active)) {
      mmuLogAuthAudit_(
        matchedUser ? matchedUser.user_id : 'ANONYMOUS',
        'AUTH_OTP_DENIED',
        emailHash.slice(0, 12),
        matchedUser ? 'Pengguna berstatus nonaktif' : 'Email tidak terdaftar',
        opts
      );
      return {
        ok: false,
        data: null,
        error: {
          code: 'USER_NOT_ACTIVE',
          message: 'Email tidak terdaftar atau akun sedang nonaktif. Hubungi Manager/Admin.'
        },
        requestId: requestId
      };
    }

    var otpCode = mmuGenerateOtpCode_();
    var challengeId = mmuNewUuid_();
    var salt = mmuNewUuid_();
    var otpHash = mmuSha256Hex_(pepper + ':' + challengeId + ':' + email + ':' + salt + ':' + otpCode);
    var expiresAtMs = nowMs + MMU_CONFIG.AUTH.OTP_TTL_SECONDS * 1000;

    var challengeKey = 'MMU_OTP_CH_' + mmuSha256Hex_(pepper + ':' + challengeId);
    cache.put(
      challengeKey,
      JSON.stringify({
        challengeId: challengeId,
        userId: matchedUser.user_id,
        email: email,
        salt: salt,
        otpHash: otpHash,
        attempts: 0,
        expiresAtMs: expiresAtMs
      }),
      MMU_CONFIG.AUTH.OTP_TTL_SECONDS
    );

    cache.put(cooldownKey, String(nowMs), MMU_CONFIG.AUTH.OTP_COOLDOWN_SECONDS);
    cache.put(hourBucketKey, String(hourCount + 1), 3600);

    var ttlMinutes = Math.round(MMU_CONFIG.AUTH.OTP_TTL_SECONDS / 60);
    mmuDispatchOtpEmail_(email, matchedUser.full_name, otpCode, ttlMinutes, opts);
    mmuLogAuthAudit_(matchedUser.user_id, 'AUTH_OTP_SENT', challengeId, 'OTP login dikirim ke email terdaftar', opts);

    return {
      ok: true,
      data: {
        challengeId: challengeId,
        email: email,
        expiresAt: mmuFormatWibIso_(new Date(expiresAtMs)),
        ttlMinutes: ttlMinutes
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'OTP_REQUEST_FAILED', message: err.message || 'Gagal mengirim OTP.' },
      requestId: requestId
    };
  }
}

/**
 * Langkah 2 Login OTP: Memverifikasi kode OTP dan menerbitkan session token server-side.
 * @param {string} emailInput
 * @param {string} otpCodeInput
 * @param {string} challengeIdInput
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function verifyEmailOtp_(emailInput, otpCodeInput, challengeIdInput, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};

  try {
    var email = mmuNormalizeEmail_(emailInput);
    var otpCode = String(otpCodeInput || '').trim();
    var challengeId = String(challengeIdInput || '').trim();

    if (!email || !otpCode || !challengeId) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_OTP_INPUT', message: 'Email, kode OTP, dan ID tantangan wajib diisi.' },
        requestId: requestId
      };
    }

    var cache = mmuGetAuthCache_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(opts.properties);
    var challengeKey = 'MMU_OTP_CH_' + mmuSha256Hex_(pepper + ':' + challengeId);
    var rawChallenge = cache.get(challengeKey);

    if (!rawChallenge) {
      return {
        ok: false,
        data: null,
        error: { code: 'OTP_EXPIRED_OR_INVALID', message: 'Kode OTP tidak ditemukan atau sudah kedaluwarsa.' },
        requestId: requestId
      };
    }

    var challenge = JSON.parse(rawChallenge);
    var nowMs = mmuNowMs_(opts);

    if (nowMs > challenge.expiresAtMs) {
      cache.remove(challengeKey);
      return {
        ok: false,
        data: null,
        error: { code: 'OTP_EXPIRED', message: 'Kode OTP sudah kedaluwarsa. Silakan minta kode baru.' },
        requestId: requestId
      };
    }

    if (challenge.email !== email) {
      return {
        ok: false,
        data: null,
        error: { code: 'OTP_EMAIL_MISMATCH', message: 'Email tidak sesuai dengan tantangan OTP.' },
        requestId: requestId
      };
    }

    var candidateHash = mmuSha256Hex_(
      pepper + ':' + challengeId + ':' + email + ':' + challenge.salt + ':' + otpCode
    );
    if (!mmuConstantTimeEqual_(candidateHash, challenge.otpHash)) {
      var nextAttempts = Number(challenge.attempts || 0) + 1;
      if (nextAttempts >= MMU_CONFIG.AUTH.OTP_MAX_VERIFY_ATTEMPTS) {
        cache.remove(challengeKey);
        mmuLogAuthAudit_(challenge.userId, 'AUTH_OTP_LOCKED', challengeId, 'Batas percobaan OTP terlampaui', opts);
        return {
          ok: false,
          data: null,
          error: {
            code: 'OTP_MAX_ATTEMPTS',
            message: 'Terlalu banyak percobaan salah. Silakan minta kode OTP baru.'
          },
          requestId: requestId
        };
      }
      challenge.attempts = nextAttempts;
      var remainingSeconds = Math.max(1, Math.ceil((challenge.expiresAtMs - nowMs) / 1000));
      cache.put(challengeKey, JSON.stringify(challenge), remainingSeconds);
      return {
        ok: false,
        data: null,
        error: {
          code: 'OTP_WRONG',
          message: 'Kode OTP salah. Sisa percobaan: ' + (MMU_CONFIG.AUTH.OTP_MAX_VERIFY_ATTEMPTS - nextAttempts)
        },
        requestId: requestId
      };
    }

    // OTP valid -> hapus challenge agar single-use
    cache.remove(challengeKey);

    // Muat ulang user aktif dari server USERS
    var users = mmuRepoReadAll_('USERS', opts);
    var user = null;
    for (var i = 0; i < users.length; i++) {
      if (users[i].user_id === challenge.userId) {
        user = users[i];
        break;
      }
    }

    if (!user || !mmuNormalizeBoolean_(user.active)) {
      mmuLogAuthAudit_(challenge.userId, 'AUTH_LOGIN_BLOCKED_INACTIVE', challengeId, 'Akun dinonaktifkan', opts);
      return {
        ok: false,
        data: null,
        error: { code: 'USER_INACTIVE', message: 'Akun pengguna berstatus nonaktif.' },
        requestId: requestId
      };
    }

    var sessionToken = mmuNewUuid_() + '-' + mmuNewUuid_();
    var sessionId = mmuGenerateId_('SES');
    var sessionTtl = opts.sessionTtlSeconds || MMU_CONFIG.AUTH.SESSION_TTL_SECONDS;
    var sessionExpiresAtMs = nowMs + sessionTtl * 1000;
    var sessionKey = 'MMU_SESS_' + mmuSha256Hex_(pepper + ':' + sessionToken);

    cache.put(
      sessionKey,
      JSON.stringify({
        sessionId: sessionId,
        userId: user.user_id,
        createdAtMs: nowMs,
        expiresAtMs: sessionExpiresAtMs
      }),
      sessionTtl
    );

    mmuLogAuthAudit_(user.user_id, 'AUTH_LOGIN_SUCCESS', sessionId, 'Login OTP berhasil', opts);

    return {
      ok: true,
      data: {
        sessionToken: sessionToken,
        sessionId: sessionId,
        expiresAt: mmuFormatWibIso_(new Date(sessionExpiresAtMs)),
        user: mmuSanitizeUserForClient_(user)
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'OTP_VERIFY_FAILED', message: err.message || 'Gagal memverifikasi OTP.' },
      requestId: requestId
    };
  }
}

/**
 * Memeriksa status sesi aktif berdasarkan sessionToken.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getCurrentSession(sessionToken, options) {
  var requestId = mmuNewUuid_();
  try {
    var ctx = mmuRequireUser_(sessionToken, options);
    return {
      ok: true,
      data: {
        authenticated: true,
        sessionId: ctx.session.sessionId,
        expiresAt: mmuFormatWibIso_(new Date(ctx.session.expiresAtMs)),
        user: mmuSanitizeUserForClient_(ctx.user)
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'UNAUTHORIZED', message: err.message || 'Sesi tidak valid.' },
      requestId: requestId
    };
  }
}

/**
 * Mengakhiri sesi aktif di server (logout).
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function logoutSession(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var token = String(sessionToken || '').trim();
    if (!token) {
      return { ok: true, data: { loggedOut: true }, error: null, requestId: requestId };
    }
    var cache = mmuGetAuthCache_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(opts.properties);
    var sessionKey = 'MMU_SESS_' + mmuSha256Hex_(pepper + ':' + token);
    var raw = cache.get(sessionKey);
    cache.remove(sessionKey);

    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        mmuLogAuthAudit_(parsed.userId, 'AUTH_LOGOUT', parsed.sessionId || '', 'Logout oleh pengguna', opts);
      } catch (ignoreParse) {
        // Abaikan jika payload korup
      }
    }

    return {
      ok: true,
      data: { loggedOut: true },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LOGOUT_FAILED', message: err.message || 'Gagal logout.' },
      requestId: requestId
    };
  }
}

/**
 * Menghitung hash password iteratif (salted + peppered) untuk disimpan hanya di Script Properties (bukan Sheets).
 * @param {string} password
 * @param {string} salt
 * @param {string} pepper
 * @return {string}
 */
function mmuHashPassword_(password, salt, pepper) {
  var h = mmuSha256Hex_(pepper + ':' + salt + ':' + String(password));
  for (var i = 0; i < 200; i++) {
    h = mmuSha256Hex_(h + ':' + salt);
  }
  return h;
}

/**
 * Mengambil ScriptProperties secara aman.
 * @param {Object=} options
 * @return {Object}
 */
function mmuGetAuthProperties_(options) {
  var opts = options || {};
  if (opts.properties) return opts.properties;
  if (typeof PropertiesService !== 'undefined') {
    return PropertiesService.getScriptProperties();
  }
  throw new Error('PropertiesService tidak tersedia.');
}

/**
 * Menyimpan hash password user ke Script Properties (tidak pernah ke Google Sheets).
 * @param {string} userId
 * @param {string} rawPassword
 * @param {Object=} options
 */
function mmuStorePasswordHash_(userId, rawPassword, options) {
  var pwd = String(rawPassword || '');
  if (pwd.length < 8) {
    throw new Error('Password minimal 8 karakter.');
  }
  var props = mmuGetAuthProperties_(options);
  var pepper = mmuGetOrCreateAuthPepper_(props);
  var salt = mmuNewUuid_();
  var hash = mmuHashPassword_(pwd, salt, pepper);
  props.setProperty('MMU_PWD_' + userId, JSON.stringify({
    salt: salt,
    hash: hash,
    updatedAt: mmuFormatWibIso_()
  }));
}

/**
 * Login langsung menggunakan email dan password (tanpa bolak-balik OTP email).
 * @param {string} emailInput
 * @param {string} passwordInput
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function loginWithPassword_(emailInput, passwordInput, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var email = mmuNormalizeEmail_(emailInput);
    var password = String(passwordInput || '');
    if (!email || !password) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_CREDENTIALS', message: 'Email dan password wajib diisi.' },
        requestId: requestId
      };
    }

    var cache = mmuGetAuthCache_(opts);
    var props = mmuGetAuthProperties_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(props);
    var nowMs = mmuNowMs_(opts);
    var emailHash = mmuSha256Hex_(pepper + ':PWDFAIL:' + email);
    var lockKey = 'MMU_PWD_FAIL_' + emailHash;
    var failCount = Number(cache.get(lockKey) || '0');

    if (failCount >= 5) {
      return {
        ok: false,
        data: null,
        error: {
          code: 'LOGIN_RATE_LIMITED',
          message: 'Terlalu banyak percobaan password salah. Silakan tunggu 5 menit.'
        },
        requestId: requestId
      };
    }

    var users = mmuRepoReadAll_('USERS', opts);
    var user = null;
    for (var i = 0; i < users.length; i++) {
      if (mmuNormalizeEmail_(users[i].email) === email) {
        user = users[i];
        break;
      }
    }

    if (!user || !mmuNormalizeBoolean_(user.active)) {
      cache.put(lockKey, String(failCount + 1), 300);
      mmuLogAuthAudit_(
        user ? user.user_id : 'ANONYMOUS',
        'AUTH_PASSWORD_DENIED',
        emailHash.slice(0, 12),
        user ? 'Akun nonaktif' : 'Email tidak terdaftar',
        opts
      );
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_CREDENTIALS', message: 'Email atau password salah, atau akun tidak aktif.' },
        requestId: requestId
      };
    }

    var rawPwdRecord = props.getProperty('MMU_PWD_' + user.user_id);
    if (!rawPwdRecord) {
      return {
        ok: false,
        data: null,
        error: {
          code: 'PASSWORD_NOT_SET',
          message: 'Password belum diatur untuk akun ini. Hubungi Manager/Admin.'
        },
        requestId: requestId
      };
    }

    var pwdObj = JSON.parse(rawPwdRecord);
    var candidateHash = mmuHashPassword_(password, pwdObj.salt, pepper);
    if (!mmuConstantTimeEqual_(candidateHash, pwdObj.hash)) {
      cache.put(lockKey, String(failCount + 1), 300);
      mmuLogAuthAudit_(user.user_id, 'AUTH_PASSWORD_FAILED', user.user_id, 'Password salah', opts);
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_CREDENTIALS', message: 'Email atau password salah.' },
        requestId: requestId
      };
    }

    cache.remove(lockKey);

    var sessionToken = mmuNewUuid_() + '-' + mmuNewUuid_();
    var sessionId = mmuGenerateId_('SES');
    var sessionTtl = opts.sessionTtlSeconds || MMU_CONFIG.AUTH.SESSION_TTL_SECONDS;
    var sessionExpiresAtMs = nowMs + sessionTtl * 1000;
    var sessionKey = 'MMU_SESS_' + mmuSha256Hex_(pepper + ':' + sessionToken);

    cache.put(
      sessionKey,
      JSON.stringify({
        sessionId: sessionId,
        userId: user.user_id,
        createdAtMs: nowMs,
        expiresAtMs: sessionExpiresAtMs
      }),
      sessionTtl
    );

    mmuLogAuthAudit_(user.user_id, 'AUTH_PASSWORD_LOGIN_SUCCESS', sessionId, 'Login email & password berhasil', opts);

    return {
      ok: true,
      data: {
        sessionToken: sessionToken,
        sessionId: sessionId,
        expiresAt: mmuFormatWibIso_(new Date(sessionExpiresAtMs)),
        user: mmuSanitizeUserForClient_(user)
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LOGIN_FAILED', message: err.message || 'Gagal login.' },
      requestId: requestId
    };
  }
}

/**
 * Mengatur atau mereset password pengguna (hanya Manager/Admin).
 * @param {string} sessionToken
 * @param {string} targetUserId
 * @param {string} newPassword
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function setUserPassword(sessionToken, targetUserId, newPassword, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    var target = mmuRepoGetById_('USERS', targetUserId, opts);
    if (!target) {
      return { ok: false, data: null, error: { code: 'USER_NOT_FOUND', message: 'Pengguna tidak ditemukan.' }, requestId: requestId };
    }

    mmuStorePasswordHash_(target.user_id, newPassword, opts);
    mmuLogAuthAudit_(ctx.user.user_id, 'AUTH_PASSWORD_SET', target.user_id, 'Password diatur oleh Manager', opts);

    return { ok: true, data: { updated: true, user_id: target.user_id }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'SET_PASSWORD_FAILED', message: err.message || 'Gagal mengatur password.' },
      requestId: requestId
    };
  }
}

/**
 * Mengubah password milik sendiri oleh pengguna yang sedang login.
 * @param {string} sessionToken
 * @param {string} currentPassword
 * @param {string} newPassword
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function changeMyPassword(sessionToken, currentPassword, newPassword, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var props = mmuGetAuthProperties_(opts);
    var pepper = mmuGetOrCreateAuthPepper_(props);
    var rawPwdRecord = props.getProperty('MMU_PWD_' + ctx.user.user_id);

    if (rawPwdRecord) {
      var pwdObj = JSON.parse(rawPwdRecord);
      var currentHash = mmuHashPassword_(String(currentPassword || ''), pwdObj.salt, pepper);
      if (!mmuConstantTimeEqual_(currentHash, pwdObj.hash)) {
        return { ok: false, data: null, error: { code: 'INVALID_CREDENTIALS', message: 'Password saat ini salah.' }, requestId: requestId };
      }
    }

    mmuStorePasswordHash_(ctx.user.user_id, newPassword, opts);
    mmuLogAuthAudit_(ctx.user.user_id, 'AUTH_PASSWORD_CHANGED', ctx.user.user_id, 'Password diubah oleh pengguna', opts);

    return { ok: true, data: { updated: true }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CHANGE_PASSWORD_FAILED', message: err.message || 'Gagal mengubah password.' },
      requestId: requestId
    };
  }
}

/**
 * Helper GAS IDE (khusus pemilik script) untuk mengatur password awal user dari editor Apps Script.
 * @param {string} emailInput
 * @param {string} newPassword
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function setupUserPasswordFromIde_(emailInput, newPassword, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    if (!opts.skipOwnerCheck && typeof Session !== 'undefined') {
      var activeEmail = '';
      var effectiveEmail = '';
      try { activeEmail = mmuNormalizeEmail_(Session.getActiveUser().getEmail()); } catch (e1) { activeEmail = ''; }
      try { effectiveEmail = mmuNormalizeEmail_(Session.getEffectiveUser().getEmail()); } catch (e2) { effectiveEmail = ''; }
      if (!effectiveEmail || activeEmail !== effectiveEmail) {
        return {
          ok: false,
          data: null,
          error: { code: 'FORBIDDEN', message: 'Setup password IDE hanya dapat dijalankan oleh pemilik script.' },
          requestId: requestId
        };
      }
    }

    var email = mmuNormalizeEmail_(emailInput);
    var users = mmuRepoReadAll_('USERS', opts);
    var user = users.find(function (u) { return mmuNormalizeEmail_(u.email) === email; });
    if (!user) {
      return { ok: false, data: null, error: { code: 'USER_NOT_FOUND', message: 'Email tidak ditemukan di tab USERS.' }, requestId: requestId };
    }

    mmuStorePasswordHash_(user.user_id, newPassword, opts);
    mmuLogAuthAudit_('SYSTEM_IDE', 'AUTH_PASSWORD_SET', user.user_id, 'Password diatur via GAS IDE', opts);

    return { ok: true, data: { user_id: user.user_id, email: user.email }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'SETUP_PASSWORD_FAILED', message: err.message || 'Gagal mengatur password.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuGenerateOtpCode: mmuGenerateOtpCode_,
    requestEmailOtp: requestEmailOtp_,
    verifyEmailOtp: verifyEmailOtp_,
    loginWithPassword: loginWithPassword_,
    setUserPassword: setUserPassword,
    changeMyPassword: changeMyPassword,
    setupUserPasswordFromIde: setupUserPasswordFromIde_,
    getCurrentSession: getCurrentSession,
    logoutSession: logoutSession
  };
}
