/**
 * MMU — Web App Entrypoint & Server Controller (Stage 2).
 * Seluruh endpoint bisnis wajib melewati verifikasi sesi & otorisasi backend.
 */

/**
 * Entry point Web App. Tidak mengirim data bisnis apa pun sebelum autentikasi.
 * @return {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('MMU — Maintenance Monitoring Update')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Helper template GAS untuk menyertakan file HTML/CSS/JS parsial.
 * @param {string} filename
 * @return {string}
 */
function include_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Stage 0 PoC probe (dipertahankan untuk diagnostik internal).
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function stage0AuthProbe_() {
  var requestId = Utilities.getUuid();
  try {
    var activeEmail = '';
    var effectiveEmail = '';
    try { activeEmail = Session.getActiveUser().getEmail() || ''; } catch (e1) { activeEmail = ''; }
    try { effectiveEmail = Session.getEffectiveUser().getEmail() || ''; } catch (e2) { effectiveEmail = ''; }
    return {
      ok: true,
      data: {
        stage: 'STAGE_2_READY',
        scriptTimeZone: Session.getScriptTimeZone(),
        serverTimeWib: mmuFormatWibIso_(),
        activeUserEmailAvailable: Boolean(activeEmail),
        effectiveUserEmailAvailable: Boolean(effectiveEmail)
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: 'PROBE_FAILED', message: 'Gagal menjalankan diagnostik server.' },
      requestId: requestId
    };
  }
}

// === STAGE 2: AUTHENTICATION ENDPOINTS ===

function authRequestOtp(email) {
  return requestEmailOtp_(email);
}

function authVerifyOtp(email, otpCode, challengeId) {
  return verifyEmailOtp_(email, otpCode, challengeId);
}

function authLoginPassword(email, password) {
  return loginWithPassword_(email, password);
}

function authSetUserPassword(sessionToken, targetUserId, newPassword) {
  return setUserPassword(sessionToken, targetUserId, newPassword);
}

function authChangeMyPassword(sessionToken, currentPassword, newPassword) {
  return changeMyPassword(sessionToken, currentPassword, newPassword);
}

function authGetSession(sessionToken) {
  return getCurrentSession(sessionToken);
}

function authLogout(sessionToken) {
  return logoutSession(sessionToken);
}

// === STAGE 2: USER DIRECTORY ENDPOINTS (RBAC ENFORCED) ===

function userList(sessionToken) {
  return listUsers(sessionToken);
}

function userGetById(sessionToken, targetUserId) {
  return getUserById(sessionToken, targetUserId);
}

function userCreate(sessionToken, payload) {
  return createUser(sessionToken, payload);
}

function userUpdate(sessionToken, targetUserId, patch) {
  return updateUser(sessionToken, targetUserId, patch);
}

function userDeactivate(sessionToken, targetUserId, reason) {
  return deactivateUser(sessionToken, targetUserId, reason);
}

// === STAGE 4: TARGET & TASK MANAGEMENT ENDPOINTS ===

function targetList(sessionToken) {
  return listTargets(sessionToken);
}

function targetCreate(sessionToken, payload) {
  return createTarget(sessionToken, payload);
}

function targetUpdate(sessionToken, targetId, patch) {
  return updateTarget(sessionToken, targetId, patch);
}

function taskList(sessionToken, filter) {
  return listTasks(sessionToken, filter);
}

function taskGetDetail(sessionToken, taskId) {
  return getTaskDetail(sessionToken, taskId);
}

function taskCreate(sessionToken, payload) {
  return createTask(sessionToken, payload);
}

function taskUpdate(sessionToken, taskId, patch) {
  return updateTask(sessionToken, taskId, patch);
}

function taskTransitionStatus(sessionToken, taskId, toStatus, payload) {
  return transitionTaskStatus(sessionToken, taskId, toStatus, payload);
}

function taskAddSupporter(sessionToken, taskId, supporterUserId, roleOnTask) {
  return addTaskSupporter(sessionToken, taskId, supporterUserId, roleOnTask);
}

// === STAGE 5: MY WORK, BLOCKERS, ABNORMALITY, CHECKLIST, EVIDENCE, RECURRING ===

function executionGetMyWork(sessionToken) {
  return getMyWorkGrouped(sessionToken);
}

function executionAddProgress(sessionToken, taskId, progressPercent, note) {
  return addTaskProgressUpdate(sessionToken, taskId, progressPercent, note);
}

function executionSaveChecklist(sessionToken, taskId, responses) {
  return saveTaskChecklistResponses(sessionToken, taskId, responses);
}

function executionUploadEvidence(sessionToken, taskId, filePayload) {
  return uploadTaskEvidence(sessionToken, taskId, filePayload);
}

function blockerCreate(sessionToken, payload) {
  return createBlocker(sessionToken, payload);
}

function blockerList(sessionToken) {
  return listBlockers(sessionToken);
}

function blockerUpdateStatus(sessionToken, blockerId, toStatus, resolutionNote) {
  return updateBlockerStatus(sessionToken, blockerId, toStatus, resolutionNote);
}

function abnormalitySubmit(sessionToken, payload) {
  return submitAbnormalityReport(sessionToken, payload);
}

function abnormalityList(sessionToken) {
  return listAbnormalityReports(sessionToken);
}

function abnormalityTriage(sessionToken, reportId, decision, payload) {
  return triageAbnormalityReport(sessionToken, reportId, decision, payload);
}

function recurringCreate(sessionToken, payload) {
  return createRecurringTemplate(sessionToken, payload);
}

// === STAGE 6: TELEGRAM PAIRING & NOTIFICATION STATUS ===

function telegramGeneratePairingCode(sessionToken) {
  return generateTelegramPairingCode(sessionToken);
}

function telegramDisconnect(sessionToken, targetUserId) {
  return disconnectTelegram(sessionToken, targetUserId);
}

function telegramGetAdminStatus(sessionToken) {
  return getNotificationAdminStatus(sessionToken);
}

function telegramSendTestReminder(sessionToken, messageText) {
  var ctx = mmuRequireUser_(sessionToken);
  mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER]);
  var queued = enqueueNotification_({
    idempotency_key: 'MANUAL_TEST:' + ctx.user.user_id + ':' + Date.now(),
    recipient_user_id: ctx.user.user_id,
    event_type: 'MANUAL_TEST',
    entity_type: 'SYSTEM',
    entity_id: 'TEST',
    message_text: String(messageText || '[MMU] Pesan uji Telegram Stage 6.')
  });
  var processed = processNotificationQueue_();
  return { ok: true, data: { queued: queued, processed: processed.data }, error: null, requestId: mmuNewUuid_() };
}

// === STAGE 7: WEEKLY & MONTHLY PERFORMANCE REVIEWS ===

function performanceWeeklySummary(sessionToken, subjectUserId, periodStart, periodEnd) {
  return getWeeklyReviewSummary(sessionToken, subjectUserId, periodStart, periodEnd);
}

function performanceListReviews(sessionToken) {
  return listPerformanceReviews(sessionToken);
}

function performanceCreateReview(sessionToken, payload) {
  return createPerformanceReview(sessionToken, payload);
}

function performanceAddComment(sessionToken, reviewId, commentText) {
  return addEmployeeReviewComment(sessionToken, reviewId, commentText);
}

function performanceFinalizeReview(sessionToken, reviewId) {
  return finalizePerformanceReview(sessionToken, reviewId);
}

function performanceCreateCoaching(sessionToken, payload) {
  return createCoachingNote(sessionToken, payload);
}
