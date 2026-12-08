/**
 * MMU — Notification Queue, Reminder Scheduler, Retry, & Logging (Stage 6).
 * API_OK berarti Telegram API menerima permintaan pengiriman (BUKAN konfirmasi dibaca oleh user).
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgNtf = require('./Config.gs');
  var _dbNtf = require('./DatabaseService.gs');
  var _authzNtf = require('./AuthorizationService.gs');
  var _tgNtf = require('./TelegramService.gs');
  var MMU_CONFIG = _cfgNtf.MMU_CONFIG;
  var mmuNewUuid_ = _cfgNtf.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgNtf.mmuFormatWibIso;
  var mmuNormalizeBoolean_ = _cfgNtf.mmuNormalizeBoolean;
  var mmuRepoReadAll_ = _dbNtf.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbNtf.mmuRepoGetById;
  var mmuRepoInsert_ = _dbNtf.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbNtf.mmuRepoUpdate;
  var mmuWithWriteLock_ = _dbNtf.mmuWithWriteLock;
  var MMU_ROLES = _authzNtf.MMU_ROLES;
  var mmuNowMs_ = _authzNtf.mmuNowMs;
  var mmuRequireUser_ = _authzNtf.mmuRequireUser;
  var mmuRequireRole_ = _authzNtf.mmuRequireRole;
  var mmuGetTelegramTestConfig_ = _tgNtf.mmuGetTelegramTestConfig;
  var mmuCallTelegramApi_ = _tgNtf.mmuCallTelegramApi;
}

/**
 * Menambahkan notifikasi ke NOTIFICATION_QUEUE secara idempotent berdasarkan idempotency_key.
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ queued: boolean, notification: Object|null, reason: string }}
 */
function enqueueNotification_(payload, options) {
  var opts = options || {};
  return mmuWithWriteLock_(function () {
    var key = String(payload.idempotency_key || '').trim();
    if (!key) throw new Error('idempotency_key wajib diisi.');

    var existing = mmuRepoReadAll_('NOTIFICATION_QUEUE', opts).find(function (n) {
      return n.idempotency_key === key && n.status !== 'CANCELLED';
    });
    if (existing) {
      return { queued: false, notification: existing, reason: 'DUPLICATE_IDEMPOTENCY_KEY' };
    }

    var user = mmuRepoGetById_('USERS', payload.recipient_user_id, opts);
    if (!user || !mmuNormalizeBoolean_(user.active)) {
      return { queued: false, notification: null, reason: 'RECIPIENT_INACTIVE' };
    }

    var nowIso = mmuFormatWibIso_(new Date(mmuNowMs_(opts)));
    var created = mmuRepoInsert_('NOTIFICATION_QUEUE', {
      idempotency_key: key,
      recipient_user_id: user.user_id,
      chat_id_snapshot: String(user.telegram_chat_id || ''),
      event_type: String(payload.event_type || 'REMINDER'),
      entity_type: String(payload.entity_type || 'TASK'),
      entity_id: String(payload.entity_id || ''),
      message_text: String(payload.message_text || ''),
      scheduled_at: String(payload.scheduled_at || nowIso),
      status: 'PENDING',
      attempt_count: 0,
      next_attempt_at: nowIso,
      last_error_code: '',
      last_error_message: '',
      telegram_message_id: '',
      api_response_summary: ''
    }, opts);

    return { queued: true, notification: created, reason: 'QUEUED' };
  }, opts);
}

/**
 * Mengecek apakah waktu WIB saat ini berada di dalam jendela notifikasi (default 07:00-19:00 WIB).
 * @param {string} nowWibIso
 * @return {boolean}
 */
function mmuIsWithinNotificationWindow_(nowWibIso) {
  var hour = Number(String(nowWibIso || '').slice(11, 13));
  if (!isFinite(hour)) return true;
  return hour >= MMU_CONFIG.TELEGRAM.DEFAULT_WINDOW_START_HOUR &&
    hour < MMU_CONFIG.TELEGRAM.DEFAULT_WINDOW_END_HOUR;
}

