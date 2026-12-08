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
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Stage 0 PoC probe (dipertahankan untuk diagnostik internal).
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function stage0AuthProbe() {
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
        serverTimeWib: mmuFormatWibIso(),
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
  return requestEmailOtp(email);
}

function authVerifyOtp(email, otpCode, challengeId) {
  return verifyEmailOtp(email, otpCode, challengeId);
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
