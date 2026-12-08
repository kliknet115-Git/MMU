/**
 * MMU — Schema Registry (PRD v1.0 Section 8).
 * Mendeklarasikan seluruh 20 tabel target, namun Stage 1 hanya menginisialisasi 6 tabel inti.
 */

var MMU_TABLE_DEFINITIONS = {
  // === STAGE 1: CORE TABLES ===
  USERS: {
    name: 'USERS',
    stage: 1,
    primaryKey: 'user_id',
    idPrefix: 'USR',
    softDelete: { field: 'active', inactiveValue: false },
    headers: [
      'user_id', 'full_name', 'email', 'role', 'discipline', 'team_id',
      'supervisor_user_id', 'telegram_chat_id', 'telegram_username',
      'telegram_link_status', 'active', 'notification_enabled',
      'created_at', 'created_by', 'updated_at', 'updated_by'
    ]
  },
  TARGETS: {
    name: 'TARGETS',
    stage: 1,
    primaryKey: 'target_id',
    idPrefix: 'TGT',
    softDelete: { field: 'status', inactiveValue: 'CANCELLED' },
    headers: [
      'target_id', 'title', 'description', 'target_type', 'owner_user_id',
      'period_start', 'period_end', 'measurement_type', 'unit',
      'baseline_value', 'target_value', 'actual_value', 'progress_percent',
      'status', 'parent_target_id', 'created_at', 'created_by',
      'updated_at', 'updated_by'
    ]
  },
  TASKS: {
    name: 'TASKS',
    stage: 1,
    primaryKey: 'task_id',
    idPrefix: 'TSK',
    softDelete: { field: 'status', inactiveValue: 'CANCELLED' },
    headers: [
      'task_id', 'title', 'description', 'category', 'equipment_location',
      'priority', 'status', 'primary_pic_user_id', 'assigned_officer_user_id',
      'target_id', 'start_at', 'due_at', 'submitted_at', 'verified_at',
      'verified_by', 'source_type', 'source_reference_id',
      'checklist_required', 'safety_notes', 'cancel_reason',
      'created_at', 'created_by', 'updated_at', 'updated_by'
    ]
  },
  TASK_UPDATES: {
    name: 'TASK_UPDATES',
    stage: 1,
    primaryKey: 'update_id',
    idPrefix: 'UPD',
    softDelete: null,
    headers: [
      'update_id', 'task_id', 'user_id', 'update_type', 'progress_percent',
      'note', 'from_status', 'to_status', 'created_at'
    ]
  },
  AUDIT_LOG: {
    name: 'AUDIT_LOG',
    stage: 1,
    primaryKey: 'audit_id',
    idPrefix: 'AUD',
    softDelete: null,
    headers: [
      'audit_id', 'actor_user_id', 'action', 'entity_type', 'entity_id',
      'before_json', 'after_json', 'reason', 'created_at'
    ]
  },
  APP_SETTINGS: {
    name: 'APP_SETTINGS',
    stage: 1,
    primaryKey: 'setting_key',
    idPrefix: 'SET',
    softDelete: null,
    headers: [
      'setting_key', 'setting_value', 'description', 'updated_by', 'updated_at'
    ]
  },

  // === STAGE 4: TASK SUPPORTERS (REGISTERED ONLY IN STAGE 1) ===
  TASK_SUPPORTERS: {
    name: 'TASK_SUPPORTERS',
    stage: 4,
    primaryKey: 'task_support_id',
    idPrefix: 'SUP',
    softDelete: null,
    headers: [
      'task_support_id', 'task_id', 'user_id', 'role_on_task',
      'created_at', 'created_by'
    ]
  },

  // === STAGE 5: CHECKLIST, EVIDENCE, BLOCKERS, ABNORMALITY, RECURRING ===
  TASK_TEMPLATES: {
    name: 'TASK_TEMPLATES',
    stage: 5,
    primaryKey: 'template_id',
    idPrefix: 'TPL',
    softDelete: { field: 'active', inactiveValue: false },
    headers: [
      'template_id', 'title', 'description', 'category', 'priority',
      'default_pic_user_id', 'default_officer_user_id', 'equipment_location',
      'checklist_template_id', 'safety_notes', 'active',
      'created_at', 'created_by', 'updated_at', 'updated_by'
    ]
  },
  RECURRING_RULES: {
    name: 'RECURRING_RULES',
    stage: 5,
    primaryKey: 'recurring_rule_id',
    idPrefix: 'REC',
    softDelete: { field: 'active', inactiveValue: false },
    headers: [
      'recurring_rule_id', 'template_id', 'frequency', 'interval_value',
      'weekdays', 'day_of_month', 'start_date', 'end_date', 'next_run_at',
      'last_generated_period', 'active', 'created_at', 'updated_at'
    ]
  },
  CHECKLIST_TEMPLATES: {
    name: 'CHECKLIST_TEMPLATES',
    stage: 5,
    primaryKey: 'checklist_template_id',
    idPrefix: 'CHT',
    softDelete: { field: 'active', inactiveValue: false },
    headers: [
      'checklist_template_id', 'name', 'description', 'active',
      'created_at', 'created_by'
    ]
  },
  CHECKLIST_ITEMS: {
    name: 'CHECKLIST_ITEMS',
    stage: 5,
    primaryKey: 'checklist_item_id',
    idPrefix: 'CHI',
    softDelete: { field: 'active', inactiveValue: false },
    headers: [
      'checklist_item_id', 'checklist_template_id', 'item_order',
      'item_text', 'response_type', 'required', 'active'
    ]
  },
  TASK_CHECKLIST_RESPONSES: {
    name: 'TASK_CHECKLIST_RESPONSES',
    stage: 5,
    primaryKey: 'response_id',
    idPrefix: 'CHR',
    softDelete: null,
    headers: [
      'response_id', 'task_id', 'checklist_item_id', 'response_value',
      'note', 'responded_by', 'responded_at'
    ]
  },
  TASK_ATTACHMENTS: {
    name: 'TASK_ATTACHMENTS',
    stage: 5,
    primaryKey: 'attachment_id',
    idPrefix: 'ATT',
    softDelete: null,
    headers: [
      'attachment_id', 'task_id', 'update_id', 'drive_file_id', 'file_name',
      'mime_type', 'file_size', 'uploaded_by', 'uploaded_at'
    ]
  },
  BLOCKERS: {
    name: 'BLOCKERS',
    stage: 5,
    primaryKey: 'blocker_id',
    idPrefix: 'BLK',
    softDelete: { field: 'status', inactiveValue: 'CANCELLED' },
    headers: [
      'blocker_id', 'task_id', 'reported_by', 'blocker_type', 'description',
      'impact', 'support_required', 'proposed_solution', 'owner_user_id',
      'expected_resolution_at', 'status', 'resolution_note', 'resolved_at',
      'created_at', 'updated_at'
    ]
  },
  ABNORMALITY_REPORTS: {
    name: 'ABNORMALITY_REPORTS',
    stage: 5,
    primaryKey: 'report_id',
    idPrefix: 'ABN',
    softDelete: null,
    headers: [
      'report_id', 'reported_by', 'report_type', 'equipment_location',
      'description', 'observed_condition', 'severity', 'suggested_action',
      'drive_file_id', 'status', 'triaged_by', 'triage_note',
      'created_task_id', 'created_at', 'updated_at'
    ]
  },

  // === STAGE 6: TELEGRAM PAIRING & NOTIFICATIONS ===
  TELEGRAM_LINK_CODES: {
    name: 'TELEGRAM_LINK_CODES',
    stage: 6,
    primaryKey: 'link_id',
    idPrefix: 'LNK',
    softDelete: null,
    headers: [
      'link_id', 'user_id', 'code_hash', 'expires_at', 'consumed_at',
      'consumed_chat_id', 'attempt_count', 'status', 'created_at'
    ]
  },
  NOTIFICATION_QUEUE: {
    name: 'NOTIFICATION_QUEUE',
    stage: 6,
    primaryKey: 'notification_id',
    idPrefix: 'NTF',
    softDelete: { field: 'status', inactiveValue: 'CANCELLED' },
    headers: [
      'notification_id', 'idempotency_key', 'recipient_user_id',
      'chat_id_snapshot', 'event_type', 'entity_type', 'entity_id',
      'message_text', 'scheduled_at', 'status', 'attempt_count',
      'next_attempt_at', 'last_error_code', 'last_error_message',
      'telegram_message_id', 'api_response_summary', 'created_at', 'updated_at'
    ]
  },
  NOTIFICATION_LOG: {
    name: 'NOTIFICATION_LOG',
    stage: 6,
    primaryKey: 'log_id',
    idPrefix: 'NLG',
    softDelete: null,
    headers: [
      'log_id', 'notification_id', 'attempt_number', 'attempted_at',
      'http_status', 'api_ok', 'error_code', 'error_message',
      'telegram_message_id', 'duration_ms'
    ]
  },

  // === STAGE 7: PERFORMANCE REVIEWS & COACHING ===
  PERFORMANCE_REVIEWS: {
    name: 'PERFORMANCE_REVIEWS',
    stage: 7,
    primaryKey: 'review_id',
    idPrefix: 'REV',
    softDelete: null,
    headers: [
      'review_id', 'review_period_type', 'period_start', 'period_end',
      'subject_user_id', 'reviewer_user_id', 'target_score', 'on_time_score',
      'quality_score', 'initiative_score', 'discipline_score',
      'overall_score', 'summary', 'employee_comment', 'status',
      'finalized_at', 'created_at', 'updated_at'
    ]
  },
  COACHING_NOTES: {
    name: 'COACHING_NOTES',
    stage: 7,
    primaryKey: 'coaching_id',
    idPrefix: 'CCH',
    softDelete: null,
    headers: [
      'coaching_id', 'employee_user_id', 'reviewer_user_id',
      'related_review_id', 'topic', 'observed_behavior', 'agreed_action',
      'due_date', 'follow_up_result', 'status', 'created_at', 'updated_at'
    ]
  }
};

