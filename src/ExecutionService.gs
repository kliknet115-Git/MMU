/**
 * MMU — My Work Execution, Progress Updates, Checklists, & Drive Evidence Upload (Stage 5).
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgExe = require('./Config.gs');
  var _dbExe = require('./DatabaseService.gs');
  var _authzExe = require('./AuthorizationService.gs');
  var _tskExe = require('./TaskService.gs');
  var MMU_CONFIG = _cfgExe.MMU_CONFIG;
  var mmuNewUuid_ = _cfgExe.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgExe.mmuFormatWibIso;
  var mmuNormalizeBoolean_ = _cfgExe.mmuNormalizeBoolean;
  var mmuGetDriveEvidenceFolderId_ = _cfgExe.mmuGetDriveEvidenceFolderId;
  var mmuRepoReadAll_ = _dbExe.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbExe.mmuRepoGetById;
  var mmuRepoInsert_ = _dbExe.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbExe.mmuRepoUpdate;
  var MMU_ROLES = _authzExe.MMU_ROLES;
  var mmuAuthError_ = _authzExe.mmuAuthError;
  var mmuRequireUser_ = _authzExe.mmuRequireUser;
  var mmuRequireRole_ = _authzExe.mmuRequireRole;
  var mmuRequireRecordScope_ = _authzExe.mmuRequireRecordScope;
  var mmuIsTaskOverdue_ = _tskExe.mmuIsTaskOverdue;
}

/**
 * Mengelompokkan tugas My Work berdasarkan tanggal WIB dan status (PRD 5.4).
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getMyWorkGrouped(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var actor = ctx.user;
    var nowIso = mmuFormatWibIso_();
    var todayWib = nowIso.slice(0, 10);

    var myTasks = mmuRepoReadAll_('TASKS', opts).filter(function (t) {
      return t.primary_pic_user_id === actor.user_id && t.status !== 'CANCELLED';
    });

    var groups = {
      dueToday: [],
      upcoming: [],
      inProgress: [],
      blocked: [],
      submitted: [],
      rework: [],
      verified: []
    };

    myTasks.forEach(function (t) {
      var decorated = Object.assign({}, t, { is_overdue: mmuIsTaskOverdue_(t, nowIso) });
      var dueDay = String(t.due_at || '').slice(0, 10);

      if (t.status === 'VERIFIED') {
        groups.verified.push(decorated);
      } else if (t.status === 'SUBMITTED') {
        groups.submitted.push(decorated);
      } else if (t.status === 'BLOCKED') {
        groups.blocked.push(decorated);
      } else if (t.status === 'REWORK') {
        groups.rework.push(decorated);
      } else if (t.status === 'IN_PROGRESS') {
        groups.inProgress.push(decorated);
      }

      if (t.status !== 'VERIFIED' && t.status !== 'SUBMITTED') {
        if (dueDay && dueDay <= todayWib) {
          groups.dueToday.push(decorated);
        } else if (dueDay > todayWib) {
          groups.upcoming.push(decorated);
        }
      }
    });

    return {
      ok: true,
      data: { todayWib: todayWib, groups: groups },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'MY_WORK_FAILED', message: err.message || 'Gagal memuat Kerja Saya.' },
      requestId: requestId
    };
  }
}

/**
 * Mencatat pembaruan progres & catatan kerja pada TASK_UPDATES.
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {number} progressPercent
 * @param {string} note
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function addTaskProgressUpdate(sessionToken, taskId, progressPercent, note, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var task = mmuRepoGetById_('TASKS', taskId, opts);
    if (!task) throw mmuAuthError_('NOT_FOUND', 'Tugas tidak ditemukan.');

    mmuRequireRecordScope_(ctx.user, 'TASK', task, 'UPDATE_PROGRESS', opts);

    var pct = Number(progressPercent);
    if (!isFinite(pct) || pct < 0 || pct > 100) {
      throw mmuAuthError_('INVALID_INPUT', 'Persentase progres harus antara 0 sampai 100.');
    }
    var cleanNote = String(note || '').trim();
    if (!cleanNote) {
      throw mmuAuthError_('INVALID_INPUT', 'Catatan progres kerja wajib diisi.');
    }

    var created = mmuRepoInsert_('TASK_UPDATES', {
      task_id: taskId,
      user_id: ctx.user.user_id,
      update_type: 'PROGRESS',
      progress_percent: pct,
      note: cleanNote,
      from_status: task.status,
      to_status: task.status
    }, opts);

    return {
      ok: true,
      data: { update: created },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'PROGRESS_UPDATE_FAILED', message: err.message || 'Gagal menyimpan progres.' },
      requestId: requestId
    };
  }
}

/**
 * Membuat template checklist beserta daftar item (Manager / Officer).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createChecklistTemplate(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    if (!payload || !String(payload.name || '').trim()) {
      throw mmuAuthError_('INVALID_INPUT', 'Nama template checklist wajib diisi.');
    }
    var items = Array.isArray(payload.items) ? payload.items : [];
    if (items.length === 0) {
      throw mmuAuthError_('INVALID_INPUT', 'Minimal harus ada 1 item checklist.');
    }

    var tpl = mmuRepoInsert_('CHECKLIST_TEMPLATES', {
      name: String(payload.name).trim(),
      description: String(payload.description || '').trim(),
      active: true,
      created_by: ctx.user.user_id
    }, opts);

    var createdItems = items.map(function (it, idx) {
      return mmuRepoInsert_('CHECKLIST_ITEMS', {
        checklist_template_id: tpl.checklist_template_id,
        item_order: idx + 1,
        item_text: String(it.item_text || '').trim(),
        response_type: String(it.response_type || 'PASS_FAIL').trim(),
        required: it.required !== undefined ? mmuNormalizeBoolean_(it.required) : true,
        active: true
      }, opts);
    });

    return {
      ok: true,
      data: { template: tpl, items: createdItems },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CHECKLIST_CREATE_FAILED', message: err.message || 'Gagal membuat checklist.' },
      requestId: requestId
    };
  }
}

/**
 * Menyimpan jawaban checklist tugas (upsert per item).
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {Array<Object>} responses
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function saveTaskChecklistResponses(sessionToken, taskId, responses, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var task = mmuRepoGetById_('TASKS', taskId, opts);
    if (!task) throw mmuAuthError_('NOT_FOUND', 'Tugas tidak ditemukan.');

    mmuRequireRecordScope_(ctx.user, 'TASK', task, 'UPDATE_PROGRESS', opts);

    if (!Array.isArray(responses) || responses.length === 0) {
      throw mmuAuthError_('INVALID_INPUT', 'Respons checklist tidak boleh kosong.');
    }

    var existingAll = mmuRepoReadAll_('TASK_CHECKLIST_RESPONSES', opts).filter(function (r) {
      return r.task_id === taskId;
    });
    var nowIso = mmuFormatWibIso_();
    var saved = [];

    responses.forEach(function (resp) {
      var itemId = String(resp.checklist_item_id || '').trim();
      var val = String(resp.response_value || '').trim();
      if (!itemId || !val) return;

      var prev = existingAll.find(function (r) { return r.checklist_item_id === itemId; });
      if (prev) {
        saved.push(mmuRepoUpdate_('TASK_CHECKLIST_RESPONSES', prev.response_id, {
          response_value: val,
          note: String(resp.note || '').trim(),
          responded_by: ctx.user.user_id,
          responded_at: nowIso
        }, opts));
      } else {
        saved.push(mmuRepoInsert_('TASK_CHECKLIST_RESPONSES', {
          task_id: taskId,
          checklist_item_id: itemId,
          response_value: val,
          note: String(resp.note || '').trim(),
          responded_by: ctx.user.user_id,
          responded_at: nowIso
        }, opts));
      }
    });

    return {
      ok: true,
      data: { responses: saved },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CHECKLIST_SAVE_FAILED', message: err.message || 'Gagal menyimpan checklist.' },
      requestId: requestId
    };
  }
}

/**
 * Mengunggah file bukti kerja ke folder Google Drive terkontrol (tanpa akses publik).
 * @param {string} sessionToken
 * @param {string} taskId
 * @param {Object} filePayload ({ fileName, mimeType, base64Data, updateId })
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function uploadTaskEvidence(sessionToken, taskId, filePayload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var task = mmuRepoGetById_('TASKS', taskId, opts);
    if (!task) throw mmuAuthError_('NOT_FOUND', 'Tugas tidak ditemukan.');

    mmuRequireRecordScope_(ctx.user, 'TASK', task, 'UPDATE_PROGRESS', opts);

    if (!filePayload || typeof filePayload !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Payload file tidak valid.');
    }

    var fileName = String(filePayload.fileName || '').trim().replace(/[\\/:*?"<>|]/g, '_');
    var mimeType = String(filePayload.mimeType || '').trim().toLowerCase();
    var base64Data = String(filePayload.base64Data || '').trim();

    if (!fileName) throw mmuAuthError_('INVALID_INPUT', 'Nama file wajib diisi.');
    if (MMU_CONFIG.DRIVE.ALLOWED_MIME_TYPES.indexOf(mimeType) === -1) {
      throw mmuAuthError_(
        'INVALID_FILE_TYPE',
        'Tipe file tidak diizinkan. Gunakan JPG, PNG, WEBP, atau PDF.'
      );
    }
    if (!base64Data) throw mmuAuthError_('INVALID_INPUT', 'Konten file kosong.');

    // Hitung ukuran byte dari base64 (tanpa mengandalkan ukuran dari client)
    var cleanB64 = base64Data.indexOf(',') > -1 ? base64Data.split(',')[1] : base64Data;
    var approxBytes = Math.floor((cleanB64.length * 3) / 4);
    if (approxBytes <= 0 || approxBytes > MMU_CONFIG.DRIVE.MAX_EVIDENCE_BYTES) {
      throw mmuAuthError_(
        'FILE_TOO_LARGE',
        'Ukuran file melebihi batas maksimum 5 MB.'
      );
    }

    var folderId = opts.driveFolderId || mmuGetDriveEvidenceFolderId_(opts.properties);
    var savedFile;
    if (typeof opts.saveToDrive === 'function') {
      savedFile = opts.saveToDrive({
        folderId: folderId,
        fileName: taskId + '_' + fileName,
        mimeType: mimeType,
        base64Data: cleanB64,
        byteSize: approxBytes
      });
    } else {
      var bytes = Utilities.base64Decode(cleanB64);
      var blob = Utilities.newBlob(bytes, mimeType, taskId + '_' + fileName);
      var folder = DriveApp.getFolderById(folderId);
      var driveFile = folder.createFile(blob);
      savedFile = {
        id: driveFile.getId(),
        name: driveFile.getName(),
        size: driveFile.getSize()
      };
    }

    var attachment = mmuRepoInsert_('TASK_ATTACHMENTS', {
      task_id: taskId,
      update_id: String(filePayload.updateId || '').trim(),
      drive_file_id: savedFile.id,
      file_name: savedFile.name || fileName,
      mime_type: mimeType,
      file_size: savedFile.size || approxBytes,
      uploaded_by: ctx.user.user_id,
      uploaded_at: mmuFormatWibIso_()
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'TASK_EVIDENCE_UPLOADED',
      entity_type: 'TASK',
      entity_id: taskId,
      before_json: '{}',
      after_json: JSON.stringify(attachment),
      reason: 'Unggah bukti kerja ke Drive'
    }, opts);

    return {
      ok: true,
      data: { attachment: attachment },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'EVIDENCE_UPLOAD_FAILED', message: err.message || 'Gagal mengunggah bukti kerja.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getMyWorkGrouped: getMyWorkGrouped,
    addTaskProgressUpdate: addTaskProgressUpdate,
    createChecklistTemplate: createChecklistTemplate,
    saveTaskChecklistResponses: saveTaskChecklistResponses,
    uploadTaskEvidence: uploadTaskEvidence
  };
}
