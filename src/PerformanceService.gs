/**
 * MMU — Weekly Operational Review, Monthly Performance Scorecard, & Coaching Notes (Stage 7).
 * Mengikuti bobot dan aturan PRD 5.9 secara transparan dan dapat ditelusuri ke record sumber.
 * Tidak menghasilkan rating AI otomatis, peringkat karyawan, atau keputusan disipliner otomatis.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgPerf = require('./Config.gs');
  var _dbPerf = require('./DatabaseService.gs');
  var _authzPerf = require('./AuthorizationService.gs');
  var _tskPerf = require('./TaskService.gs');
  var mmuNewUuid_ = _cfgPerf.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgPerf.mmuFormatWibIso;
  var mmuRepoReadAll_ = _dbPerf.mmuRepoReadAll;
  var mmuRepoGetById_ = _dbPerf.mmuRepoGetById;
  var mmuRepoInsert_ = _dbPerf.mmuRepoInsert;
  var mmuRepoUpdate_ = _dbPerf.mmuRepoUpdate;
  var MMU_ROLES = _authzPerf.MMU_ROLES;
  var mmuAuthError_ = _authzPerf.mmuAuthError;
  var mmuRequireUser_ = _authzPerf.mmuRequireUser;
  var mmuRequireRole_ = _authzPerf.mmuRequireRole;
  var mmuIsUserInOfficerScope_ = _authzPerf.mmuIsUserInOfficerScope;
  var mmuIsTaskOverdue_ = _tskPerf.mmuIsTaskOverdue;
}

var MMU_SCORECARD_WEIGHTS = {
  target_achievement: 0.30,
  on_time_completion: 0.20,
  work_quality: 0.20,
  initiative: 0.20,
  discipline: 0.10
};

function mmuRound1_(num) {
  return Math.round(Number(num || 0) * 10) / 10;
}

/**
 * Memvalidasi hak akses untuk melihat/mereview kinerja subjectUserId.
 * @param {Object} actor
 * @param {string} subjectUserId
 * @param {boolean} isWrite
 * @param {Object=} options
 */
function mmuAssertPerformanceScope_(actor, subjectUserId, isWrite, options) {
  if (!subjectUserId) {
    throw mmuAuthError_('INVALID_INPUT', 'subject_user_id wajib diisi.');
  }
  if (actor.role === MMU_ROLES.MANAGER) {
    return;
  }
  if (actor.role === MMU_ROLES.OFFICER) {
    if (isWrite && subjectUserId === actor.user_id) {
      throw mmuAuthError_('FORBIDDEN', 'Officer tidak dapat menilai atau memfinalisasi review dirinya sendiri.');
    }
    if (!mmuIsUserInOfficerScope_(actor, subjectUserId, options)) {
      throw mmuAuthError_('FORBIDDEN', 'Officer hanya berhak mengakses kinerja dalam lingkup timnya.');
    }
    return;
  }
  // TECHNICIAN
  if (isWrite || subjectUserId !== actor.user_id) {
    throw mmuAuthError_('FORBIDDEN', 'Teknisi hanya dapat melihat ringkasan kinerja miliknya sendiri.');
  }
}

/**
 * Mengambil tugas dan target relevan untuk subjectUserId pada rentang [periodStart, periodEnd] (YYYY-MM-DD).
 * @param {string} subjectUserId
 * @param {string} periodStart
 * @param {string} periodEnd
 * @param {Object=} options
 * @return {Object}
 */