/**
 * Menjadwalkan pengingat otomatis berdasarkan aturan PRD 6.6 (tanpa duplikasi).
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function scheduleReminders_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var nowMs = mmuNowMs_(opts);
    var nowWibIso = opts.nowWibIso || mmuFormatWibIso_(new Date(nowMs));
    var todayYmd = nowWibIso.slice(0, 10);
    var tomorrowYmd = mmuFormatWibIso_(new Date(nowMs + 86400000)).slice(0, 10);
    var inWindow = opts.ignoreWindow ? true : mmuIsWithinNotificationWindow_(nowWibIso);

    var tasks = mmuRepoReadAll_('TASKS', opts);
    var props = opts.properties || (typeof PropertiesService !== 'undefined' ? PropertiesService.getScriptProperties() : null);
    var webAppUrl = props ? String(props.getProperty(MMU_CONFIG.PROPERTY_KEYS.WEBAPP_URL) || '') : '';
    var queuedCount = 0;

    tasks.forEach(function (t) {
      if (t.status === 'VERIFIED' || t.status === 'CANCELLED') return;
      var dueYmd = String(t.due_at || '').slice(0, 10);
      if (!dueYmd) return;

      var linkSuffix = webAppUrl ? ('\nBuka MMU: ' + webAppUrl) : '';

      // 1. Due today / Due tomorrow (hanya di dalam window WIB)
      if (inWindow && dueYmd === tomorrowYmd) {
        var rTom = enqueueNotification_({
          idempotency_key: 'DUE_TOMORROW:' + t.task_id + ':' + t.primary_pic_user_id + ':' + todayYmd,
          recipient_user_id: t.primary_pic_user_id,
          event_type: 'DUE_TOMORROW',
          entity_type: 'TASK',
          entity_id: t.task_id,
          message_text: '[MMU] Pengingat Besok Jatuh Tempo: ' + t.title + ' (Batas: ' + dueYmd + ')' + linkSuffix
        }, opts);
        if (rTom.queued) queuedCount++;
      } else if (inWindow && dueYmd === todayYmd) {
        var rTod = enqueueNotification_({
          idempotency_key: 'DUE_TODAY:' + t.task_id + ':' + t.primary_pic_user_id + ':' + todayYmd,
          recipient_user_id: t.primary_pic_user_id,
          event_type: 'DUE_TODAY',
          entity_type: 'TASK',
          entity_id: t.task_id,
          message_text: '[MMU] Jatuh Tempo Hari Ini: ' + t.title + ' (Lokasi: ' + (t.equipment_location || '-') + ')' + linkSuffix
        }, opts);
        if (rTod.queued) queuedCount++;
      }

      // 2. Overdue escalation (PRD 6.6: hari 1 PIC+Officer, hari 2 Officer, hari 3+ Manager)
      if (inWindow && dueYmd < todayYmd) {
        var diffDays = Math.floor((Date.parse(todayYmd + 'T00:00:00Z') - Date.parse(dueYmd + 'T00:00:00Z')) / 86400000);
        if (diffDays === 1) {
          var rO1 = enqueueNotification_({
            idempotency_key: 'OVERDUE_1D:' + t.task_id + ':' + t.primary_pic_user_id + ':' + todayYmd,
            recipient_user_id: t.primary_pic_user_id,
            event_type: 'TASK_OVERDUE_1D',
            entity_type: 'TASK',
            entity_id: t.task_id,
            message_text: '[MMU] Tugas Terlambat 1 Hari: ' + t.title + linkSuffix
          }, opts);
          if (rO1.queued) queuedCount++;
        }
        if (diffDays >= 1 && t.assigned_officer_user_id) {
          var rOfc = enqueueNotification_({
            idempotency_key: 'OVERDUE_OFC:' + t.task_id + ':' + t.assigned_officer_user_id + ':' + todayYmd,
            recipient_user_id: t.assigned_officer_user_id,
            event_type: 'TASK_OVERDUE_OFFICER',
            entity_type: 'TASK',
            entity_id: t.task_id,
            message_text: '[MMU] Eskalasi Officer — Tugas Terlambat (' + diffDays + ' hari): ' + t.title + linkSuffix
          }, opts);
          if (rOfc.queued) queuedCount++;
        }
      }
    });

    return {
      ok: true,
      data: { todayYmd: todayYmd, inWindow: inWindow, queuedCount: queuedCount },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'SCHEDULE_REMINDERS_FAILED', message: err.message || 'Gagal menjadwalkan pengingat.' },
      requestId: requestId
    };
  }
}

/**
 * Memproses antrean NOTIFICATION_QUEUE dengan dukungan TEST_MODE, rate-limit, retry, dan NOTIFICATION_LOG.
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function processNotificationQueue_(options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var nowMs = mmuNowMs_(opts);
    var nowIso = mmuFormatWibIso_(new Date(nowMs));
    var testCfg = mmuGetTelegramTestConfig_(opts);
    var queue = mmuRepoReadAll_('NOTIFICATION_QUEUE', opts);
    var batchLimit = opts.batchLimit || 20;

    var dueItems = queue.filter(function (item) {
      if (item.status !== 'PENDING' && item.status !== 'RETRY') return false;
      if (item.next_attempt_at && String(item.next_attempt_at) > nowIso) return false;
      return true;
    }).slice(0, batchLimit);

    var summary = { processed: 0, apiOk: 0, retry: 0, failed: 0, testMode: testCfg.testMode };

    dueItems.forEach(function (item) {
      summary.processed++;
      var attemptNumber = Number(item.attempt_count || 0) + 1;
      var targetChatId = testCfg.testMode ? testCfg.testChatId : String(item.chat_id_snapshot || '').trim();

      if (!targetChatId) {
        mmuRepoUpdate_('NOTIFICATION_QUEUE', item.notification_id, {
          status: 'FAILED',
          attempt_count: attemptNumber,
          last_error_code: 'MISSING_CHAT_ID',
          last_error_message: testCfg.testMode
            ? 'MMU_TELEGRAM_TEST_CHAT_ID belum diisi saat TEST_MODE aktif.'
            : 'Pengguna belum terhubung ke Telegram.'
        }, opts);
        mmuRepoInsert_('NOTIFICATION_LOG', {
          notification_id: item.notification_id,
          attempt_number: attemptNumber,
          attempted_at: nowIso,
          http_status: 0,
          api_ok: false,
          error_code: 'MISSING_CHAT_ID',
          error_message: 'Chat ID tujuan kosong',
          telegram_message_id: '',
          duration_ms: 0
        }, opts);
        summary.failed++;
        return;
      }

      mmuRepoUpdate_('NOTIFICATION_QUEUE', item.notification_id, { status: 'PROCESSING' }, opts);

      var textToSend = testCfg.testMode
        ? '[TEST MODE -> ' + item.recipient_user_id + ']\n' + item.message_text
        : item.message_text;

      var apiRes = mmuCallTelegramApi_('sendMessage', {
        chat_id: targetChatId,
        text: textToSend
      }, opts);

      var msgId = apiRes.result && apiRes.result.message_id ? String(apiRes.result.message_id) : '';
      mmuRepoInsert_('NOTIFICATION_LOG', {
        notification_id: item.notification_id,
        attempt_number: attemptNumber,
        attempted_at: nowIso,
        http_status: apiRes.httpStatus,
        api_ok: apiRes.ok,
        error_code: apiRes.errorCode || '',
        error_message: apiRes.description || '',
        telegram_message_id: msgId,
        duration_ms: apiRes.durationMs
      }, opts);

      if (apiRes.ok) {
        mmuRepoUpdate_('NOTIFICATION_QUEUE', item.notification_id, {
          status: 'API_OK',
          attempt_count: attemptNumber,
          telegram_message_id: msgId,
          api_response_summary: 'API_OK: diterima oleh Telegram API (bukan bukti dibaca user)',
          last_error_code: '',
          last_error_message: ''
        }, opts);
        summary.apiOk++;
        return;
      }

      // Klasifikasi error permanen (400 / 403 bot diblokir atau chat invalid) vs transient (429 / 5xx / network)
      var errCodeNum = Number(apiRes.errorCode || apiRes.httpStatus || 0);
      var isPermanent = errCodeNum === 400 || errCodeNum === 403;
      if (isPermanent || attemptNumber >= MMU_CONFIG.TELEGRAM.MAX_QUEUE_ATTEMPTS) {
        mmuRepoUpdate_('NOTIFICATION_QUEUE', item.notification_id, {
          status: 'FAILED',
          attempt_count: attemptNumber,
          last_error_code: String(apiRes.errorCode || 'FAILED'),
          last_error_message: apiRes.description || 'Pengiriman gagal permanen.'
        }, opts);
        summary.failed++;
      } else {
        var waitSeconds = apiRes.retryAfter ? apiRes.retryAfter : Math.min(3600, Math.pow(2, attemptNumber) * 60);
        var nextRetryIso = mmuFormatWibIso_(new Date(nowMs + waitSeconds * 1000));
        mmuRepoUpdate_('NOTIFICATION_QUEUE', item.notification_id, {
          status: 'RETRY',
          attempt_count: attemptNumber,
          next_attempt_at: nextRetryIso,
          last_error_code: String(apiRes.errorCode || 'TRANSIENT'),
          last_error_message: apiRes.description || 'Akan dicoba ulang.'
        }, opts);
        summary.retry++;
      }
    });

    return { ok: true, data: summary, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'PROCESS_QUEUE_FAILED', message: err.message || 'Gagal memproses antrean notifikasi.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil ringkasan antrean notifikasi dan TEST_MODE untuk Manager/Admin.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getNotificationAdminStatus(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);

    var testCfg = mmuGetTelegramTestConfig_(opts);
    var queue = mmuRepoReadAll_('NOTIFICATION_QUEUE', opts);
    return {
      ok: true,
      data: {
        testMode: testCfg.testMode,
        testChatConfigured: Boolean(testCfg.testChatId),
        queueTotal: queue.length,
        recentItems: queue.slice(-15).reverse()
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'ADMIN_STATUS_FAILED', message: err.message || 'Gagal memuat status notifikasi.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    enqueueNotification: enqueueNotification_,
    mmuIsWithinNotificationWindow: mmuIsWithinNotificationWindow_,
    scheduleReminders: scheduleReminders_,
    processNotificationQueue: processNotificationQueue_,
    getNotificationAdminStatus: getNotificationAdminStatus
  };
}
