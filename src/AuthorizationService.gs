/**
 * MMU — Server-Side Role & Record-Scope Authorization Layer (Stage 2).
 * Seluruh hak akses dimuat dari record USERS di server; identitas/role dari client TIDAK pernah dipercaya.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgAuthz = require('./Config.gs');
  var _dbAuthz = require('./DatabaseService.gs');
  var mmuSha256Hex_ = _cfgAuthz.mmuSha256Hex;
  var mmuGetOrCreateAuthPepper_ = _cfgAuthz.mmuGetOrCreateAuthPepper;
  var mmuNormalizeBoolean_ = _cfgAuthz.mmuNormalizeBoolean;
  var mmuRepoGetById_ = _dbAuthz.mmuRepoGetById;
  var mmuRepoReadAll_ = _dbAuthz.mmuRepoReadAll;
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
function mmuAuthError_(code, message) {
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
function mmuGetAuthCache_(options) {
  var opts = options || {};
  if (opts.cache) {
    return opts.cache;
  }
  if (typeof CacheService !== 'undefined') {
    return CacheService.getScriptCache();
  }
  throw mmuAuthError_('CACHE_UNAVAILABLE', 'CacheService tidak tersedia untuk manajemen sesi.');
}

/**
 * Mengambil timestamp milidetik saat ini (dapat di-inject untuk unit test expiry).
 * @param {Object=} options
 * @return {number}
 */