function mmuCollectPerformanceRecords_(subjectUserId, periodStart, periodEnd, options) {
  var opts = options || {};
  var subject = mmuRepoGetById_('USERS', subjectUserId, opts);
  if (!subject) throw mmuAuthError_('NOT_FOUND', 'Pengguna subjek review tidak ditemukan.');

  var allTasks = mmuRepoReadAll_('TASKS', opts);
  var allTargets = mmuRepoReadAll_('TARGETS', opts);
  var allUpdates = mmuRepoReadAll_('TASK_UPDATES', opts);
  var allBlockers = mmuRepoReadAll_('BLOCKERS', opts);

  // Tugas milik subjek yang jatuh tempo dalam periode [periodStart, periodEnd]
  var tasksInPeriod = allTasks.filter(function (t) {
    var owned = subject.role === MMU_ROLES.OFFICER
      ? (t.assigned_officer_user_id === subjectUserId || t.primary_pic_user_id === subjectUserId)
      : (t.primary_pic_user_id === subjectUserId);
    if (!owned) return false;
    var dueYmd = String(t.due_at || '').slice(0, 10);
    return dueYmd >= periodStart && dueYmd <= periodEnd;
  });

  // PRD 5.9: Kecualikan tugas CANCELLED dari denominator skor
  var cancelledTasks = tasksInPeriod.filter(function (t) { return t.status === 'CANCELLED'; });
  var eligibleTasks = tasksInPeriod.filter(function (t) { return t.status !== 'CANCELLED'; });

  var blockerTaskIds = {};
  allBlockers.forEach(function (b) {
    if (b.status !== 'CANCELLED') blockerTaskIds[b.task_id] = true;
  });

  var reworkTaskIds = {};
  var updatedTaskIds = {};
  allUpdates.forEach(function (u) {
    if (u.to_status === 'REWORK') reworkTaskIds[u.task_id] = true;
    if (u.update_type === 'PROGRESS' || u.update_type === 'STATUS_CHANGE') updatedTaskIds[u.task_id] = true;
  });

  var verifiedTasks = eligibleTasks.filter(function (t) { return t.status === 'VERIFIED'; });
  var onTimeTasks = verifiedTasks.filter(function (t) {
    var compAt = String(t.submitted_at || t.verified_at || '');
    return compAt && String(t.due_at || '') && compAt <= String(t.due_at);
  });
  var overdueTasks = eligibleTasks.filter(function (t) {
    return mmuIsTaskOverdue_(t, periodEnd + 'T23:59:59+07:00');
  });
  var blockedTasks = eligibleTasks.filter(function (t) {
    return t.status === 'BLOCKED' || Boolean(blockerTaskIds[t.task_id]);
  });
  var tasksWithRework = verifiedTasks.filter(function (t) { return Boolean(reworkTaskIds[t.task_id]); });
  var tasksWithUpdates = eligibleTasks.filter(function (t) { return Boolean(updatedTaskIds[t.task_id]); });

  // Target relevan (non-CANCELLED)
  var subjectTargets = allTargets.filter(function (tg) {
    if (tg.status === 'CANCELLED') return false;
    if (tg.owner_user_id === subjectUserId) return true;
    return eligibleTasks.some(function (t) { return t.target_id && t.target_id === tg.target_id; });
  });

  return {
    subject: subject,
    eligibleTasks: eligibleTasks,
    cancelledTasks: cancelledTasks,
    verifiedTasks: verifiedTasks,
    onTimeTasks: onTimeTasks,
    overdueTasks: overdueTasks,
    blockedTasks: blockedTasks,
    tasksWithRework: tasksWithRework,
    tasksWithUpdates: tasksWithUpdates,
    subjectTargets: subjectTargets
  };
}

/**
 * Menghitung komponen skor bulanan sesuai bobot PRD 5.9 beserta angka sumber (traceability).
 * @param {string} subjectUserId
 * @param {string} periodStart
 * @param {string} periodEnd
 * @param {Object=} rubricInput ({ initiative_score, initiative_evidence })
 * @param {Object=} options
 * @return {Object}
 */
