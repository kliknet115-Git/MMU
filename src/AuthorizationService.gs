/**
 * MMU — Server-Side Role & Record-Scope Authorization Layer (Stage 2).
 * Seluruh hak akses dimuat dari record USERS di server; identitas/role dari client TIDAK pernah dipercaya.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgAuthz = require('./Config.gs');
  var _dbAuthz = require('./DatabaseService.gs');
  var mmuSha256Hex = _cfgAuthz.mmuSha256Hex;
  var mmuGetOrCreateAuthPepper = _cfgAuthz.mmuGetOrCreateAuthPepper;
  var mmuNormalizeBoolean = _cfgAuthz.mmuNormalizeBoolean;
  var mmuRepoGetById = _dbAuthz.mmuRepoGetById;
  var mmuRepoReadAll = _dbAuthz.mmuRepoReadAll;
}

var MMU_ROLES = {
  MANAGER: 'MANAGER',
  OFFICER: 'OFFICER',
  TECHNICIAN: 'TECHNICIAN'
};

/**
 * Error otorisasi terstruktur yang aman dikembalikan ke client.
 * @param {string} code
 * @param {string} message
 */
function mmuAuthError(code, message) {
  var err = new Error(message);
  err.code = code;
  err.isMmuAuthError = true;
  return err;
}

/**
 * Mengambil cache store server (CacheService di GAS atau mock di test).
 * @param {Object=} options
 * @return {Object}
 */
function mmuGetAuthCache(options) {
  var opts = options || {};
  if (opts.cache) {
    return opts.cache;
  }
  if (typeof CacheService !== 'undefined') {
    return CacheService.getScriptCache();
  }
  throw mmuAuthError('CACHE_UNAVAILABLE', 'CacheService tidak tersedia untuk manajemen sesi.');
}

/**
 * Mengambil timestamp milidetik saat ini (dapat di-inject untuk unit test expiry).
 * @param {Object=} options
 * @return {number}
 */
function mmuNowMs(options) {
  if (options && typeof options.nowMs === 'number') {
    return options.nowMs;
  }
  return Date.now();
}

/**
 * Membersihkan field sensitif sebelum objek user dikirim ke client.
 * @param {Object} userRecord
 * @return {Object}
 */
function mmuSanitizeUserForClient(userRecord) {
  return {
    user_id: userRecord.user_id,
    full_name: userRecord.full_name,
    email: userRecord.email,
    role: userRecord.role,
    discipline: userRecord.discipline,
    team_id: userRecord.team_id,
    supervisor_user_id: userRecord.supervisor_user_id,
    telegram_link_status: userRecord.telegram_link_status || 'UNLINKED',
    active: mmuNormalizeBoolean(userRecord.active),
    notification_enabled: mmuNormalizeBoolean(userRecord.notification_enabled)
  };
}

/**
 * Memverifikasi session token di server, mengecek masa berlaku, memuat user dari Sheet,
 * dan memblokir user yang sudah dinonaktifkan.
 * @param {string|Object} sessionTokenOrContext
 * @param {Object=} options
 * @return {{ user: Object, session: Object }}
 */
