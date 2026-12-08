/**
 * MMU — Target Management Service (Stage 4).
 * Manager membuat target terukur dan menugaskan Officer owner.
 * Progres target dihitung sesuai measurement_type masing-masing.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgTgt = require('./Config.gs');
  var _dbTgt = require('./DatabaseService.gs');
  var _authzTgt = require('./AuthorizationService.gs');
  var mmuNewUuid_ = _cfgTgt.mmuNewUuid;
  var mmuNormalizeBoolean_ = _cfgTgt.mmuNormalizeBoolean;
  var mmuRepoReadAll_ = _dbTgt.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbTgt.mmuRepoGetById;
  var mmuRepoInsert_ = _dbTgt.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbTgt.mmuRepoUpdate;
  var MMU_ROLES = _authzTgt.MMU_ROLES;
  var mmuAuthError_ = _authzTgt.mmuAuthError;
  var mmuRequireUser_ = _authzTgt.mmuRequireUser;
  var mmuRequireRole_ = _authzTgt.mmuRequireRole;
  var mmuRequireRecordScope_ = _authzTgt.mmuRequireRecordScope;
}

var MMU_TARGET_TYPES = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'IMPROVEMENT'];
var MMU_TARGET_MEASUREMENT_TYPES = ['NUMERIC', 'COMPLETION', 'PERCENTAGE'];
var MMU_TARGET_STATUSES = ['DRAFT', 'ACTIVE', 'AT_RISK', 'ACHIEVED', 'MISSED', 'CANCELLED'];

/**
 * Menghitung progress_percent sesuai measurement_type (PRD 5.2).
 * Tidak pernah menyimpulkan dari task anak secara diam-diam.
 * @param {string} measurementType
 * @param {number} baselineValue
 * @param {number} targetValue
 * @param {number} actualValue
 * @return {number}
 */
function mmuComputeTargetProgress_(measurementType, baselineValue, targetValue, actualValue) {
  var type = String(measurementType || 'NUMERIC').toUpperCase();
  var base = Number(baselineValue || 0);
  var target = Number(targetValue || 0);
  var actual = Number(actualValue || 0);

  if (!isFinite(base)) base = 0;
  if (!isFinite(target)) target = 0;
  if (!isFinite(actual)) actual = 0;

  var pct = 0;
  if (type === 'PERCENTAGE') {
    if (base === 0 && target === 100) {
      pct = actual;
    } else if (target !== base) {
      pct = ((actual - base) / (target - base)) * 100;
    }
  } else if (type === 'COMPLETION') {
    if (target <= 0) {
      pct = actual > 0 ? 100 : 0;
    } else {
      pct = (actual / target) * 100;
    }
  } else {
    // NUMERIC
    if (target !== base) {
      pct = ((actual - base) / (target - base)) * 100;
    } else if (actual >= target && target > 0) {
      pct = 100;
    }
  }

  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return Math.round(pct * 10) / 10;
}

/**
 * Memvalidasi owner target harus user aktif (Officer atau Manager).
 * @param {string} ownerUserId
 * @param {Object=} options
 * @return {Object}
 */
function mmuRequireValidTargetOwner_(ownerUserId, options) {
  var ownerId = String(ownerUserId || '').trim();
  if (!ownerId) {
    throw mmuAuthError_('INVALID_INPUT', 'Owner target wajib diisi.');
  }
  var owner = mmuRepoGetById_('USERS', ownerId, options);
  if (!owner || !mmuNormalizeBoolean_(owner.active)) {
    throw mmuAuthError_('INVALID_OWNER', 'Owner target tidak ditemukan atau tidak aktif.');
  }
  if (owner.role !== MMU_ROLES.OFFICER && owner.role !== MMU_ROLES.MANAGER) {
    throw mmuAuthError_('INVALID_OWNER', 'Owner target harus memiliki role OFFICER atau MANAGER.');
  }
  return owner;
}

