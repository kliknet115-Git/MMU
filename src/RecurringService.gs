/**
 * MMU — Recurring Task Templates & Idempotent Scheduled Generation (Stage 5).
 * Mendukung aturan DAILY, WEEKLY, dan MONTHLY tanpa membuat duplikat pada periode yang sama.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgRec = require('./Config.gs');
  var _dbRec = require('./DatabaseService.gs');
  var _authzRec = require('./AuthorizationService.gs');
  var mmuNewUuid_ = _cfgRec.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgRec.mmuFormatWibIso;
  var mmuNormalizeBoolean_ = _cfgRec.mmuNormalizeBoolean;
  var mmuRepoReadAll_ = _dbRec.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbRec.mmuRepoGetById;
  var mmuRepoInsert_ = _dbRec.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbRec.mmuRepoUpdate;
  var mmuWithWriteLock_ = _dbRec.mmuWithWriteLock;
  var MMU_ROLES = _authzRec.MMU_ROLES;
  var mmuAuthError_ = _authzRec.mmuAuthError;
  var mmuRequireUser_ = _authzRec.mmuRequireUser;
  var mmuRequireRole_ = _authzRec.mmuRequireRole;
}

var MMU_RECURRING_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY'];

/**
 * Menghitung period key unik (WIB) untuk idempotency generation.
 * @param {string} frequency
 * @param {string} dateYmd ('YYYY-MM-DD')
 * @return {string}
 */
function mmuComputeRecurringPeriodKey_(frequency, dateYmd) {
  var freq = String(frequency || 'DAILY').toUpperCase();
  if (freq === 'MONTHLY') {
    return dateYmd.slice(0, 7); // YYYY-MM
  }
  if (freq === 'WEEKLY') {
    var d = new Date(dateYmd + 'T00:00:00Z');
    var dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getUTCFullYear() + '-W' + (weekNo < 10 ? '0' + weekNo : String(weekNo));
  }
  return dateYmd; // DAILY: YYYY-MM-DD
}