/**
 * Mengambil definisi tabel berdasarkan nama.
 * @param {string} tableName
 * @return {Object}
 */
function mmuGetTableDefinition_(tableName) {
  var def = MMU_TABLE_DEFINITIONS[tableName];
  if (!def) {
    throw new Error('Tabel tidak terdaftar di SchemaRegistry: ' + tableName);
  }
  return def;
}

/**
 * Mengembalikan daftar definisi tabel yang diizinkan sampai stage tertentu.
 * @param {number} maxStage
 * @return {Array<Object>}
 */
function mmuGetTablesForStage_(maxStage) {
  var stageLimit = Number(maxStage);
  return Object.keys(MMU_TABLE_DEFINITIONS)
    .map(function (key) { return MMU_TABLE_DEFINITIONS[key]; })
    .filter(function (def) { return def.stage <= stageLimit; });
}

/**
 * Mengembalikan daftar tabel masa depan (belum diinisialisasi pada stage saat ini).
 * @param {number} currentStage
 * @return {Array<Object>}
 */
function mmuGetFutureTablesAfterStage_(currentStage) {
  var stageLimit = Number(currentStage);
  return Object.keys(MMU_TABLE_DEFINITIONS)
    .map(function (key) { return MMU_TABLE_DEFINITIONS[key]; })
    .filter(function (def) { return def.stage > stageLimit; });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MMU_TABLE_DEFINITIONS: MMU_TABLE_DEFINITIONS,
    mmuGetTableDefinition: mmuGetTableDefinition_,
    mmuGetTablesForStage: mmuGetTablesForStage_,
    mmuGetFutureTablesAfterStage: mmuGetFutureTablesAfterStage_
  };
}
