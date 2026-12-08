/**
 * MMU — Idempotent Time-Driven Trigger Setup & Runner (Stage 6).
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgTrg = require('./Config.gs');
  var _tgTrg = require('./TelegramService.gs');
  var _ntfTrg = require('./NotificationService.gs');
  var _recTrg = require('./RecurringService.gs');
  var mmuNewUuid_ = _cfgTrg.mmuNewUuid;
  var pollTelegramUpdates_ = _tgTrg.pollTelegramUpdates;
  var scheduleReminders_ = _ntfTrg.scheduleReminders;
  var processNotificationQueue_ = _ntfTrg.processNotificationQueue;
  var generateDueRecurringTasks_ = _recTrg.generateDueRecurringTasks;
}

/**
 * Fungsi trigger periodik untuk polling Telegram, pengingat, antrean notifikasi, dan recurring tasks.
 */
function runScheduledMmuJobs_() {
  pollTelegramUpdates_();
  generateDueRecurringTasks_();
  scheduleReminders_();
  processNotificationQueue_();
}

/**
 * Menyiapkan installable time-driven triggers secara idempotent (tidak menduplikasi trigger yang sudah ada).
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function setupStage6Triggers_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var scriptApp = opts.scriptApp || (typeof ScriptApp !== 'undefined' ? ScriptApp : null);
    if (!scriptApp) {
      throw new Error('ScriptApp tidak tersedia.');
    }

    var existing = scriptApp.getProjectTriggers();
    var existingHandlers = {};
    existing.forEach(function (tr) {
      var fnName = tr.getHandlerFunction();
      // Bersihkan trigger lama tanpa akhiran '_' hasil Stage 6 sebelum hardening
      if ((fnName === 'pollTelegramUpdates' || fnName === 'runScheduledMmuJobs') && typeof scriptApp.deleteTrigger === 'function') {
        scriptApp.deleteTrigger(tr);
        return;
      }
      existingHandlers[fnName] = true;
    });

    var created = [];
    var unchanged = [];

    var specs = [
      { handler: 'pollTelegramUpdates_', everyMinutes: 1 },
      { handler: 'runScheduledMmuJobs_', everyMinutes: 5 }
    ];

    specs.forEach(function (spec) {
      if (existingHandlers[spec.handler]) {
        unchanged.push(spec.handler);
        return;
      }
      scriptApp.newTrigger(spec.handler)
        .timeBased()
        .everyMinutes(spec.everyMinutes)
        .create();
      created.push(spec.handler);
    });

    return {
      ok: true,
      data: { created: created, unchanged: unchanged },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'TRIGGER_SETUP_FAILED', message: err.message || 'Gagal menyiapkan trigger.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    runScheduledMmuJobs: runScheduledMmuJobs_,
    setupStage6Triggers: setupStage6Triggers_
  };
}
