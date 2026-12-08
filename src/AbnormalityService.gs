/**
 * MMU — Abnormality & Improvement Reporting + Officer Triage (Stage 5).
 * Pelaporan mandiri tidak memberikan otorisasi pekerjaan berisiko tinggi tanpa izin kerja/LOTO.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgAbn = require('./Config.gs');
  var _dbAbn = require('./DatabaseService.gs');
  var _authzAbn = require('./AuthorizationService.gs');
  var _tskAbn = require('./TaskService.gs');
  var mmuNewUuid_ = _cfgAbn.mmuNewUuid;
  var mmuRepoReadAll_ = _dbAbn.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbAbn.mmuRepoGetById;
  var mmuRepoInsert_ = _dbAbn.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbAbn.mmuRepoUpdate;
  var MMU_ROLES = _authzAbn.MMU_ROLES;
  var mmuAuthError_ = _authzAbn.mmuAuthError;
  var mmuRequireUser_ = _authzAbn.mmuRequireUser;
  var mmuRequireRole_ = _authzAbn.mmuRequireRole;
  var createTask = _tskAbn.createTask;
}

/**
 * Mengirim laporan abnormalitas atau ide perbaikan oleh user aktif (termasuk Teknisi tanpa task).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function submitAbnormalityReport(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    if (!payload || typeof payload !== 'object') {
      throw mmuAuthError_('INVALID_INPUT', 'Payload laporan abnormalitas tidak valid.');
    }

    var reportType = String(payload.report_type || 'ABNORMALITY').trim().toUpperCase();
    var location = String(payload.equipment_location || '').trim();
    var description = String(payload.description || '').trim();
    var severity = String(payload.severity || 'NORMAL').trim().toUpperCase();

    if (['ABNORMALITY', 'IMPROVEMENT'].indexOf(reportType) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Tipe laporan harus ABNORMALITY atau IMPROVEMENT.');
    }
    if (!location) throw mmuAuthError_('INVALID_INPUT', 'Lokasi/peralatan wajib diisi.');
    if (!description) throw mmuAuthError_('INVALID_INPUT', 'Deskripsi temuan wajib diisi.');

    var created = mmuRepoInsert_('ABNORMALITY_REPORTS', {
      reported_by: ctx.user.user_id,
      report_type: reportType,
      equipment_location: location,
      description: description,
      observed_condition: String(payload.observed_condition || '').trim(),
      severity: severity,
      suggested_action: String(payload.suggested_action || '').trim(),
      drive_file_id: String(payload.drive_file_id || '').trim(),
      status: 'OPEN',
      triaged_by: '',
      triage_note: '',
      created_task_id: ''
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'ABNORMALITY_REPORTED',
      entity_type: 'ABNORMALITY_REPORT',
      entity_id: created.report_id,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: 'Laporan mandiri ' + reportType
    }, opts);

    return {
      ok: true,
      data: {
        report: created,
        safetyNotice: 'Laporan tercatat untuk triase Officer. Jangan melakukan pekerjaan berisiko tinggi tanpa izin kerja & LOTO.'
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'SUBMIT_ABNORMALITY_FAILED', message: err.message || 'Gagal mengirim laporan.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil daftar laporan abnormalitas sesuai role.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listAbnormalityReports(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var all = mmuRepoReadAll_('ABNORMALITY_REPORTS', opts);
    var scoped = ctx.user.role === MMU_ROLES.TECHNICIAN
      ? all.filter(function (r) { return r.reported_by === ctx.user.user_id; })
      : all;
    return {
      ok: true,
      data: { reports: scoped },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_ABNORMALITY_FAILED', message: err.message || 'Gagal memuat laporan.' },
      requestId: requestId
    };
  }
}

/**
 * Triase laporan abnormalitas oleh Officer atau Manager (PRD 5.6).
 * @param {string} sessionToken
 * @param {string} reportId
 * @param {string} decision ('ACCEPT_CREATE_TASK' | 'REJECT' | 'DUPLICATE' | 'REQUEST_CLARIFICATION')
 * @param {Object=} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function triageAbnormalityReport(sessionToken, reportId, decision, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  var extra = payload || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    var report = mmuRepoGetById_('ABNORMALITY_REPORTS', reportId, opts);
    if (!report) throw mmuAuthError_('NOT_FOUND', 'Laporan abnormalitas tidak ditemukan.');

    var dec = String(decision || '').trim().toUpperCase();
    var note = String(extra.triage_note || extra.reason || '').trim();
    var createdTaskId = '';
    var nextStatus = '';

    if (dec === 'ACCEPT_CREATE_TASK') {
      var taskRes = createTask(sessionToken, {
        title: String(extra.title || ('Tindak Lanjut: ' + report.equipment_location)).trim(),
        description: report.description,
        category: String(extra.category || 'Corrective Maintenance').trim(),
        equipment_location: report.equipment_location,
        priority: String(extra.priority || report.severity || 'NORMAL').trim().toUpperCase(),
        primary_pic_user_id: extra.primary_pic_user_id,
        due_at: extra.due_at,
        source_type: 'ABNORMALITY',
        source_reference_id: reportId,
        safety_notes: String(extra.safety_notes || 'Periksa izin kerja & isolasi LOTO sebelum eksekusi.').trim()
      }, opts);
      if (!taskRes.ok) {
        throw mmuAuthError_(taskRes.error.code, taskRes.error.message);
      }
      createdTaskId = taskRes.data.task.task_id;
      nextStatus = 'ACCEPTED_TASK_CREATED';
    } else if (dec === 'REJECT' || dec === 'DUPLICATE' || dec === 'REQUEST_CLARIFICATION') {
      if (!note) {
        throw mmuAuthError_('REASON_REQUIRED', 'Catatan/alasan triase wajib diisi untuk keputusan ' + dec + '.');
      }
      nextStatus = dec === 'REJECT' ? 'REJECTED'
        : dec === 'DUPLICATE' ? 'DUPLICATE'
        : 'CLARIFICATION_REQUESTED';
    } else {
      throw mmuAuthError_('INVALID_INPUT', 'Keputusan triase tidak dikenali.');
    }

    var updated = mmuRepoUpdate_('ABNORMALITY_REPORTS', reportId, {
      status: nextStatus,
      triaged_by: ctx.user.user_id,
      triage_note: note || ('Diterima menjadi task ' + createdTaskId),
      created_task_id: createdTaskId || report.created_task_id
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'ABNORMALITY_TRIAGED',
      entity_type: 'ABNORMALITY_REPORT',
      entity_id: reportId,
      before_json: JSON.stringify({ status: report.status }),
      after_json: JSON.stringify({ status: nextStatus, created_task_id: createdTaskId }),
      reason: note || dec
    }, opts);

    return {
      ok: true,
      data: { report: updated, createdTaskId: createdTaskId || null },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'TRIAGE_FAILED', message: err.message || 'Gagal melakukan triase laporan.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    submitAbnormalityReport: submitAbnormalityReport,
    listAbnormalityReports: listAbnormalityReports,
    triageAbnormalityReport: triageAbnormalityReport
  };
}