function mmuRequireUser(sessionTokenOrContext, options) {
  var token = '';
  if (typeof sessionTokenOrContext === 'string') {
    token = sessionTokenOrContext.trim();
  } else if (sessionTokenOrContext && typeof sessionTokenOrContext === 'object') {
    token = String(sessionTokenOrContext.sessionToken || '').trim();
  }

  if (!token || token.length < 16) {
    throw mmuAuthError('UNAUTHORIZED', 'Sesi tidak valid atau belum login.');
  }

  var opts = options || {};
  var cache = mmuGetAuthCache(opts);
  var pepper = mmuGetOrCreateAuthPepper(opts.properties);
  var sessionKey = 'MMU_SESS_' + mmuSha256Hex(pepper + ':' + token);
  var rawSession = cache.get(sessionKey);

  if (!rawSession) {
    throw mmuAuthError('SESSION_EXPIRED', 'Sesi telah berakhir atau sudah logout. Silakan login ulang.');
  }

  var session;
  try {
    session = JSON.parse(rawSession);
  } catch (parseErr) {
    throw mmuAuthError('UNAUTHORIZED', 'Data sesi tidak valid.');
  }

  var nowMs = mmuNowMs(opts);
  if (!session || !session.userId || !session.expiresAtMs || nowMs > session.expiresAtMs) {
    cache.remove(sessionKey);
    throw mmuAuthError('SESSION_EXPIRED', 'Masa berlaku sesi telah habis. Silakan login ulang.');
  }

  var user = mmuRepoGetById('USERS', session.userId, opts);
  if (!user) {
    throw mmuAuthError('UNAUTHORIZED', 'Akun pengguna tidak ditemukan di direktori.');
  }

  if (!mmuNormalizeBoolean(user.active)) {
    throw mmuAuthError('USER_INACTIVE', 'Akun pengguna berstatus nonaktif. Hubungi Manager/Admin.');
  }

  if (!MMU_ROLES[user.role]) {
    throw mmuAuthError('INVALID_ROLE', 'Role pengguna pada direktori server tidak dikenali.');
  }

  return { user: user, session: session, sessionKey: sessionKey };
}

/**
 * Memastikan user memiliki salah satu role yang diizinkan.
 * @param {Object} user
 * @param {Array<string>} allowedRoles
 */
function mmuRequireRole(user, allowedRoles) {
  if (!user || !user.role) {
    throw mmuAuthError('UNAUTHORIZED', 'Identitas pengguna tidak valid.');
  }
  var list = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  if (list.indexOf(user.role) === -1) {
    throw mmuAuthError(
      'FORBIDDEN',
      'Akses ditolak: role ' + user.role + ' tidak berwenang untuk operasi ini.'
    );
  }
}

/**
 * Memeriksa apakah targetUserId berada dalam lingkup tim Officer.
 * @param {Object} officerUser
 * @param {string} targetUserId
 * @param {Object=} options
 * @return {boolean}
 */
function mmuIsUserInOfficerScope(officerUser, targetUserId, options) {
  if (!officerUser || !targetUserId) {
    return false;
  }
  if (targetUserId === officerUser.user_id) {
    return true;
  }
  var targetUser = mmuRepoGetById('USERS', targetUserId, options);
  if (!targetUser) {
    return false;
  }
  if (targetUser.supervisor_user_id === officerUser.user_id) {
    return true;
  }
  if (officerUser.team_id && targetUser.team_id && targetUser.team_id === officerUser.team_id) {
    return targetUser.role === MMU_ROLES.TECHNICIAN;
  }
  return false;
}

/**
 * Menegakkan otorisasi berbasis record dan scope sesuai Permission Matrix PRD 3.4.
 * @param {Object} actorUser
 * @param {string} entityType ('USER' | 'TARGET' | 'TASK' | 'SETTINGS')
 * @param {Object|null} record
 * @param {string} action ('READ' | 'CREATE' | 'UPDATE' | 'DELETE' | 'CHANGE_ROLE' | 'VERIFY' | 'SUBMIT' | 'CHANGE_OWNER_DEADLINE')
 * @param {Object=} options
 */
