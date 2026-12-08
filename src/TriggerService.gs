/**
 * MMU — Idempotent Time-Driven Trigger Setup & Runner (Stage 6).
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgTrg = require('./Config.gs');
  var _tgTrg = require('./TelegramService.gs');
  var _ntfTrg = require('./NotificationService.gs');
  var _recTrg = require('./RecurringService.gs');
  var mmuNewUuid = _cfgTrg.mmuNewUuid;
  var pollTelegramUpdates = _tgTrg.pollTelegramUpdates;
  var scheduleReminders = _ntfTrg.scheduleReminders;
  var processNotificationQueue = _ntfTrg.processNotificationQueue;
  var generateDueRecurringTasks = _recTrg.generateDueRecurringTasks;
}

/**
 * Fungsi trigger periodik untuk polling Telegram, pengingat, antrean notifikasi, dan recurring tasks.
 */
function runScheduledMmuJobs() {
  pollTelegramUpdates();
  generateDueRecurringTasks();
  scheduleReminders();
  processNotificationQueue();
}

/**
 * Menyiapkan installable time-driven triggers secara idempotent (tidak menduplikasi trigger yang sudah ada).
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function setupStage6Triggers(options) {
  var requestId = mmuNewUuid();
  var opts = options || {};
  try {
    var scriptApp = opts.scriptApp || (typeof ScriptApp !== 'undefined' ? ScriptApp : null);
    if (!scriptApp) {
      throw new Error('ScriptApp tidak tersedia.');
    }

    var existing = scriptApp.getProjectTriggers();
    var existingHandlers = {};
    existing.forEach(function (tr) {
      existingHandlers[tr.getHandlerFunction()] = true;
    });

    var created = [];
    var unchanged = [];

    var specs = [
      { handler: 'pollTelegramUpdates', everyMinutes: 1 },
      { handler: 'runScheduledMmuJobs', everyMinutes: 5 }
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
    runScheduledMmuJobs: runScheduledMmuJobs,
    setupStage6Triggers: setupStage6Triggers
  };
}