function mmuCalculateScorecardMetrics_(subjectUserId, periodStart, periodEnd, rubricInput, options) {
  var rec = mmuCollectPerformanceRecords_(subjectUserId, periodStart, periodEnd, options);
  var rubric = rubricInput || {};

  // 1. Target achievement (30%)
  var targetScore = 100;
  if (rec.subjectTargets.length > 0) {
    var sumPct = rec.subjectTargets.reduce(function (acc, tg) {
      return acc + Number(tg.progress_percent || 0);
    }, 0);
    targetScore = mmuRound1_(sumPct / rec.subjectTargets.length);
  }

  // 2. On-time completion (20%)
  var onTimeScore = rec.eligibleTasks.length > 0
    ? mmuRound1_((rec.onTimeTasks.length / rec.eligibleTasks.length) * 100)
    : 100;

  // 3. Work quality (20%)
  var qualityScore = rec.verifiedTasks.length > 0
    ? mmuRound1_(Math.max(0, ((rec.verifiedTasks.length - rec.tasksWithRework.length) / rec.verifiedTasks.length) * 100))
    : 100;

  // 4. Initiative & problem solving (20%) - rubrik berbasis bukti dari reviewer
  var initiativeScore = rubric.initiative_score !== undefined
    ? mmuRound1_(Math.max(0, Math.min(100, Number(rubric.initiative_score))))
    : 0;

  // 5. Discipline & reporting (10%)
  var disciplineScore = rec.eligibleTasks.length > 0
    ? mmuRound1_((rec.tasksWithUpdates.length / rec.eligibleTasks.length) * 100)
    : 100;

  var overallScore = mmuRound1_(
    targetScore * MMU_SCORECARD_WEIGHTS.target_achievement +
    onTimeScore * MMU_SCORECARD_WEIGHTS.on_time_completion +
    qualityScore * MMU_SCORECARD_WEIGHTS.work_quality +
    initiativeScore * MMU_SCORECARD_WEIGHTS.initiative +
    disciplineScore * MMU_SCORECARD_WEIGHTS.discipline
  );

  return {
    subject: {
      user_id: rec.subject.user_id,
      full_name: rec.subject.full_name,
      role: rec.subject.role
    },
    period_start: periodStart,
    period_end: periodEnd,
    weights: MMU_SCORECARD_WEIGHTS,
    scores: {
      target_score: targetScore,
      on_time_score: onTimeScore,
      quality_score: qualityScore,
      initiative_score: initiativeScore,
      discipline_score: disciplineScore,
      overall_score: overallScore
    },
    breakdown: {
      eligibleTaskCount: rec.eligibleTasks.length,
      cancelledExcludedCount: rec.cancelledTasks.length,
      verifiedCount: rec.verifiedTasks.length,
      onTimeCount: rec.onTimeTasks.length,
      overdueCount: rec.overdueTasks.length,
      reworkCount: rec.tasksWithRework.length,
      documentedBlockerCount: rec.blockedTasks.length,
      updatedRecordCount: rec.tasksWithUpdates.length,
      targetCount: rec.subjectTargets.length,
      initiativeEvidence: String(rubric.initiative_evidence || '').trim(),
      blockerReviewNotice: rec.blockedTasks.length > 0
        ? 'Terdapat tugas dengan hambatan terdokumentasi; tinjau konteks sebelum menilai keterlambatan.'
        : ''
    }
  };
}

