/**
 * MMU — Task Management, State Machine, Supporters, & Audit Service (Stage 4).
 * Mematuhi state machine PRD 5.3; OVERDUE selalu dihitung secara turunan (derived) dan tidak pernah disimpan sebagai status.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgTsk = require('./Config.gs');
  var _dbTsk = require('./DatabaseService.gs');
  var _authzTsk = require('./AuthorizationService.gs');
  var mmuNewUuid = _cfgTsk.mmuNewUuid;
  var mmuFormatWibIso = _cfgTsk.mmuFormatWibIso;
  var mmuNormalizeBoolean = _cfgTsk.mmuNormalizeBoolean;
  var mmuRepoReadAll = _dbTsk.mmuRepoReadAll;
  var mmuRepoGetById = _dbTsk.mmuRepoGetById;
  var mmuRepoInsert = _dbTsk.mmuRepoInsert;
  var mmuRepoUpdate = _dbTsk.mmuRepoUpdate;
  var mmuOpenSpreadsheet = _dbTsk.mmuOpenSpreadsheet;
  var MMU_ROLES = _authzTsk.MMU_ROLES;
  var mmuAuthError = _authzTsk.mmuAuthError;
  var mmuRequireUser = _authzTsk.mmuRequireUser;
  var mmuRequireRole = _authzTsk.mmuRequireRole;
  var mmuIsUserInOfficerScope = _authzTsk.mmuIsUserInOfficerScope;
  var mmuRequireRecordScope = _authzTsk.mmuRequireRecordScope;
}

var MMU_TASK_CATEGORIES = [
  'Preventive Maintenance',
  'Corrective Maintenance',
  'Breakdown',
  'Routine Inspection',
  'Vendor Repair',
  'Project / Improvement',
  'Other Maintenance Activity'
];

var MMU_TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'];

var MMU_TASK_STATUSES = [
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'BLOCKED',
  'SUBMITTED',
  'VERIFIED',
  'REWORK',
  'CANCELLED'
];

var MMU_ALLOWED_TASK_TRANSITIONS = {
  OPEN: ['ACKNOWLEDGED', 'CANCELLED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['BLOCKED', 'SUBMITTED'],
  BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
  SUBMITTED: ['VERIFIED', 'REWORK'],
  REWORK: ['IN_PROGRESS', 'SUBMITTED'],
  VERIFIED: [],
  CANCELLED: []
};

/**
 * Menentukan flag turunan OVERDUE berdasarkan due_at dan status (tidak pernah disimpan sebagai status).
 * @param {Object} task
 * @param {string=} nowIso
 * @return {boolean}
 */
function mmuIsTaskOverdue(task, nowIso) {
  if (!task || !task.due_at) {
    return false;
  }
  if (task.status === 'VERIFIED' || task.status === 'CANCELLED') {
    return false;
  }
  var refIso = nowIso || mmuFormatWibIso();
  return String(task.due_at) < String(refIso);
}

/**
 * Menambahkan metadata turunan (is_overdue & nama PIC/Officer) untuk tampilan.
 * @param {Object} task
 * @param {Object<string, Object>} userMap
 * @param {string} nowIso
 * @return {Object}
 */
function mmuDecorateTask(task, userMap, nowIso) {
  var pic = userMap[task.primary_pic_user_id];
  var officer = userMap[task.assigned_officer_user_id];
  return Object.assign({}, task, {
    is_overdue: mmuIsTaskOverdue(task, nowIso),
    primary_pic_name: pic ? pic.full_name : task.primary_pic_user_id,
    assigned_officer_name: officer ? officer.full_name : task.assigned_officer_user_id
  });
}

