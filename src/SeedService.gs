/**
 * MMU — Stage 1 Synthetic Seed Data (Hanya data uji sintetis, tanpa data pribadi karyawan nyata).
 * Bersifat idempotent: record dengan ID yang sudah ada akan dilewati.
 */

if (typeof require === 'function' && typeof module !== 'undefined') {
  var _cfgSeed = require('./Config.gs');
  var _dbSeed = require('./DatabaseService.gs');
  var mmuNewUuid_ = _cfgSeed.mmuNewUuid;
  var mmuFormatWibIso_ = _cfgSeed.mmuFormatWibIso;
  var mmuRepoGetById_ = _dbSeed.mmuRepoGetById;
  var mmuRepoInsert_ = _dbSeed.mmuRepoInsert;
  var mmuRepoUpsertSetting_ = _dbSeed.mmuRepoUpsertSetting;
}

/**
 * Mengembalikan dataset sintetis Stage 1 untuk pengujian tabel inti.
 * @return {Object}
 */
function mmuBuildStage1SyntheticDataset_() {
  var nowIso = mmuFormatWibIso_();
  return {
    USERS: [
      {
        user_id: 'USR_DEMO_MGR_01',
        full_name: 'Manager Demo (Sintetis)',
        email: 'manager.demo@mmu.example.invalid',
        role: 'MANAGER',
        discipline: 'ALL',
        team_id: 'TEAM_MAINT',
        supervisor_user_id: '',
        telegram_chat_id: '',
        telegram_username: '',
        telegram_link_status: 'UNLINKED',
        active: true,
        notification_enabled: false,
        created_at: nowIso,
        created_by: 'SYSTEM_SEED',
        updated_at: nowIso,
        updated_by: 'SYSTEM_SEED'
      },
      {
        user_id: 'USR_DEMO_OFC_01',
        full_name: 'Officer Mekanik Demo (Sintetis)',
        email: 'officer.mekanik@mmu.example.invalid',
        role: 'OFFICER',
        discipline: 'MECHANICAL',
        team_id: 'TEAM_MECH',
        supervisor_user_id: 'USR_DEMO_MGR_01',
        telegram_chat_id: '',
        telegram_username: '',
        telegram_link_status: 'UNLINKED',
        active: true,
        notification_enabled: false,
        created_at: nowIso,
        created_by: 'SYSTEM_SEED',
        updated_at: nowIso,
        updated_by: 'SYSTEM_SEED'
      },
      {
        user_id: 'USR_DEMO_OFC_02',
        full_name: 'Officer Elektrik Demo (Sintetis)',
        email: 'officer.elektrik@mmu.example.invalid',
        role: 'OFFICER',
        discipline: 'ELECTRICAL',
        team_id: 'TEAM_ELEC',
        supervisor_user_id: 'USR_DEMO_MGR_01',
        telegram_chat_id: '',
        telegram_username: '',
        telegram_link_status: 'UNLINKED',
        active: true,
        notification_enabled: false,
        created_at: nowIso,
        created_by: 'SYSTEM_SEED',
        updated_at: nowIso,
        updated_by: 'SYSTEM_SEED'
      },
      {
        user_id: 'USR_DEMO_TEC_01',
        full_name: 'Teknisi Mekanik 1 (Sintetis)',
        email: 'teknisi1.demo@mmu.example.invalid',
        role: 'TECHNICIAN',
        discipline: 'MECHANICAL',
        team_id: 'TEAM_MECH',
        supervisor_user_id: 'USR_DEMO_OFC_01',
        telegram_chat_id: '',
        telegram_username: '',
        telegram_link_status: 'UNLINKED',
        active: true,
        notification_enabled: false,
        created_at: nowIso,
        created_by: 'SYSTEM_SEED',
        updated_at: nowIso,
        updated_by: 'SYSTEM_SEED'
      },
      {
        user_id: 'USR_DEMO_TEC_02',
        full_name: 'Teknisi Elektrik 1 (Sintetis)',
        email: 'teknisi2.demo@mmu.example.invalid',
        role: 'TECHNICIAN',
        discipline: 'ELECTRICAL',
        team_id: 'TEAM_ELEC',
        supervisor_user_id: 'USR_DEMO_OFC_02',
        telegram_chat_id: '',
        telegram_username: '',
        telegram_link_status: 'UNLINKED',
        active: true,
        notification_enabled: false,
        created_at: nowIso,
        created_by: 'SYSTEM_SEED',
        updated_at: nowIso,
        updated_by: 'SYSTEM_SEED'
      }
    ],
    TARGETS: [
      {
        target_id: 'TGT_DEMO_2026_01',
        title: 'Penyelesaian PM Pompa & Kompresor Desember',
        description: 'Target uji sintetis pelaksanaan Preventive Maintenance mekanikal.',
        target_type: 'MONTHLY',
        owner_user_id: 'USR_DEMO_OFC_01',
        period_start: '2026-12-01',
        period_end: '2026-12-31',
        measurement_type: 'PERCENTAGE',
        unit: '%',
        baseline_value: 0,
        target_value: 100,
        actual_value: 50,
        progress_percent: 50,
        status: 'ACTIVE',
        parent_target_id: '',
        created_at: nowIso,
        created_by: 'USR_DEMO_MGR_01',
        updated_at: nowIso,
        updated_by: 'USR_DEMO_MGR_01'
      },
      {
        target_id: 'TGT_DEMO_2026_02',
        title: 'Inspeksi Panel MCC Area Utama',
        description: 'Target uji sintetis inspeksi termografi & kekencangan terminal panel.',
        target_type: 'WEEKLY',
        owner_user_id: 'USR_DEMO_OFC_02',
        period_start: '2026-12-07',
        period_end: '2026-12-13',
        measurement_type: 'NUMERIC',
        unit: 'panel',
        baseline_value: 0,
        target_value: 10,
        actual_value: 4,
        progress_percent: 40,
        status: 'ACTIVE',
        parent_target_id: '',
        created_at: nowIso,
        created_by: 'USR_DEMO_MGR_01',
        updated_at: nowIso,
        updated_by: 'USR_DEMO_MGR_01'
      }
    ],
    TASKS: [
      {
        task_id: 'TSK_DEMO_2026_01',
        title: 'PM Pengecekan Bearing Pompa P-101',
        description: 'Periksa vibrasi, suhu bearing, dan kebocoran mechanical seal.',
        category: 'Preventive Maintenance',
        equipment_location: 'Pump House A / P-101',
        priority: 'HIGH',
        status: 'IN_PROGRESS',
        primary_pic_user_id: 'USR_DEMO_TEC_01',
        assigned_officer_user_id: 'USR_DEMO_OFC_01',
        target_id: 'TGT_DEMO_2026_01',
        start_at: '2026-12-08T08:00:00+07:00',
        due_at: '2026-12-09T16:00:00+07:00',
        submitted_at: '',
        verified_at: '',
        verified_by: '',
        source_type: 'MANUAL',
        source_reference_id: '',
        checklist_required: true,
        safety_notes: 'Wajib LOTO & izin kerja area pompa sebelum membuka guard.',
        cancel_reason: '',
        created_at: nowIso,
        created_by: 'USR_DEMO_OFC_01',
        updated_at: nowIso,
        updated_by: 'USR_DEMO_OFC_01'
      },
      {
        task_id: 'TSK_DEMO_2026_02',
        title: 'Inspeksi Rutin Panel MCC-02',
        description: 'Pengecekan visual, indikator tegangan, dan suhu terminasi kabel.',
        category: 'Routine Inspection',
        equipment_location: 'Substation 2 / MCC-02',
        priority: 'NORMAL',
        status: 'OPEN',
        primary_pic_user_id: 'USR_DEMO_TEC_02',
        assigned_officer_user_id: 'USR_DEMO_OFC_02',
        target_id: 'TGT_DEMO_2026_02',
        start_at: '2026-12-08T09:00:00+07:00',
        due_at: '2026-12-10T16:00:00+07:00',
        submitted_at: '',
        verified_at: '',
        verified_by: '',
        source_type: 'MANUAL',
        source_reference_id: '',
        checklist_required: true,
        safety_notes: 'Gunakan APD listrik standar; dilarang menyentuh busbar bertegangan.',
        cancel_reason: '',
        created_at: nowIso,
        created_by: 'USR_DEMO_OFC_02',
        updated_at: nowIso,
        updated_by: 'USR_DEMO_OFC_02'
      }
    ],
    TASK_UPDATES: [
      {
        update_id: 'UPD_DEMO_2026_01',
        task_id: 'TSK_DEMO_2026_01',
        user_id: 'USR_DEMO_TEC_01',
        update_type: 'STATUS_CHANGE',
        progress_percent: 30,
        note: 'Isolasi LOTO terpasang, inspeksi awal bearing dimulai.',
        from_status: 'ACKNOWLEDGED',
        to_status: 'IN_PROGRESS',
        created_at: nowIso
      }
    ],
    AUDIT_LOG: [
      {
        audit_id: 'AUD_DEMO_2026_01',
        actor_user_id: 'SYSTEM_SEED',
        action: 'SEED_STAGE1_SYNTHETIC_DATA',
        entity_type: 'SYSTEM',
        entity_id: 'STAGE_1',
        before_json: '{}',
        after_json: '{"seeded":true}',
        reason: 'Inisialisasi data sintetis pengujian Stage 1',
        created_at: nowIso
      }
    ]
  };
}