/**
 * Mengambil daftar target sesuai scope role pemanggil.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listTargets(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var actor = ctx.user;
    var allTargets = mmuRepoReadAll_('TARGETS', opts);
    var users = mmuRepoReadAll_('USERS', opts);
    var userMap = {};
    users.forEach(function (u) { userMap[u.user_id] = u; });

    var visibleTargets = allTargets;
    if (actor.role === MMU_ROLES.OFFICER) {
      visibleTargets = allTargets.filter(function (tg) {
        return tg.owner_user_id === actor.user_id;
      });
    } else if (actor.role === MMU_ROLES.TECHNICIAN) {
      var myTaskTargetIds = {};
      mmuRepoReadAll_('TASKS', opts).forEach(function (t) {
        if (t.primary_pic_user_id === actor.user_id && t.target_id) {
          myTaskTargetIds[t.target_id] = true;
        }
      });
      visibleTargets = allTargets.filter(function (tg) {
        return Boolean(myTaskTargetIds[tg.target_id]);
      });
    }

    var enriched = visibleTargets.map(function (tg) {
      var owner = userMap[tg.owner_user_id];
      return Object.assign({}, tg, {
        owner_name: owner ? owner.full_name : tg.owner_user_id
      });
    });

    return {
      ok: true,
      data: { targets: enriched },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_TARGETS_FAILED', message: err.message || 'Gagal memuat target.' },
      requestId: requestId
    };
  }
}

/**
 * Membuat target departemen baru (hanya Manager).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createTarget(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    if (!payload || typeof payload !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Payload target tidak valid.');
    }

    var title = String(payload.title || '').trim();
    var targetType = String(payload.target_type || 'MONTHLY').trim().toUpperCase();
    var measurementType = String(payload.measurement_type || 'NUMERIC').trim().toUpperCase();
    var status = String(payload.status || 'ACTIVE').trim().toUpperCase();
    var periodStart = String(payload.period_start || '').trim();
    var periodEnd = String(payload.period_end || '').trim();

    if (!title) {
      throw mmuAuthError_('INVALID_INPUT', 'Judul target wajib diisi.');
    }
    if (MMU_TARGET_TYPES.indexOf(targetType) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Tipe target tidak valid.');
    }
    if (MMU_TARGET_MEASUREMENT_TYPES.indexOf(measurementType) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Metode pengukuran target harus NUMERIC, COMPLETION, atau PERCENTAGE.');
    }
    if (MMU_TARGET_STATUSES.indexOf(status) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Status target tidak valid.');
    }
    if (!periodStart || !periodEnd) {
      throw mmuAuthError_('INVALID_INPUT', 'Tanggal mulai dan batas periode target wajib diisi.');
    }

    mmuRequireValidTargetOwner_(payload.owner_user_id, opts);

    var baselineVal = Number(payload.baseline_value || 0);
    var targetVal = Number(payload.target_value !== undefined ? payload.target_value : 100);
    var actualVal = Number(payload.actual_value || 0);
    if (!isFinite(targetVal) || targetVal < 0) {
      throw mmuAuthError_('INVALID_INPUT', 'Nilai target harus berupa angka valid.');
    }

    var progressPct = mmuComputeTargetProgress_(measurementType, baselineVal, targetVal, actualVal);

    var created = mmuRepoInsert_('TARGETS', {
      title: title,
      description: String(payload.description || '').trim(),
      target_type: targetType,
      owner_user_id: String(payload.owner_user_id).trim(),
      period_start: periodStart,
      period_end: periodEnd,
      measurement_type: measurementType,
      unit: String(payload.unit || '').trim(),
      baseline_value: baselineVal,
      target_value: targetVal,
      actual_value: actualVal,
      progress_percent: progressPct,
      status: status,
      parent_target_id: String(payload.parent_target_id || '').trim(),
      created_by: ctx.user.user_id,
      updated_by: ctx.user.user_id
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'TARGET_CREATED',
      entity_type: 'TARGET',
      entity_id: created.target_id,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: String(payload.reason || 'Pembuatan target departemen oleh Manager')
    }, opts);

    return {
      ok: true,
      data: { target: created },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_TARGET_FAILED', message: err.message || 'Gagal membuat target.' },
      requestId: requestId
    };
  }
}

/**
 * Memperbarui target (hanya Manager) beserta audit log before/after dan alasan.
 * @param {string} sessionToken
 * @param {string} targetId
 * @param {Object} patch
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function updateTarget(sessionToken, targetId, patch, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var existing = mmuRepoGetById_('TARGETS', targetId, opts);
    if (!existing) {
      throw mmuAuthError_('NOT_FOUND', 'Target tidak ditemukan.');
    }

    mmuRequireRecordScope_(ctx.user, 'TARGET', existing, 'UPDATE', opts);

    if (!patch || typeof patch !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Data pembaruan target tidak valid.');
    }

    var safePatch = { updated_by: ctx.user.user_id };
    var ownerChanged = patch.owner_user_id !== undefined && String(patch.owner_user_id).trim() !== existing.owner_user_id;
    var deadlineChanged = patch.period_end !== undefined && String(patch.period_end).trim() !== String(existing.period_end);
    var cancelled = patch.status !== undefined && String(patch.status).trim().toUpperCase() === 'CANCELLED';

    if ((ownerChanged || deadlineChanged || cancelled) && !String(patch.reason || '').trim()) {
      throw mmuAuthError_('REASON_REQUIRED', 'Perubahan owner, tenggat waktu, atau pembatalan target wajib menyertakan alasan.');
    }

    if (patch.title !== undefined) {
      var nextTitle = String(patch.title).trim();
      if (!nextTitle) throw mmuAuthError_('INVALID_INPUT', 'Judul target tidak boleh kosong.');
      safePatch.title = nextTitle;
    }
    if (patch.description !== undefined) safePatch.description = String(patch.description).trim();
    if (patch.unit !== undefined) safePatch.unit = String(patch.unit).trim();
    if (patch.period_start !== undefined) safePatch.period_start = String(patch.period_start).trim();
    if (patch.period_end !== undefined) safePatch.period_end = String(patch.period_end).trim();

    if (patch.owner_user_id !== undefined) {
      mmuRequireValidTargetOwner_(patch.owner_user_id, opts);
      safePatch.owner_user_id = String(patch.owner_user_id).trim();
    }
    if (patch.target_type !== undefined) {
      var tt = String(patch.target_type).trim().toUpperCase();
      if (MMU_TARGET_TYPES.indexOf(tt) === -1) throw mmuAuthError_('INVALID_INPUT', 'Tipe target tidak valid.');
      safePatch.target_type = tt;
    }
    if (patch.measurement_type !== undefined) {
      var mt = String(patch.measurement_type).trim().toUpperCase();
      if (MMU_TARGET_MEASUREMENT_TYPES.indexOf(mt) === -1) throw mmuAuthError_('INVALID_INPUT', 'Metode pengukuran tidak valid.');
      safePatch.measurement_type = mt;
    }
    if (patch.status !== undefined) {
      var st = String(patch.status).trim().toUpperCase();
      if (MMU_TARGET_STATUSES.indexOf(st) === -1) throw mmuAuthError_('INVALID_INPUT', 'Status target tidak valid.');
      safePatch.status = st;
    }

    if (patch.baseline_value !== undefined) safePatch.baseline_value = Number(patch.baseline_value);
    if (patch.target_value !== undefined) safePatch.target_value = Number(patch.target_value);
    if (patch.actual_value !== undefined) safePatch.actual_value = Number(patch.actual_value);

    var mType = safePatch.measurement_type || existing.measurement_type;
    var baseVal = safePatch.baseline_value !== undefined ? safePatch.baseline_value : existing.baseline_value;
    var tgtVal = safePatch.target_value !== undefined ? safePatch.target_value : existing.target_value;
    var actVal = safePatch.actual_value !== undefined ? safePatch.actual_value : existing.actual_value;
    safePatch.progress_percent = mmuComputeTargetProgress_(mType, baseVal, tgtVal, actVal);

    var updated = mmuRepoUpdate_('TARGETS', targetId, safePatch, opts);
    var auditAction = cancelled ? 'TARGET_CANCELLED'
      : ownerChanged ? 'TARGET_OWNER_CHANGED'
      : 'TARGET_UPDATED';

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: auditAction,
      entity_type: 'TARGET',
      entity_id: targetId,
      before_json: JSON.stringify(existing),
      after_json: JSON.stringify(updated),
      reason: String(patch.reason || 'Pembaruan target oleh Manager')
    }, opts);

    return {
      ok: true,
      data: { target: updated },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'UPDATE_TARGET_FAILED', message: err.message || 'Gagal memperbarui target.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_TARGET_TYPES: MMU_TARGET_TYPES,
    MMU_TARGET_MEASUREMENT_TYPES: MMU_TARGET_MEASUREMENT_TYPES,
    MMU_TARGET_STATUSES: MMU_TARGET_STATUSES,
    mmuComputeTargetProgress: mmuComputeTargetProgress_,
    listTargets: listTargets,
    createTarget: createTarget,
    updateTarget: updateTarget
  };
}