function mmuRequireRecordScope(actorUser, entityType, record, action, options) {
  if (!actorUser || !mmuNormalizeBoolean(actorUser.active)) {
    throw mmuAuthError('UNAUTHORIZED', 'Pengguna tidak aktif atau tidak terautentikasi.');
  }

  var role = actorUser.role;
  var act = String(action || 'READ').toUpperCase();
  var entity = String(entityType || '').toUpperCase();

  if (entity === 'SETTINGS' || entity === 'AUDIT_LOG') {
    if (role !== MMU_ROLES.MANAGER) {
      throw mmuAuthError('FORBIDDEN', 'Hanya Manager yang berhak mengakses pengaturan atau audit global.');
    }
    return true;
  }

  if (entity === 'USER') {
    if (act === 'CREATE' || act === 'UPDATE' || act === 'DEACTIVATE' || act === 'CHANGE_ROLE') {
      if (role !== MMU_ROLES.MANAGER) {
        throw mmuAuthError('FORBIDDEN', 'Hanya Manager/Admin yang berhak mengelola akun atau role pengguna.');
      }
      return true;
    }

    if (act === 'READ') {
      if (role === MMU_ROLES.MANAGER) {
        return true;
      }
      if (!record) {
        throw mmuAuthError('FORBIDDEN', 'Record pengguna tidak valid untuk diperiksa scope.');
      }
      if (role === MMU_ROLES.OFFICER) {
        if (mmuIsUserInOfficerScope(actorUser, record.user_id, options)) {
          return true;
        }
        throw mmuAuthError('FORBIDDEN', 'Officer hanya dapat melihat pengguna dalam lingkup timnya.');
      }
      if (role === MMU_ROLES.TECHNICIAN) {
        if (record.user_id === actorUser.user_id) {
          return true;
        }
        throw mmuAuthError('FORBIDDEN', 'Teknisi hanya dapat melihat data profil miliknya sendiri.');
      }
    }
  }

  if (entity === 'TARGET') {
    if (act === 'CREATE' || act === 'UPDATE' || act === 'ASSIGN_OWNER' || act === 'CANCEL') {
      if (role !== MMU_ROLES.MANAGER) {
        throw mmuAuthError('FORBIDDEN', 'Hanya Manager yang berhak membuat atau mengubah target departemen.');
      }
      return true;
    }
    if (act === 'READ') {
      if (role === MMU_ROLES.MANAGER) {
        return true;
      }
      if (role === MMU_ROLES.OFFICER && record && record.owner_user_id === actorUser.user_id) {
        return true;
      }
      if (role === MMU_ROLES.TECHNICIAN && record) {
        var myTasks = mmuRepoReadAll('TASKS', options).filter(function (t) {
          return t.primary_pic_user_id === actorUser.user_id && t.target_id === record.target_id;
        });
        if (myTasks.length > 0) {
          return true;
        }
      }
      throw mmuAuthError('FORBIDDEN', 'Anda tidak memiliki izin membaca target ini.');
    }
  }

  if (entity === 'TASK') {
    if (role === MMU_ROLES.MANAGER) {
      return true;
    }

    if (!record && act === 'CREATE') {
      if (role === MMU_ROLES.OFFICER) {
        return true;
      }
      throw mmuAuthError('FORBIDDEN', 'Teknisi tidak dapat membuat task tim secara langsung.');
    }

    if (!record) {
      throw mmuAuthError('FORBIDDEN', 'Record task tidak tersedia untuk pemeriksaan otorisasi.');
    }

    var officerOwnsTask = record.assigned_officer_user_id === actorUser.user_id ||
      mmuIsUserInOfficerScope(actorUser, record.primary_pic_user_id, options);

    if (role === MMU_ROLES.OFFICER) {
      if (!officerOwnsTask) {
        throw mmuAuthError('FORBIDDEN', 'Officer hanya berwenang atas task dalam lingkup timnya.');
      }
      return true;
    }

    if (role === MMU_ROLES.TECHNICIAN) {
      if (act === 'VERIFY' || act === 'CREATE' || act === 'ASSIGN_PIC' || act === 'CHANGE_OWNER_DEADLINE' || act === 'CANCEL') {
        throw mmuAuthError('FORBIDDEN', 'Teknisi tidak berwenang memverifikasi, membuat, atau mengubah owner/deadline task.');
      }
      if (record.primary_pic_user_id !== actorUser.user_id) {
        throw mmuAuthError('FORBIDDEN', 'Teknisi hanya dapat mengakses atau memperbarui task yang ditugaskan kepadanya.');
      }
      return true;
    }
  }

  throw mmuAuthError('FORBIDDEN', 'Operasi tidak diizinkan untuk role dan entitas ini.');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_ROLES: MMU_ROLES,
    mmuAuthError: mmuAuthError,
    mmuGetAuthCache: mmuGetAuthCache,
    mmuNowMs: mmuNowMs,
    mmuSanitizeUserForClient: mmuSanitizeUserForClient,
    mmuRequireUser: mmuRequireUser,
    mmuRequireRole: mmuRequireRole,
    mmuIsUserInOfficerScope: mmuIsUserInOfficerScope,
    mmuRequireRecordScope: mmuRequireRecordScope
  };
}