/**
 * Menghasilkan ringkasan operasional mingguan (untuk coaching & recovery, bukan ranking).
 * @param {string} sessionToken
 * @param {string} subjectUserId
 * @param {string} periodStart
 * @param {string} periodEnd
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function getWeeklyReviewSummary(sessionToken, subjectUserId, periodStart, periodEnd, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var targetUserId = subjectUserId || ctx.user.user_id;
    mmuAssertPerformanceScope_(ctx.user, targetUserId, false, opts);

    var rec = mmuCollectPerformanceRecords_(targetUserId, periodStart, periodEnd, opts);
    return {
      ok: true,
      data: {
        review_period_type: 'WEEKLY',
        subject: { user_id: rec.subject.user_id, full_name: rec.subject.full_name, role: rec.subject.role },
        period_start: periodStart,
        period_end: periodEnd,
        commitmentsCount: rec.eligibleTasks.length,
        cancelledExcludedCount: rec.cancelledTasks.length,
        verifiedCount: rec.verifiedTasks.length,
        overdueCount: rec.overdueTasks.length,
        activeBlockerCount: rec.blockedTasks.length,
        reworkCount: rec.tasksWithRework.length
      },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'WEEKLY_REVIEW_FAILED', message: err.message || 'Gagal membuat ringkasan mingguan.' },
      requestId: requestId
    };
  }
}

/**
 * Menghitung & menyimpan draft/review bulanan atau mingguan ke PERFORMANCE_REVIEWS.
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createPerformanceReview(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    if (!payload || !payload.subject_user_id || !payload.period_start || !payload.period_end) {
      throw mmuAuthError_('INVALID_INPUT', 'subject_user_id, period_start, dan period_end wajib diisi.');
    }

    mmuAssertPerformanceScope_(ctx.user, payload.subject_user_id, true, opts);

    var periodType = String(payload.review_period_type || 'MONTHLY').trim().toUpperCase();
    var calc = mmuCalculateScorecardMetrics_(
      payload.subject_user_id,
      payload.period_start,
      payload.period_end,
      {
        initiative_score: payload.initiative_score,
        initiative_evidence: payload.initiative_evidence
      },
      opts
    );

    var created = mmuRepoInsert_('PERFORMANCE_REVIEWS', {
      review_period_type: periodType,
      period_start: payload.period_start,
      period_end: payload.period_end,
      subject_user_id: payload.subject_user_id,
      reviewer_user_id: ctx.user.user_id,
      target_score: calc.scores.target_score,
      on_time_score: calc.scores.on_time_score,
      quality_score: calc.scores.quality_score,
      initiative_score: calc.scores.initiative_score,
      discipline_score: calc.scores.discipline_score,
      overall_score: calc.scores.overall_score,
      summary: String(payload.summary || '').trim(),
      employee_comment: '',
      status: 'DRAFT',
      finalized_at: ''
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'PERFORMANCE_REVIEW_CREATED',
      entity_type: 'PERFORMANCE_REVIEW',
      entity_id: created.review_id,
      before_json: '{}',
      after_json: JSON.stringify(created),
      reason: 'Pembuatan evaluasi kinerja ' + periodType
    }, opts);

    return {
      ok: true,
      data: { review: created, scorecard: calc },
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'CREATE_REVIEW_FAILED', message: err.message || 'Gagal membuat evaluasi.' },
      requestId: requestId
    };
  }
}

/**
 * Menambahkan komentar/klarifikasi karyawan pada review kinerja miliknya (PRD 5.9).
 * @param {string} sessionToken
 * @param {string} reviewId
 * @param {string} commentText
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function addEmployeeReviewComment(sessionToken, reviewId, commentText, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var review = mmuRepoGetById_('PERFORMANCE_REVIEWS', reviewId, opts);
    if (!review) throw mmuAuthError_('NOT_FOUND', 'Review kinerja tidak ditemukan.');

    if (review.subject_user_id !== ctx.user.user_id && ctx.user.role !== MMU_ROLES.MANAGER) {
      throw mmuAuthError_('FORBIDDEN', 'Hanya karyawan bersangkutan yang dapat menambahkan klarifikasi.');
    }

    var clean = String(commentText || '').trim();
    if (!clean) throw mmuAuthError_('INVALID_INPUT', 'Komentar klarifikasi tidak boleh kosong.');

    var updated = mmuRepoUpdate_('PERFORMANCE_REVIEWS', reviewId, {
      employee_comment: clean
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'PERFORMANCE_EMPLOYEE_COMMENT',
      entity_type: 'PERFORMANCE_REVIEW',
      entity_id: reviewId,
      before_json: JSON.stringify({ employee_comment: review.employee_comment }),
      after_json: JSON.stringify({ employee_comment: clean }),
      reason: 'Klarifikasi karyawan pada evaluasi kinerja'
    }, opts);

    return { ok: true, data: { review: updated }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'COMMENT_FAILED', message: err.message || 'Gagal menyimpan komentar.' },
      requestId: requestId
    };
  }
}

/**
 * Memfinalisasi review kinerja (Manager / Officer sesuai lingkup).
 * @param {string} sessionToken
 * @param {string} reviewId
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function finalizePerformanceReview(sessionToken, reviewId, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    var review = mmuRepoGetById_('PERFORMANCE_REVIEWS', reviewId, opts);
    if (!review) throw mmuAuthError_('NOT_FOUND', 'Review kinerja tidak ditemukan.');

    mmuAssertPerformanceScope_(ctx.user, review.subject_user_id, true, opts);

    var updated = mmuRepoUpdate_('PERFORMANCE_REVIEWS', reviewId, {
      status: 'FINALIZED',
      finalized_at: mmuFormatWibIso_()
    }, opts);

    mmuRepoInsert_('AUDIT_LOG', {
      actor_user_id: ctx.user.user_id,
      action: 'PERFORMANCE_REVIEW_FINALIZED',
      entity_type: 'PERFORMANCE_REVIEW',
      entity_id: reviewId,
      before_json: JSON.stringify({ status: review.status }),
      after_json: JSON.stringify({ status: 'FINALIZED' }),
      reason: 'Finalisasi evaluasi kinerja'
    }, opts);

    return { ok: true, data: { review: updated }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'FINALIZE_FAILED', message: err.message || 'Gagal memfinalisasi review.' },
      requestId: requestId
    };
  }
}

/**
 * Mengambil daftar review kinerja sesuai role & scope.
 * @param {string} sessionToken
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function listPerformanceReviews(sessionToken, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    var all = mmuRepoReadAll_('PERFORMANCE_REVIEWS', opts);
    var scoped = all.filter(function (r) {
      if (ctx.user.role === MMU_ROLES.MANAGER) return true;
      if (ctx.user.role === MMU_ROLES.OFFICER) {
        return r.subject_user_id === ctx.user.user_id ||
          mmuIsUserInOfficerScope_(ctx.user, r.subject_user_id, opts);
      }
      return r.subject_user_id === ctx.user.user_id;
    });
    return { ok: true, data: { reviews: scoped }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'LIST_REVIEWS_FAILED', message: err.message || 'Gagal memuat evaluasi.' },
      requestId: requestId
    };
  }
}

/**
 * Membuat catatan coaching & tindak lanjut (Manager / Officer sesuai tim).
 * @param {string} sessionToken
 * @param {Object} payload
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function createCoachingNote(sessionToken, payload, options) {
  var requestId = mmuNewUuid_();
  var opts = options || {};
  try {
    var ctx = mmuRequireUser_(sessionToken, opts);
    mmuRequireRole_(ctx.user, [MMU_ROLES.MANAGER, MMU_ROLES.OFFICER]);

    if (!payload || !payload.employee_user_id || !String(payload.topic || '').trim() || !String(payload.agreed_action || '').trim()) {
      throw mmuAuthError_('INVALID_INPUT', 'employee_user_id, topik, dan aksi tindak lanjut wajib diisi.');
    }

    mmuAssertPerformanceScope_(ctx.user, payload.employee_user_id, true, opts);

    var created = mmuRepoInsert_('COACHING_NOTES', {
      employee_user_id: payload.employee_user_id,
      reviewer_user_id: ctx.user.user_id,
      related_review_id: String(payload.related_review_id || '').trim(),
      topic: String(payload.topic).trim(),
      observed_behavior: String(payload.observed_behavior || '').trim(),
      agreed_action: String(payload.agreed_action).trim(),
      due_date: String(payload.due_date || '').trim(),
      follow_up_result: '',
      status: 'OPEN'
    }, opts);

    return { ok: true, data: { coaching: created }, error: null, requestId: requestId };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: { code: err.code || 'COACHING_CREATE_FAILED', message: err.message || 'Gagal membuat catatan coaching.' },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_SCORECARD_WEIGHTS: MMU_SCORECARD_WEIGHTS,
    mmuCalculateScorecardMetrics: mmuCalculateScorecardMetrics_,
    getWeeklyReviewSummary: getWeeklyReviewSummary,
    createPerformanceReview: createPerformanceReview,
    addEmployeeReviewComment: addEmployeeReviewComment,
    finalizePerformanceReview: finalizePerformanceReview,
    listPerformanceReviews: listPerformanceReviews,
    createCoachingNote: createCoachingNote
  };
}
