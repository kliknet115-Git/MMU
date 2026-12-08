/**
 * MMU — Blocker Management Service (Stage 5).
 * Hambatan wajib memiliki owner_user_id dan expected_resolution_at, dan tidak menghapus deadline/overdue task.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgBlk = require('./Config.gs');
  var _dbBlk = require('./DatabaseService.gs');
  var _authzBlk = require('./AuthorizationService.gs');
  var mmuNewUuid_ = _cfgBlk.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgBlk.mmuFormatWibIso;
  var mmuNormalizeBoolean_ = _cfgBlk.mmuNormalizeBoolean;
  var mmuRepoReadAll_ = _dbBlk.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbBlk.mmuRepoGetById;
  var mmuRepoInsert_ = _dbBlk.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbBlk.mmuRepoUpdate;
  var MMU_ROLES = _authzBlk.MMU_ROLES;
  var mmuAuthError_ = _authzBlk.mmuAuthError;
  var mmuRequireUser_ = _authzBlk.mmuRequireUser;
  var mmuIsUserInOfficerScope_ = _authzBlk.mmuIsUserInOfficerScope;
  var mmuRequireRecordScope_ = _authzBlk.mmuRequireRecordScope;
}

var MMU_BLOCKER_TYPES = [
  'material', 'tool', 'access', 'technical', 'permit', 'resource', 'vendor', 'decision', 'other'
];
var MMU_BLOCKER_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED'];

/**
 * Melaporkan hambatan pada suatu tugas (wajib owner & expected_resolution_at).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createBlocker(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    if (!payload || typeof payload !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Payload hambatan tidak valid.');
    }

    var taskId = String(payload.task_id || '').trim();
    var task = mmuRepoGetById_('TASKS', taskId, opts);
    if (!task) throw mmuAuthError_('NOT_FOUND', 'Tugas terkait tidak ditemukan.');

    mmuRequireRecordScope_(ctx.user, 'TASK', task, 'UPDATE_PROGRESS', opts);

    var blockerType = String(payload.blocker_type || 'other').trim().toLowerCase();
    var description = String(payload.description || '').trim();
    var impact = String(payload.impact || '').trim();
    var supportRequired = String(payload.support_required || '').trim();
    var ownerId = String(payload.owner_user_id || task.assigned_officer_user_id || '').trim();
    var expectedResolution = String(payload.expected_resolution_at || '').trim();

    if (MMU_BLOCKER_TYPES.indexOf(blockerType) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Tipe hambatan tidak valid.');
    }
    if (!description) throw mmuAuthError_('INVALID_INPUT', 'Deskripsi hambatan wajib diisi.');
    if (!ownerId) throw mmuAuthError_('INVALID_INPUT', 'Pemilik tindak lanjut hambatan (owner_user_id) wajib diisi.');
    if (!expectedResolution) throw mmuAuthError_('INVALID_INPUT', 'Perkiraan tanggal selesai hambatan wajib diisi.');

    var ownerUser = mmuRepoGetById_('USERS', ownerId, opts);
    if (!ownerUser || !mmuNormalizeBoolean_(ownerUser.active)) {
      throw mmuAuthError_('INVALID_INPUT', 'Owner hambatan tidak ditemukan atau nonaktif.');
    }

    var created = mmuRepoInsert_('BLOCKERS', {
      task_id: taskId,
      reported_by: ctx.user.user_id,
      blocker_type: blockerType,
      description: description,
      impact: impact,
      support_required: supportRequired,
      proposed_solution: String(payload.proposed_solution || '').trim(),
      owner_user_id: ownerId,
      expected_resolution_at: expectedResolution,
      status: 'OPEN',
      resolution_note: '',
      resolved_at: ''
    }, opts);

    // Pindahkan status task ke BLOCKED bila saat ini ACKNOWLEDGED atau IN_PROGRESS (tanpa menghapus due_at)
    if (task.status === 'ACKNOWLEDGED' || task.status === 'IN_PROGRESS') {
      mmuRepoUpdate_('TASKS', taskId, {
        status: 'BLOCKED',
        updated_by: ctx.user.user_id
      }, opts);
      mmuRepoInsert_('TASK_UPDATES', {
        task_id: taskId,
        user_id: ctx.user.user_id,
        update_type: 'BLOCKER_REPORTED',
        progress_percent: '',
        note: 'Hambatan dilaporkan (' + blockerType + '): ' + description,
        from_status: task.status,
        to_status: 'BLOCKED'
      }, opts);
    }

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'BLOCKER_CREATED',
      entity_type: 'BLOCKER',
      entity_id: created.blocker_id,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: description
    }, opts);

    return {
      ok: true,
      data: { blocker: created },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_BLOCKER_FAILED', message: err.message || 'Gagal melaporkan hambatan.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil daftar hambatan sesuai scope role pemanggil.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listBlockers(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var actor = ctx.user;
    var all = mmuRepoReadAll_('BLOCKERS', opts);

    var scoped = all;
    if (actor.role === MMU_ROLES.OFFICER) {
      scoped = all.filter(function (b) {
        return b.owner_user_id === actor.user_id ||
          b.reported_by === actor.user_id ||
          mmuIsUserInOfficerScope_(actor, b.reported_by, opts);
      });
    } else if (actor.role === MMU_ROLES.TECHNICIAN) {
      scoped = all.filter(function (b) {
        return b.reported_by === actor.user_id || b.owner_user_id === actor.user_id;
      });
    }

    return {
      ok: true,
      data: { blockers: scoped },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_BLOCKERS_FAILED', message: err.message || 'Gagal memuat daftar hambatan.' },
      requestId: requestId
    };
  }
}

/**
 * Memperbarui status penyelesaian hambatan sesuai kewenangan.
 * @param {string} sessionToken
 * @param {string} blockerId
 * @param {string} toStatusInput
 * @param {string=} resolutionNote
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function updateBlockerStatus(sessionToken, blockerId, toStatusInput, resolutionNote, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var blocker = mmuRepoGetById_('BLOCKERS', blockerId, opts);
    if (!blocker) throw mmuAuthError_('NOT_FOUND', 'Hambatan tidak ditemukan.');

    var toStatus = String(toStatusInput || '').trim().toUpperCase();
    if (MMU_BLOCKER_STATUSES.indexOf(toStatus) === -1) {
      throw mmuAuthError_('INVALID_STATUS', 'Status hambatan tidak valid.');
    }

    if (ctx.user.role === MMU_ROLES.TECHNICIAN && blocker.owner_user_id !== ctx.user.user_id) {
      throw mmuAuthError_('FORBIDDEN', 'Teknisi hanya dapat memperbarui aksi hambatan yang ditugaskan kepadanya.');
    }
    if (ctx.user.role === MMU_ROLES.OFFICER &&
      blocker.owner_user_id !== ctx.user.user_id &&
      !mmuIsUserInOfficerScope_(ctx.user, blocker.reported_by, opts)) {
      throw mmuAuthError_('FORBIDDEN', 'Hambatan berada di luar lingkup tim Officer.');
    }

    var note = String(resolutionNote || '').trim();
    if ((toStatus === 'RESOLVED' || toStatus === 'CANCELLED') && !note) {
      throw mmuAuthError_('REASON_REQUIRED', 'Catatan penyelesaian wajib diisi saat menutup hambatan.');
    }

    var patch = { status: toStatus };
    if (note) patch.resolution_note = note;
    if (toStatus === 'RESOLVED') patch.resolved_at = mmuFormatWibIso_();

    var updated = mmuRepoUpdate_('BLOCKERS', blockerId, patch, opts);
    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'BLOCKER_STATUS_UPDATED',
      entity_type: 'BLOCKER',
      entity_id: blockerId,
      before_json: JSON.stringify({ status: blocker.status }),
      after_json: JSON.stringify({ status: toStatus }),
      reason: note || 'Pembaruan status hambatan'
    }, opts);

    return {
      ok: true,
      data: { blocker: updated },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'UPDATE_BLOCKER_FAILED', message: err.message || 'Gagal memperbarui hambatan.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_BLOCKER_TYPES: MMU_BLOCKER_TYPES,
    MMU_BLOCKER_STATUSES: MMU_BLOCKER_STATUSES,
    createBlocker: createBlocker,
    listBlockers: listBlockers,
    updateBlockerStatus: updateBlockerStatus
  };
}