/**
 * Mengisi data dummy sintetis secara idempotent ke 6 tabel inti Stage 1.
 * @param {Object=} options
 * @return {{ ok: boolean, data: Object|null, error: Object|null, requestId: string }}
 */
function seedStage1SyntheticData_(options) {
  var requestId = mmuNewUuid_();
  try {
    var dataset = mmuBuildStage1SyntheticDataset_();
    var summary = { inserted: {}, skipped: {} };
    var tableNames = Object.keys(dataset);

    for (var i = 0; i < tableNames.length; i++) {
      var tableName = tableNames[i];
      var rows = dataset[tableName];
      var pkField = tableName === 'USERS' ? 'user_id'
        : tableName === 'TARGETS' ? 'target_id'
        : tableName === 'TASKS' ? 'task_id'
        : tableName === 'TASK_UPDATES' ? 'update_id'
        : 'audit_id';

      summary.inserted[tableName] = 0;
      summary.skipped[tableName] = 0;

      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var existing = mmuRepoGetById_(tableName, row[pkField], options);
        if (existing) {
          summary.skipped[tableName]++;
        } else {
          mmuRepoInsert_(tableName, row, options);
          summary.inserted[tableName]++;
        }
      }
    }

    mmuRepoUpsertSetting_(
      'app_name',
      'MMU — Maintenance Monitoring Update',
      'Nama aplikasi tampilan',
      'SYSTEM_SEED',
      options
    );
    mmuRepoUpsertSetting_(
      'notification_window_wib',
      '07:00-19:00',
      'Jam pengiriman pengingat default (WIB)',
      'SYSTEM_SEED',
      options
    );

    return {
      ok: true,
      data: summary,
      error: null,
      requestId: requestId
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      error: {
        code: 'SEED_SYNTHETIC_FAILED',
        message: err.message || 'Gagal mengisi data sintetis Stage 1.'
      },
      requestId: requestId
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    mmuBuildStage1SyntheticDataset: mmuBuildStage1SyntheticDataset_,
    seedStage1SyntheticData: seedStage1SyntheticData_
  };
}
