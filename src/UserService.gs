/**
 * MMU — User Directory Management Service (Stage 2).
 * Seluruh operasi wajib terotentikasi melalui server-side session dan mematuhi Permission Matrix PRD 3.4.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgUsr = require('./Config.gs');
  var _dbUsr = require('./DatabaseService.gs');
  var _authzUsr = require('./AuthorizationService.gs');
  var mmuNewUuid_ = _cfgUsr.mmuNewUuid;
  var mmuNormalizeBoolean_ = _cfgUsr.mmuNormalizeBoolean;
  var mmuNormalizeEmail_ = _cfgUsr.mmuNormalizeEmail;
  var mmuRepoReadAll_ = _dbUsr.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbUsr.mmuRepoGetById;
  var mmuRepoInsert_ = _dbUsr.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbUsr.mmuRepoUpdate;
  var mmuRepoSoftDeactivate_ = _dbUsr.mmuRepoSoftDeactivate;
  var MMU_ROLES = _authzUsr.MMU_ROLES;
  var mmuAuthError_ = _authzUsr.mmuAuthError;
  var mmuRequireUser_ = _authzUsr.mmuRequireUser;
  var mmuRequireRole_ = _authzUsr.mmuRequireRole;
  var mmuIsUserInOfficerScope_ = _authzUsr.mmuIsUserInOfficerScope;
  var mmuRequireRecordScope_ = _authzUsr.mmuRequireRecordScope;
  var mmuSanitizeUserForClient_ = _authzUsr.mmuSanitizeUserForClient;
}

/**
 * Mengembalikan daftar pengguna sesuai hak akses & scope pemanggil.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listUsers(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var actor = ctx.user;
    var allUsers = mmuRepoReadAll_('USERS', opts);

    var filtered = allUsers.filter(function (u) {
      if (actor.role === MMU_ROLES.MANAGER) {
        return true;
      }
      if (actor.role === MMU_ROLES.OFFICER) {
        return mmuIsUserInOfficerScope_(actor, u.user_id, opts);
      }
      return u.user_id === actor.user_id;
    }).map(mmuSanitizeUserForClient_);

    return {
      ok: true,
      data: { users: filtered },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_USERS_FAILED', message: err.message || 'Gagal memuat daftar pengguna.' },
      requestId: requestId
    };
  }
}

/**
 * Membaca detail satu pengguna dengan pemeriksaan scope di backend.
 * @param {string} sessionToken
 * @param {string} targetUserId
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getUserById(sessionToken, targetUserId, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var target = mmuRepoGetById_('USERS', targetUserId, opts);
    if (!target) {
      return {
        ok: false,
        data: null,
        error: { code: 'USER_NOT_FOUND', message: 'Pengguna tidak ditemukan.' },
        requestId: requestId
      };
    }

    mmuRequireRecordScope_(ctx.user, 'USER', target, 'READ', opts);

    return {
      ok: true,
      data: { user: mmuSanitizeUserForClient_(target) },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'GET_USER_FAILED', message: err.message || 'Gagal membaca data pengguna.' },
      requestId: requestId
    };
  }
}

/**
 * Membuat pengguna baru (hanya Manager/Admin).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createUser(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    if (!payload || typeof payload !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Payload pengguna tidak valid.');
    }

    var fullName = String(payload.full_name || '').trim();
    var email = mmuNormalizeEmail_(payload.email);
    var role = String(payload.role || '').trim().toUpperCase();

    if (!fullName) {
      throw mmuAuthError_('INVALID_INPUT', 'Nama lengkap wajib diisi.');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw mmuAuthError_('INVALID_INPUT', 'Format email tidak valid.');
    }
    if (!MMU_ROLES[role]) {
      throw mmuAuthError_('INVALID_ROLE', 'Role harus MANAGER, OFFICER, atau TECHNICIAN.');
    }

    var existingUsers = mmuRepoReadAll_('USERS', opts);
    for (var i = 0; i < existingUsers.length; i++) {
      if (mmuNormalizeEmail_(existingUsers[i].email) === email) {
        throw mmuAuthError_('DUPLICATE_EMAIL', 'Email sudah terdaftar di direktori pengguna.');
      }
    }

    var created = mmuRepoInsert_('USERS', {
      full_name: fullName,
      email: email,
      role: role,
      discipline: String(payload.discipline || '').trim(),
      team_id: String(payload.team_id || '').trim(),
      supervisor_user_id: String(payload.supervisor_user_id || '').trim(),
      telegram_chat_id: '',
      telegram_username: '',
      telegram_link_status: 'UNLINKED',
      active: payload.active !== undefined ? mmuNormalizeBoolean_(payload.active) : true,
      notification_enabled: payload.notification_enabled !== undefined
        ? mmuNormalizeBoolean_(payload.notification_enabled)
        : false,
      created_by: ctx.user.user_id,
      updated_by: ctx.user.user_id
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'USER_CREATED',
      entity_type: 'USER',
      entity_id: created.user_id,
      before_json: '{}',
      after_json: JSON.stringify(mmuSanitizeUserForClient_(created)),
      reason: String(payload.reason || 'Penambahan pengguna baru oleh Manager')
    }, opts);

    return {
      ok: true,
      data: { user: mmuSanitizeUserForClient_(created) },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_USER_FAILED', message: err.message || 'Gagal membuat pengguna.' },
      requestId: requestId
    };
  }
}

/**
 * Memperbarui profil atau role pengguna (hanya Manager/Admin) beserta audit log.
 * @param {string} sessionToken
 * @param {string} targetUserId
 * @param {Object} patch
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function updateUser(sessionToken, targetUserId, patch, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    var existing = mmuRepoGetById_('USERS', targetUserId, opts);
    if (!existing) {
      throw mmuAuthError_('USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    }

    if (!patch || typeof patch !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Patch pembaruan tidak valid.');
    }

    var safePatch = { updated_by: ctx.user.user_id };
    var allowedFields = [
      'full_name', 'email', 'role', 'discipline', 'team_id',
      'supervisor_user_id', 'active', 'notification_enabled'
    ];

    for (var i = 0; i < allowedFields.length; i++) {
      var field = allowedFields[i];
      if (patch[field] === undefined) {
        continue;
      }
      if (field === 'email') {
        var normEmail = mmuNormalizeEmail_(patch.email);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
          throw mmuAuthError_('INVALID_INPUT', 'Format email tidak valid.');
        }
        var allUsers = mmuRepoReadAll_('USERS', opts);
        for (var u = 0; u < allUsers.length; u++) {
          if (allUsers[u].user_id !== targetUserId && mmuNormalizeEmail_(allUsers[u].email) === normEmail) {
            throw mmuAuthError_('DUPLICATE_EMAIL', 'Email sudah digunakan pengguna lain.');
          }
        }
        safePatch.email = normEmail;
      } else if (field === 'role') {
        var nextRole = String(patch.role || '').trim().toUpperCase();
        if (!MMU_ROLES[nextRole]) {
          throw mmuAuthError_('INVALID_ROLE', 'Role tidak valid.');
        }
        safePatch.role = nextRole;
      } else if (field === 'active' || field === 'notification_enabled') {
        safePatch[field] = mmuNormalizeBoolean_(patch[field]);
      } else {
        safePatch[field] = String(patch[field]).trim();
      }
    }

    var updated = mmuRepoUpdate_('USERS', targetUserId, safePatch, opts);
    var roleChanged = safePatch.role && safePatch.role !== existing.role;

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: roleChanged ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: JSON.stringify(mmuSanitizeUserForClient_(existing)),
      after_json: JSON.stringify(mmuSanitizeUserForClient_(updated)),
      reason: String(patch.reason || 'Pembaruan data pengguna oleh Manager')
    }, opts);

    return {
      ok: true,
      data: { user: mmuSanitizeUserForClient_(updated) },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'UPDATE_USER_FAILED', message: err.message || 'Gagal memperbarui pengguna.' },
      requestId: requestId
    };
  }
}

/**
 * Menonaktifkan pengguna (soft-delete) — hanya Manager/Admin.
 * @param {string} sessionToken
 * @param {string} targetUserId
 * @param {string=} reason
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function deactivateUser(sessionToken, targetUserId, reason, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    if (targetUserId === ctx.user.user_id) {
      throw mmuAuthError_('SELF_DEACTIVATE_BLOCKED', 'Manager tidak dapat menonaktifkan akunnya sendiri.');
    }

    var existing = mmuRepoGetById_('USERS', targetUserId, opts);
    if (!existing) {
      throw mmuAuthError_('USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    }

    var updated = mmuRepoSoftDeactivate_('USERS', targetUserId, ctx.user.user_id, '', opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'USER_DEACTIVATED',
      entity_type: 'USER',
      entity_id: targetUserId,
      before_json: JSON.stringify(mmuSanitizeUserForClient_(existing)),
      after_json: JSON.stringify(mmuSanitizeUserForClient_(updated)),
      reason: String(reason || 'Penonaktifan pengguna oleh Manager')
    }, opts);

    return {
      ok: true,
      data: { user: mmuSanitizeUserForClient_(updated) },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'DEACTIVATE_USER_FAILED', message: err.message || 'Gagal menonaktifkan pengguna.' },
      requestId: requestId
    };
  }
}

/**
 * Helper setup awal dari GAS IDE untuk mendaftarkan Manager pertama secara aman
 * ketika tabel USERS masih kosong dari Manager aktif.
 * @param {string} fullName
 * @param {string} emailInput
 * @param {string=} discipline
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function bootstrapInitialManager_(fullName, emailInput, discipline, options) {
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
          error: { code: 'FORBIDDEN', message: 'Bootstrap Manager hanya boleh dijalankan oleh pemilik script di GAS IDE.' },
          requestId: requestId
        };
      }
    }
    var email = mmuNormalizeEmail_(emailInput);
    var name = String(fullName || '').trim();
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        data: null,
        error: { code: 'INVALID_INPUT', message: 'Nama lengkap dan email valid wajib diisi.' },
        requestId: requestId
      };
    }

    var users = mmuRepoReadAll_('USERS', opts);
    var activeManagers = users.filter(function (u) {
      return u.role === MMU_ROLES.MANAGER && mmuNormalizeBoolean_(u.active);
    });
    if (activeManagers.length > 0) {
      return {
        ok: false,
        data: null,
        error: {
          code: 'MANAGER_ALREADY_EXISTS',
          message: 'Sudah ada Manager aktif di USERS. Gunakan createUser oleh Manager yang ada.'
        },
        requestId: requestId
      };
    }

    var created = mmuRepoInsert_('USERS', {
      full_name: name,
      email: email,
      role: MMU_ROLES.MANAGER,
      discipline: String(discipline || 'ALL').trim(),
      team_id: 'TEAM_MAINT',
      supervisor_user_id: '',
      telegram_chat_id: '',
      telegram_username: '',
      telegram_link_status: 'UNLINKED',
      active: true,
      notification_enabled: false,
      created_by: 'SYSTEM_BOOTSTRAP',
      updated_by: 'SYSTEM_BOOTSTRAP'
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: 'SYSTEM_BOOTSTRAP',
      action: 'USER_BOOTSTRAPPED',
      entity_type: 'USER',
      entity_id: created.user_id,
      before_json: '{}',
      after_json: JSON.stringify(mmuSanitizeUserForClient_(created)),
      reason: 'Inisialisasi Manager awal dari GAS IDE'
    }, opts);

    return {
      ok: true,
      data: { user: mmuSanitizeUserForClient_(created) },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'BOOTSTRAP_FAILED', message: err.message || 'Gagal melakukan bootstrap Manager.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    listUsers: listUsers,
    getUserById: getUserById,
    createUser: createUser,
    updateUser: updateUser,
    deactivateUser: deactivateUser,
    bootstrapInitialManager: bootstrapInitialManager_
  };
}