/**
 * Membaca seluruh task yang boleh diakses oleh user sesuai role & scope.
 * @param {string} sessionToken
 * @param {Object=} filter
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listTasks(sessionToken, filter, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    var actor = ctx.user;
    var allTasks = mmuRepoReadAll('TASKS', opts);
    var users = mmuRepoReadAll('USERS', opts);
    var userMap = {};
    users.forEach(function (u) { userMap[u.user_id] = u; });

    var scoped = allTasks.filter(function (t) {
      if (actor.role === MMU_ROLES.MANAGER) return true;
      if (actor.role === MMU_ROLES.OFFICER) {
        return t.assigned_officer_user_id === actor.user_id ||
          mmuIsUserInOfficerScope(actor, t.primary_pic_user_id, opts);
      }
      return t.primary_pic_user_id === actor.user_id;
    });

    if (filter && typeof filter === 'object') {
      if (filter.status) {
        scoped = scoped.filter(function (t) { return t.status === filter.status; });
      }
      if (filter.target_id) {
        scoped = scoped.filter(function (t) { return t.target_id === filter.target_id; });
      }
    }

    var nowIso = mmuFormatWibIso();
    var decorated = scoped.map(function (t) {
      return mmuDecorateTask(t, userMap, nowIso);
    });

    return {
      ok: true,
      data: { tasks: decorated },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_TASKS_FAILED', message: err.message || 'Gagal memuat daftar tugas.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil detail tugas beserta riwayat TASK_UPDATES & TASK_SUPPORTERS.
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getTaskDetail(sessionToken, taskId, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    var task = mmuRepoGetById('TASKS', taskId, opts);
    if (!task) {
      throw mmuAuthError('NOT_FOUND', 'Tugas tidak ditemukan.');
    }

    mmuRequireRecordScope(ctx.user, 'TASK', task, 'READ', opts);

    var users = mmuRepoReadAll('USERS', opts);
    var userMap = {};
    users.forEach(function (u) { userMap[u.user_id] = u; });

    var updates = mmuRepoReadAll('TASK_UPDATES', opts).filter(function (u) {
      return u.task_id === taskId;
    });

    var supporters = [];
    var ss = mmuOpenSpreadsheet(opts);
    if (ss.getSheetByName('TASK_SUPPORTERS')) {
      supporters = mmuRepoReadAll('TASK_SUPPORTERS', opts)
        .filter(function (s) { return s.task_id === taskId; })
        .map(function (s) {
          var u = userMap[s.user_id];
          return Object.assign({}, s, { full_name: u ? u.full_name : s.user_id });
        });
    }

    return {
      ok: true,
      data: {
        task: mmuDecorateTask(task, userMap, mmuFormatWibIso()),
        updates: updates,
        supporters: supporters
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'GET_TASK_FAILED', message: err.message || 'Gagal membaca detail tugas.' },
      requestId: requestId
    };
  }
}

/**
 * Membuat task baru dengan tepat satu primary PIC (Manager atau Officer sesuai scope).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createTask(sessionToken, payload, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    mmuRequireRole(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    if (!payload || typeof payload !== 'object') {
      throw mmuAuthError('INVALID_INPUT', 'Payload tugas tidak valid.');
    }

    var title = String(payload.title || '').trim();
    var category = String(payload.category || 'Preventive Maintenance').trim();
    var priority = String(payload.priority || 'NORMAL').trim().toUpperCase();
    var picId = String(payload.primary_pic_user_id || '').trim();
    var dueAt = String(payload.due_at || '').trim();

    if (!title) throw mmuAuthError('INVALID_INPUT', 'Judul tugas wajib diisi.');
    if (MMU_TASK_CATEGORIES.indexOf(category) === -1) {
      throw mmuAuthError('INVALID_INPUT', 'Kategori tugas tidak valid.');
    }
    if (MMU_TASK_PRIORITIES.indexOf(priority) === -1) {
      throw mmuAuthError('INVALID_INPUT', 'Prioritas harus LOW, NORMAL, HIGH, atau CRITICAL.');
    }
    if (!picId) throw mmuAuthError('INVALID_INPUT', 'Setiap tugas wajib memiliki tepat satu PIC utama.');
    if (!dueAt) throw mmuAuthError('INVALID_INPUT', 'Batas waktu (due_at) wajib diisi.');

    var picUser = mmuRepoGetById('USERS', picId, opts);
    if (!picUser || !mmuNormalizeBoolean(picUser.active)) {
      throw mmuAuthError('INVALID_PIC', 'PIC utama tidak ditemukan atau berstatus nonaktif.');
    }

    var officerId = String(payload.assigned_officer_user_id || '').trim();
    if (ctx.user.role === MMU_ROLES.OFFICER) {
      if (!mmuIsUserInOfficerScope(ctx.user, picId, opts)) {
        throw mmuAuthError('FORBIDDEN', 'Officer hanya dapat menugaskan PIC di dalam lingkup timnya.');
      }
      officerId = ctx.user.user_id;
    } else if (!officerId) {
      officerId = picUser.supervisor_user_id || ctx.user.user_id;
    }

    var targetId = String(payload.target_id || '').trim();
    if (targetId) {
      var target = mmuRepoGetById('TARGETS', targetId, opts);
      if (!target) {
        throw mmuAuthError('INVALID_TARGET', 'Target tertaut tidak ditemukan.');
      }
    }

    var created = mmuRepoInsert('TASKS', {
      title: title,
      description: String(payload.description || '').trim(),
      category: category,
      equipment_location: String(payload.equipment_location || '').trim(),
      priority: priority,
      status: 'OPEN',
      primary_pic_user_id: picId,
      assigned_officer_user_id: officerId,
      target_id: targetId,
      start_at: String(payload.start_at || mmuFormatWibIso()).trim(),
      due_at: dueAt,
      submitted_at: '',
      verified_at: '',
      verified_by: '',
      source_type: String(payload.source_type || 'MANUAL').trim(),
      source_reference_id: String(payload.source_reference_id || '').trim(),
      checklist_required: mmuNormalizeBoolean(payload.checklist_required),
      safety_notes: String(payload.safety_notes || '').trim(),
      cancel_reason: '',
      created_by: ctx.user.user_id,
      updated_by: ctx.user.user_id
    }, opts);

    mmuRepoInsert('TASK_UPDATES', {
      task_id: created.task_id,
      user_id: ctx.user.user_id,
      update_type: 'CREATED',
      progress_percent: 0,
      note: 'Tugas dibuat dan ditugaskan ke ' + picUser.full_name,
      from_status: '',
      to_status: 'OPEN'
    }, opts);

    mmuRepoInsert('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'TASK_CREATED',
      entity_type: 'TASK',
      entity_id: created.task_id,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: String(payload.reason || 'Pembuatan tugas baru')
    }, opts);

    // Opsional supporters jika tabel TASK_SUPPORTERS sudah diinisialisasi
    if (Array.isArray(payload.supporter_user_ids) && payload.supporter_user_ids.length > 0) {
      var ss = mmuOpenSpreadsheet(opts);
      if (ss.getSheetByName('TASK_SUPPORTERS')) {
        var seen = {};
        payload.supporter_user_ids.forEach(function (supIdRaw) {
          var supId = String(supIdRaw || '').trim();
          if (!supId || supId === picId || seen[supId]) return;
          var supUser = mmuRepoGetById('USERS', supId, opts);
          if (!supUser || !mmuNormalizeBoolean(supUser.active)) return;
          seen[supId] = true;
          mmuRepoInsert('TASK_SUPPORTERS', {
            task_id: created.task_id,
            user_id: supId,
            role_on_task: 'SUPPORTER',
            created_by: ctx.user.user_id
          }, opts);
        });
      }
    }

    return {
      ok: true,
      data: { task: created },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_TASK_FAILED', message: err.message || 'Gagal membuat tugas.' },
      requestId: requestId
    };
  }
}

/**
 * Memperbarui detail, prioritas, PIC, atau tenggat waktu task (Manager / Officer sesuai scope).
 * Perubahan owner/deadline wajib disertai alasan dan dicatat ke AUDIT_LOG & TASK_UPDATES.
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {Object} patch
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function updateTask(sessionToken, taskId, patch, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    var existing = mmuRepoGetById('TASKS', taskId, opts);
    if (!existing) {
      throw mmuAuthError('NOT_FOUND', 'Tugas tidak ditemukan.');
    }

    mmuRequireRecordScope(ctx.user, 'TASK', existing, 'CHANGE_OWNER_DEADLINE', opts);

    if (!patch || typeof patch !== 'object') {
      throw mmuAuthError('INVALID_INPUT', 'Patch pembaruan tugas tidak valid.');
    }

    if (patch.status !== undefined) {
      throw mmuAuthError('INVALID_INPUT', 'Gunakan transitionTaskStatus() untuk mengubah status tugas.');
    }

    var ownerChanged = patch.primary_pic_user_id !== undefined &&
      String(patch.primary_pic_user_id).trim() !== existing.primary_pic_user_id;
    var officerChanged = patch.assigned_officer_user_id !== undefined &&
      String(patch.assigned_officer_user_id).trim() !== existing.assigned_officer_user_id;
    var deadlineChanged = patch.due_at !== undefined &&
      String(patch.due_at).trim() !== String(existing.due_at);

    var reason = String(patch.reason || '').trim();
    if ((ownerChanged || officerChanged || deadlineChanged) && !reason) {
      throw mmuAuthError('REASON_REQUIRED', 'Perubahan PIC, Officer, atau tenggat waktu wajib menyertakan alasan.');
    }

    var safePatch = { updated_by: ctx.user.user_id };
    if (patch.title !== undefined) {
      var t = String(patch.title).trim();
      if (!t) throw mmuAuthError('INVALID_INPUT', 'Judul tugas tidak boleh kosong.');
      safePatch.title = t;
    }
    if (patch.description !== undefined) safePatch.description = String(patch.description).trim();
    if (patch.equipment_location !== undefined) safePatch.equipment_location = String(patch.equipment_location).trim();
    if (patch.safety_notes !== undefined) safePatch.safety_notes = String(patch.safety_notes).trim();
    if (patch.due_at !== undefined) safePatch.due_at = String(patch.due_at).trim();

    if (patch.category !== undefined) {
      var cat = String(patch.category).trim();
      if (MMU_TASK_CATEGORIES.indexOf(cat) === -1) throw mmuAuthError('INVALID_INPUT', 'Kategori tidak valid.');
      safePatch.category = cat;
    }
    if (patch.priority !== undefined) {
      var prio = String(patch.priority).trim().toUpperCase();
      if (MMU_TASK_PRIORITIES.indexOf(prio) === -1) throw mmuAuthError('INVALID_INPUT', 'Prioritas tidak valid.');
      safePatch.priority = prio;
    }
    if (patch.primary_pic_user_id !== undefined) {
      var nextPicId = String(patch.primary_pic_user_id).trim();
      var nextPic = mmuRepoGetById('USERS', nextPicId, opts);
      if (!nextPic || !mmuNormalizeBoolean(nextPic.active)) {
        throw mmuAuthError('INVALID_PIC', 'PIC pengganti tidak ditemukan atau nonaktif.');
      }
      if (ctx.user.role === MMU_ROLES.OFFICER && !mmuIsUserInOfficerScope(ctx.user, nextPicId, opts)) {
        throw mmuAuthError('FORBIDDEN', 'Officer tidak dapat memindahkan tugas ke luar lingkup timnya.');
      }
      safePatch.primary_pic_user_id = nextPicId;
    }
    if (patch.assigned_officer_user_id !== undefined) {
      if (ctx.user.role !== MMU_ROLES.MANAGER) {
        throw mmuAuthError('FORBIDDEN', 'Hanya Manager yang dapat mengalihkan Officer penanggung jawab.');
      }
      safePatch.assigned_officer_user_id = String(patch.assigned_officer_user_id).trim();
    }

    var updated = mmuRepoUpdate('TASKS', taskId, safePatch, opts);
    var auditAction = ownerChanged ? 'TASK_OWNER_CHANGED'
      : deadlineChanged ? 'TASK_DEADLINE_CHANGED'
      : (patch.priority !== undefined && patch.priority !== existing.priority) ? 'TASK_PRIORITY_CHANGED'
      : 'TASK_UPDATED';

    mmuRepoInsert('TASK_UPDATES', {
      task_id: taskId,
      user_id: ctx.user.user_id,
      update_type: auditAction,
      progress_percent: '',
      note: reason || 'Pembaruan detail tugas',
      from_status: existing.status,
      to_status: existing.status
    }, opts);

    mmuRepoInsert('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: auditAction,
      entity_type: 'TASK',
      entity_id: taskId,
      before_json: JSON.stringify(existing),
      after_json: JSON.stringify(updated),
      reason: reason || 'Pembaruan detail tugas'
    }, opts);

    return {
      ok: true,
      data: { task: updated },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'UPDATE_TASK_FAILED', message: err.message || 'Gagal memperbarui tugas.' },
      requestId: requestId
    };
  }
}

/**
 * Menjalankan transisi status tugas sesuai State Machine PRD 5.3.
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {string} toStatusInput
 * @param {Object=} payload ({ note, reason, progress_percent })
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function transitionTaskStatus(sessionToken, taskId, toStatusInput, payload, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  var extra = payload || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    var existing = mmuRepoGetById('TASKS', taskId, opts);
    if (!existing) {
      throw mmuAuthError('NOT_FOUND', 'Tugas tidak ditemukan.');
    }

    var toStatus = String(toStatusInput || '').trim().toUpperCase();
    if (toStatus === 'OVERDUE') {
      throw mmuAuthError('INVALID_STATUS', 'OVERDUE adalah flag turunan, bukan status tugas yang disimpan.');
    }
    if (MMU_TASK_STATUSES.indexOf(toStatus) === -1) {
      throw mmuAuthError('INVALID_STATUS', 'Status tujuan tidak dikenali: ' + toStatus);
    }

    var allowedNext = MMU_ALLOWED_TASK_TRANSITIONS[existing.status] || [];
    if (allowedNext.indexOf(toStatus) === -1) {
      throw mmuAuthError(
        'INVALID_STATUS_TRANSITION',
        'Transisi dari ' + existing.status + ' ke ' + toStatus + ' tidak diizinkan oleh aturan PRD.'
      );
    }

    // Cek otorisasi role berdasarkan jenis transisi
    var actionType = 'UPDATE_PROGRESS';
    if (toStatus === 'VERIFIED' || toStatus === 'REWORK') {
      actionType = 'VERIFY';
    } else if (toStatus === 'CANCELLED') {
      actionType = 'CANCEL';
    }
    mmuRequireRecordScope(ctx.user, 'TASK', existing, actionType, opts);

    var reason = String(extra.reason || extra.note || '').trim();
    if ((toStatus === 'REWORK' || toStatus === 'CANCELLED') && !reason) {
      throw mmuAuthError('REASON_REQUIRED', 'Status ' + toStatus + ' wajib menyertakan alasan yang jelas.');
    }

    // Stage 5: Wajibkan respons checklist jika checklist_required === true saat SUBMITTED
    if (toStatus === 'SUBMITTED' && mmuNormalizeBoolean(existing.checklist_required)) {
      var ssChk = mmuOpenSpreadsheet(opts);
      if (ssChk.getSheetByName('TASK_CHECKLIST_RESPONSES')) {
        var responses = mmuRepoReadAll('TASK_CHECKLIST_RESPONSES', opts).filter(function (r) {
          return r.task_id === taskId && String(r.response_value || '').trim() !== '';
        });
        if (responses.length === 0) {
          throw mmuAuthError('CHECKLIST_REQUIRED', 'Tugas ini mewajibkan pengisian checklist sebelum dikirim untuk verifikasi.');
        }
        if (ssChk.getSheetByName('CHECKLIST_ITEMS') && extra.checklist_template_id) {
          var reqItems = mmuRepoReadAll('CHECKLIST_ITEMS', opts).filter(function (it) {
            return it.checklist_template_id === extra.checklist_template_id &&
              mmuNormalizeBoolean(it.active) &&
              mmuNormalizeBoolean(it.required);
          });
          var answeredIds = {};
          responses.forEach(function (r) { answeredIds[r.checklist_item_id] = true; });
          for (var ci = 0; ci < reqItems.length; ci++) {
            if (!answeredIds[reqItems[ci].checklist_item_id]) {
              throw mmuAuthError(
                'CHECKLIST_REQUIRED',
                'Item checklist wajib belum diisi: ' + reqItems[ci].item_text
              );
            }
          }
        }
      }
    }

    var nowIso = mmuFormatWibIso();
    var patch = {
      status: toStatus,
      updated_by: ctx.user.user_id
    };
    if (toStatus === 'SUBMITTED') {
      patch.submitted_at = nowIso;
    } else if (toStatus === 'VERIFIED') {
      patch.verified_at = nowIso;
      patch.verified_by = ctx.user.user_id;
    } else if (toStatus === 'CANCELLED') {
      patch.cancel_reason = reason;
    }

    var updated = mmuRepoUpdate('TASKS', taskId, patch, opts);

    mmuRepoInsert('TASK_UPDATES', {
      task_id: taskId,
      user_id: ctx.user.user_id,
      update_type: 'STATUS_CHANGE',
      progress_percent: extra.progress_percent !== undefined ? Number(extra.progress_percent) : '',
      note: reason || ('Status berubah menjadi ' + toStatus),
      from_status: existing.status,
      to_status: toStatus
    }, opts);

    var auditAction = toStatus === 'VERIFIED' ? 'TASK_VERIFIED'
      : toStatus === 'REWORK' ? 'TASK_REWORK'
      : toStatus === 'CANCELLED' ? 'TASK_CANCELLED'
      : 'TASK_STATUS_CHANGED';

    mmuRepoInsert('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: auditAction,
      entity_type: 'TASK',
      entity_id: taskId,
      before_json: JSON.stringify({ status: existing.status }),
      after_json: JSON.stringify({ status: toStatus }),
      reason: reason || ('Transisi status ke ' + toStatus)
    }, opts);

    return {
      ok: true,
      data: { task: updated },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'TASK_TRANSITION_FAILED', message: err.message || 'Gagal mengubah status tugas.' },
      requestId: requestId
    };
  }
}

/**
 * Menambahkan pendukung tugas (supporter) ke tabel TASK_SUPPORTERS.
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {string} supporterUserId
 * @param {string=} roleOnTask
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function addTaskSupporter(sessionToken, taskId, supporterUserId, roleOnTask, options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser(sessionToken, opts);
    var task = mmuRepoGetById('TASKS', taskId, opts);
    if (!task) throw mmuAuthError('NOT_FOUND', 'Tugas tidak ditemukan.');

    mmuRequireRecordScope(ctx.user, 'TASK', task, 'CHANGE_OWNER_DEADLINE', opts);

    var supId = String(supporterUserId || '').trim();
    if (!supId) throw mmuAuthError('INVALID_INPUT', 'ID pendukung wajib diisi.');
    if (supId === task.primary_pic_user_id) {
      throw mmuAuthError('INVALID_INPUT', 'PIC utama tidak perlu ditambahkan sebagai pendukung.');
    }

    var supUser = mmuRepoGetById('USERS', supId, opts);
    if (!supUser || !mmuNormalizeBoolean(supUser.active)) {
      throw mmuAuthError('INVALID_INPUT', 'Pengguna pendukung tidak ditemukan atau nonaktif.');
    }

    var existingSupporters = mmuRepoReadAll('TASK_SUPPORTERS', opts);
    var alreadyExists = existingSupporters.some(function (s) {
      return s.task_id === taskId && s.user_id === supId;
    });
    if (alreadyExists) {
      throw mmuAuthError('DUPLICATE_SUPPORTER', 'Pengguna tersebut sudah menjadi pendukung tugas ini.');
    }

    var created = mmuRepoInsert('TASK_SUPPORTERS', {
      task_id: taskId,
      user_id: supId,
      role_on_task: String(roleOnTask || 'SUPPORTER').trim(),
      created_by: ctx.user.user_id
    }, opts);

    mmuRepoInsert('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'TASK_SUPPORTER_ADDED',
      entity_type: 'TASK',
      entity_id: taskId,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: 'Penambahan pendukung tugas'
    }, opts);

    return {
      ok: true,
      data: { supporter: created },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'ADD_SUPPORTER_FAILED', message: err.message || 'Gagal menambah pendukung tugas.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_TASK_CATEGORIES: MMU_TASK_CATEGORIES,
    MMU_TASK_PRIORITIES: MMU_TASK_PRIORITIES,
    MMU_TASK_STATUSES: MMU_TASK_STATUSES,
    MMU_ALLOWED_TASK_TRANSITIONS: MMU_ALLOWED_TASK_TRANSITIONS,
    mmuIsTaskOverdue: mmuIsTaskOverdue,
    listTasks: listTasks,
    getTaskDetail: getTaskDetail,
    createTask: createTask,
    updateTask: updateTask,
    transitionTaskStatus: transitionTaskStatus,
    addTaskSupporter: addTaskSupporter
  };
}