/**
 * Membuat template task berulang dan aturan jadwalnya (Manager / Officer).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createRecurringTemplate(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    if (!payload || !String(payload.title || '').trim()) {
      throw mmuAuthError_('INVALID_INPUT', 'Judul template wajib diisi.');
    }
    var freq = String(payload.frequency || 'DAILY').trim().toUpperCase();
    if (MMU_RECURRING_FREQUENCIES.indexOf(freq) === -1) {
      throw mmuAuthError_('INVALID_INPUT', 'Frekuensi harus DAILY, WEEKLY, atau MONTHLY.');
    }

    var tpl = mmuRepoInsert_('TASK_TEMPLATES', {
      title: String(payload.title).trim(),
      description: String(payload.description || '').trim(),
      category: String(payload.category || 'Preventive Maintenance').trim(),
      priority: String(payload.priority || 'NORMAL').trim().toUpperCase(),
      default_pic_user_id: String(payload.default_pic_user_id || '').trim(),
      default_officer_user_id: String(payload.default_officer_user_id || ctx.user.user_id).trim(),
      equipment_location: String(payload.equipment_location || '').trim(),
      checklist_template_id: String(payload.checklist_template_id || '').trim(),
      safety_notes: String(payload.safety_notes || '').trim(),
      active: true,
      created_by: ctx.user.user_id,
      updated_by: ctx.user.user_id
    }, opts);

    var startDate = String(payload.start_date || mmuFormatWibIso_().slice(0, 10)).trim();
    var rule = mmuRepoInsert_('RECURRING_RULES', {
      template_id: tpl.template_id,
      frequency: freq,
      interval_value: Number(payload.interval_value || 1),
      weekdays: String(payload.weekdays || '').trim(),
      day_of_month: payload.day_of_month !== undefined ? Number(payload.day_of_month) : '',
      start_date: startDate,
      end_date: String(payload.end_date || '').trim(),
      next_run_at: String(payload.next_run_at || startDate).trim(),
      last_generated_period: '',
      active: true
    }, opts);

    return {
      ok: true,
      data: { template: tpl, rule: rule },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_RECURRING_FAILED', message: err.message || 'Gagal membuat template berulang.' },
      requestId: requestId
    };
  }
}

/**
 * Menghasilkan task dari RECURRING_RULES yang jatuh tempo secara idempotent.
 * Aman dipanggil berulang kali oleh trigger maupun manual tanpa duplikasi.
 * @param {Object=} options ({ targetDateWib })
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function generateDueRecurringTasks_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var result = mmuWithWriteLock_(function () {
      var todayWib = opts.targetDateWib || mmuFormatWibIso_().slice(0, 10);
      var rules = mmuRepoReadAll_('RECURRING_RULES', opts);
      var existingTasks = mmuRepoReadAll_('TASKS', opts);

      var generated = [];
      var skipped = [];

      rules.forEach(function (rule) {
        if (!mmuNormalizeBoolean_(rule.active)) {
          skipped.push({ ruleId: rule.recurring_rule_id, reason: 'INACTIVE' });
          return;
        }
        var nextRunDate = String(rule.next_run_at || '').slice(0, 10);
        if (nextRunDate && nextRunDate > todayWib) {
          skipped.push({ ruleId: rule.recurring_rule_id, reason: 'NOT_DUE_YET' });
          return;
        }
        if (rule.end_date && String(rule.end_date).slice(0, 10) < todayWib) {
          skipped.push({ ruleId: rule.recurring_rule_id, reason: 'ENDED' });
          return;
        }

        var periodKey = mmuComputeRecurringPeriodKey_(rule.frequency, todayWib);
        var sourceRef = rule.recurring_rule_id + ':' + periodKey;

        // Idempotency guard 1 & 2: cek last_generated_period dan cek record TASKS yang sudah ada
        var alreadyInTasks = existingTasks.some(function (t) {
          return t.source_type === 'RECURRING' && t.source_reference_id === sourceRef;
        });
        if (rule.last_generated_period === periodKey || alreadyInTasks) {
          skipped.push({ ruleId: rule.recurring_rule_id, periodKey: periodKey, reason: 'ALREADY_GENERATED' });
          return;
        }

        var tpl = mmuRepoGetById_('TASK_TEMPLATES', rule.template_id, opts);
        if (!tpl || !mmuNormalizeBoolean_(tpl.active)) {
          skipped.push({ ruleId: rule.recurring_rule_id, reason: 'TEMPLATE_INACTIVE' });
          return;
        }

        var createdTask = mmuRepoInsert_('TASKS', {
          title: tpl.title,
          description: tpl.description,
          category: tpl.category,
          equipment_location: tpl.equipment_location,
          priority: tpl.priority,
          status: 'OPEN',
          primary_pic_user_id: tpl.default_pic_user_id,
          assigned_officer_user_id: tpl.default_officer_user_id,
          target_id: '',
          start_at: todayWib + 'T08:00:00+07:00',
          due_at: todayWib + 'T17:00:00+07:00',
          submitted_at: '',
          verified_at: '',
          verified_by: '',
          source_type: 'RECURRING',
          source_reference_id: sourceRef,
          checklist_required: Boolean(tpl.checklist_template_id),
          safety_notes: tpl.safety_notes,
          cancel_reason: '',
          created_by: 'SYSTEM_RECURRING',
          updated_by: 'SYSTEM_RECURRING'
        }, opts);

        mmuRepoUpdate_('RECURRING_RULES', rule.recurring_rule_id, {
          last_generated_period: periodKey
        }, opts);

        mmuRepoInsert_('AUDIT_LOG', {
          actor_user_id: 'SYSTEM_RECURRING',
          action: 'RECURRING_TASK_GENERATED',
          entity_type: 'TASK',
          entity_id: createdTask.task_id,
          before_json: '{}',
          after_json: JSON.stringify({ rule_id: rule.recurring_rule_id, period_key: periodKey }),
          reason: 'Generasi tugas berulang otomatis'
        }, opts);

        generated.push(createdTask);
      });

      return { todayWib: todayWib, generatedCount: generated.length, generated: generated, skipped: skipped };
    }, opts);

    return {
      ok: true,
      data: result,
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'RECURRING_GEN_FAILED', message: err.message || 'Gagal menjalankan jadwal berulang.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuComputeRecurringPeriodKey: mmuComputeRecurringPeriodKey_,
    createRecurringTemplate: createRecurringTemplate,
    generateDueRecurringTasks: generateDueRecurringTasks_
  };
}