function mmuNowMs_(options) {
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
function mmuSanitizeUserForClient_(userRecord) {
  return {
    user_id: userRecord.user_id,
    full_name: userRecord.full_name,
    email: userRecord.email,
    role: userRecord.role,
    discipline: userRecord.discipline,
    team_id: userRecord.team_id,
    supervisor_user_id: userRecord.supervisor_user_id,
    telegram_link_status: userRecord.telegram_link_status || 'UNLINKED',
    active: mmuNormalizeBoolean_(userRecord.active),
    notification_enabled: mmuNormalizeBoolean_(userRecord.notification_enabled)
  };
}

/**
 * Memverifikasi session token di server, mengecek masa berlaku, memuat user dari Sheet,
 * dan memblokir user yang sudah dinonaktifkan.
 * @param {string|Object} sessionTokenOrContext
 * @param {Object=} options
 * @return {{ user: Object, session: Object }}
 */
function mmuRequireUser_(sessionTokenOrContext, options) {
  var token = '';
  if (typeof sessionTokenOrContext === 'string') {
    token = sessionTokenOrContext.trim();
  } else if (sessionTokenOrContext && typeof sessionTokenOrContext === 'object') {
    token = String(sessionTokenOrContext.sessionToken || '').trim();
  }

  if (!token || token.length < 16) {
    throw mmuAuthError_('UNAUTHORIZED', 'Sesi tidak valid atau belum login.');
  }

  var opts = options || {};
  var cache = mmuGetAuthCache_(opts);
  var pepper = mmuGetOrCreateAuthPepper_(opts.properties);
  var sessionKey = 'MMU_SESS_' + mmuSha256Hex_(pepper + ':' + token);
  var rawSession = cache.get(sessionKey);

  if (!rawSession) {
    throw mmuAuthError_('SESSION_EXPIRED', 'Sesi telah berakhir atau sudah logout. Silakan login ulang.');
  }

  var session;
  try {
    session = JSON.parse(rawSession);
  } catch (parseErr) {
    throw mmuAuthError_('UNAUTHORIZED', 'Data sesi tidak valid.');
  }

  var nowMs = mmuNowMs_(opts);
  if (!session || !session.userId || !session.expiresAtMs || nowMs > session.expiresAtMs) {
    cache.remove(sessionKey);
    throw mmuAuthError_('SESSION_EXPIRED', 'Masa berlaku sesi telah habis. Silakan login ulang.');
  }

  var user = mmuRepoGetById_('USERS', session.userId, opts);
  if (!user) {
    throw mmuAuthError_('UNAUTHORIZED', 'Akun pengguna tidak ditemukan di direktori.');
  }

  if (!mmuNormalizeBoolean_(user.active)) {
    throw mmuAuthError_('USER_INACTIVE', 'Akun pengguna berstatus nonaktif. Hubungi Manager/Admin.');
  }

  if (!MMU_ROLES[user.role]) {
    throw mmuAuthError_('INVALID_ROLE', 'Role pengguna pada direktori server tidak dikenali.');
  }

  return { user: user, session: session, sessionKey: sessionKey };
}

/**
 * Memastikan user memiliki salah satu role yang diizinkan.
 * @param {Object} user
 * @param {Array<string>} allowedRoles
 */
function mmuRequireRole_(user, allowedRoles) {
  if (!user || !user.role) {
    throw mmuAuthError_('UNAUTHORIZED', 'Identitas pengguna tidak valid.');
  }
  var list = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  if (list.indexOf(user.role) === -1) {
    throw mmuAuthError_(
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
function mmuIsUserInOfficerScope_(officerUser, targetUserId, options) {
  if (!officerUser || !targetUserId) {
    return false;
  }
  if (targetUserId === officerUser.user_id) {
    return true;
  }
  var targetUser = mmuRepoGetById_('USERS', targetUserId, options);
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
function mmuRequireRecordScope_(actorUser, entityType, record, action, options) {
  if (!actorUser || !mmuNormalizeBoolean_(actorUser.active)) {
    throw mmuAuthError_('UNAUTHORIZED', 'Pengguna tidak aktif atau tidak terautentikasi.');
  }

  var role = actorUser.role;
  var act = String(action || 'READ').toUpperCase();
  var entity = String(entityType || '').toUpperCase();

  if (entity === 'SETTINGS' || entity === 'AUDIT_LOG') {
    if (role !== MMU_ROLES.MANAGER) {
      throw mmuAuthError_('FORBIDDEN', 'Hanya Manager yang berhak mengakses pengaturan atau audit global.');
    }
    return true;
  }

  if (entity === 'USER') {
    if (act === 'CREATE' || act === 'UPDATE' || act === 'DEACTIVATE' || act === 'CHANGE_ROLE') {
      if (role !== MMU_ROLES.MANAGER) {
        throw mmuAuthError_('FORBIDDEN', 'Hanya Manager/Admin yang berhak mengelola akun atau role pengguna.');
      }
      return true;
    }

    if (act === 'READ') {
      if (role === MMU_ROLES.MANAGER) {
        return true;
      }
      if (!record) {
        throw mmuAuthError_('FORBIDDEN', 'Record pengguna tidak valid untuk diperiksa scope.');
      }
      if (role === MMU_ROLES.OFFICER) {
        if (mmuIsUserInOfficerScope_(actorUser, record.user_id, options)) {
          return true;
        }
        throw mmuAuthError_('FORBIDDEN', 'Officer hanya dapat melihat pengguna dalam lingkup timnya.');
      }
      if (role === MMU_ROLES.TECHNICIAN) {
        if (record.user_id === actorUser.user_id) {
          return true;
        }
        throw mmuAuthError_('FORBIDDEN', 'Teknisi hanya dapat melihat data profil miliknya sendiri.');
      }
    }
  }

  if (entity === 'TARGET') {
    if (act === 'CREATE' || act === 'UPDATE' || act === 'ASSIGN_OWNER' || act === 'CANCEL') {
      if (role !== MMU_ROLES.MANAGER) {
        throw mmuAuthError_('FORBIDDEN', 'Hanya Manager yang berhak membuat atau mengubah target departemen.');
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
        var myTasks = mmuRepoReadAll_('TASKS', options).filter(function (t) {
          return t.primary_pic_user_id === actorUser.user_id && t.target_id === record.target_id;
        });
        if (myTasks.length > 0) {
          return true;
        }
      }
      throw mmuAuthError_('FORBIDDEN', 'Anda tidak memiliki izin membaca target ini.');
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
      throw mmuAuthError_('FORBIDDEN', 'Teknisi tidak dapat membuat task tim secara langsung.');
    }

    if (!record) {
      throw mmuAuthError_('FORBIDDEN', 'Record task tidak tersedia untuk pemeriksaan otorisasi.');
    }

    var officerOwnsTask = record.assigned_officer_user_id === actorUser.user_id ||
      mmuIsUserInOfficerScope_(actorUser, record.primary_pic_user_id, options);

    if (role === MMU_ROLES.OFFICER) {
      if (!officerOwnsTask) {
        throw mmuAuthError_('FORBIDDEN', 'Officer hanya berwenang atas task dalam lingkup timnya.');
      }
      return true;
    }

    if (role === MMU_ROLES.TECHNICIAN) {
      if (act === 'VERIFY' || act === 'CREATE' || act === 'ASSIGN_PIC' || act === 'CHANGE_OWNER_DEADLINE' || act === 'CANCEL') {
        throw mmuAuthError_('FORBIDDEN', 'Teknisi tidak berwenang memverifikasi, membuat, atau mengubah owner/deadline task.');
      }
      if (record.primary_pic_user_id !== actorUser.user_id) {
        throw mmuAuthError_('FORBIDDEN', 'Teknisi hanya dapat mengakses atau memperbarui task yang ditugaskan kepadanya.');
      }
      return true;
    }
  }

  throw mmuAuthError_('FORBIDDEN', 'Operasi tidak diizinkan untuk role dan entitas ini.');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_ROLES: MMU_ROLES,
    mmuAuthError: mmuAuthError_,
    mmuGetAuthCache: mmuGetAuthCache_,
    mmuNowMs: mmuNowMs_,
    mmuSanitizeUserForClient: mmuSanitizeUserForClient_,
    mmuRequireUser: mmuRequireUser_,
    mmuRequireRole: mmuRequireRole_,
    mmuIsUserInOfficerScope: mmuIsUserInOfficerScope_,
    mmuRequireRecordScope: mmuRequireRecordScope_
  };
}
