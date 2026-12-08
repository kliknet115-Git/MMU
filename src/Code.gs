/**
 * MMU — Stage 0 Proof of Concept (Project Setup & Auth Verification ONLY).
 * Tidak berisi fitur aplikasi, akses Spreadsheet, atau integrasi Telegram.
 */

/**
 * Entry point Web App untuk Stage 0 PoC.
 * @return {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('PoC_Identity')
    .setTitle('MMU — Stage 0 Auth & GAS PoC')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Menguji konektivitas GAS dan ketersediaan identitas pengguna di server.
 * Catatan keamanan: Jangan pernah menerima email/role dari client.
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function stage0AuthProbe() {
  var requestId = Utilities.getUuid();
  try {
    var activeEmail = '';
    var effectiveEmail = '';

    try {
      activeEmail = Session.getActiveUser().getEmail() || '';
    } catch (activeErr) {
      activeEmail = '';
    }

    try {
      effectiveEmail = Session.getEffectiveUser().getEmail() || '';
    } catch (effectiveErr) {
      effectiveEmail = '';
    }

    var nowWib = Utilities.formatDate(
      new Date(),
      'Asia/Jakarta',
      "yyyy-MM-dd'T'HH:mm:ssXXX"
    );

    return {
      ok: true,
      data: {
        stage: 'STAGE_0_POC',
        scriptTimeZone: Session.getScriptTimeZone(),
        serverTimeWib: nowWib,
        activeUserEmailAvailable: Boolean(activeEmail),
        activeUserEmail: activeEmail || null,
        effectiveUserEmailAvailable: Boolean(effectiveEmail),
        effectiveUserDomain: effectiveEmail.indexOf('@') > -1
          ? effectiveEmail.split('@')[1]
          : null
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'STAGE0_PROBE_FAILED',
        message: 'Gagal menjalankan verifikasi identitas Stage 0 di server.'
      },
      requestId: requestId
    };
  }
}
