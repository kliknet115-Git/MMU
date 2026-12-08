# MMU — Maintenance Monitoring Update
## Product Requirements Document (PRD) v1.0

**Status:** Baseline PRD — approved product direction, ready for staged implementation planning  
**Application model:** Standalone  
**Platform:** Google Apps Script Web App (responsive / PWA-ready)  
**Development environment:** Google Antigravity  
**Database:** Google Sheets  
**Attachment storage:** Google Drive  
**Notification channel:** Telegram Bot API  
**Review cadence:** Weekly and monthly  
**User roles:** Manager Maintenance, Officer Maintenance, Technician  
**Initial scale:** 10–30 users  
**Timezone:** Asia/Jakarta (WIB)  

---

# 1. Product Definition

## 1.1 Product vision

MMU is a lightweight work ownership, target tracking, and maintenance execution monitoring application. It is intended to help the Maintenance department move from an instruction-dependent working pattern to a clear ownership-based working pattern.

Every employee should be able to answer these questions without having to ask the Manager repeatedly:

1. What am I responsible for?
2. What must I do next?
3. What is the priority and deadline?
4. What evidence is required to close the work?
5. What should I do when I am blocked?
6. How is my performance reviewed?

MMU makes responsibilities, next actions, due dates, blockers, and work outcomes visible. It reduces repeated manual follow-up; it does not replace leadership, technical judgment, safety controls, or coaching.

## 1.2 Product principles

- **Ownership first:** one accountable owner per target and one primary PIC per task.
- **Next action is visible:** each user sees what needs attention now.
- **Exception-based management:** Manager focuses on overdue work, blockers, risk, and decisions—not routine task chasing.
- **Simple data entry:** update work in a few deliberate actions; avoid duplicate reporting.
- **Evidence-based review:** performance discussions use recorded facts and context.
- **Safety over speed:** no target or reminder may encourage unsafe work or bypass required authorization.
- **Incremental delivery:** implement and review one milestone at a time.

## 1.3 Primary outcomes

1. Every active task has a clear owner, priority, and due date.
2. Employees can view their own daily and upcoming commitments.
3. Officers can plan and control team execution without waiting for the Manager to dispatch every task.
4. Technicians can report abnormalities and blockers promptly.
5. Reminders and escalation reduce avoidable missed deadlines.
6. Weekly and monthly reviews are supported by a consistent scorecard.

## 1.4 What MMU is not

The MVP is not a full Computerized Maintenance Management System (CMMS). It will not initially include a complete asset hierarchy, spare-parts inventory, procurement, budget control, attendance, payroll, shift roster, vendor management, or a full preventive-maintenance scheduling engine. It is not intended to make automatic disciplinary decisions or generate AI-based employee ratings.

---

# 2. Approved Product Decisions

| Area | Decision |
|---|---|
| Product name | MMU — Maintenance Monitoring Update |
| Application | Standalone; no dependency on an existing MMS |
| Frontend | HTML, CSS, vanilla JavaScript; responsive mobile-first UI |
| Backend | Google Apps Script (GAS) |
| Database | Dedicated Google Spreadsheet with separate tables/sheets |
| Attachments | Google Drive; store file ID and metadata in Sheets |
| Notification | Telegram Bot API |
| Telegram interaction in MVP | User pairing, outbound notifications, and basic bot commands only if included in the relevant milestone |
| Evaluation | Weekly operational review and monthly performance review |
| User roles | Manager, Officer, Technician |
| Initial users | 10–30 |
| Timezone | Asia/Jakarta |
| Deployment | GAS Web App; development and version control managed locally with `clasp` and Git |

---

# 3. Users, Roles, and Responsibilities

## 3.1 Manager Maintenance — Department Owner

- Defines department targets and assigns accountable Officers.
- Sets priorities, resources, and operating expectations.
- Reviews department dashboards, overdue work, blockers, and risks.
- Makes decisions beyond Officer authority.
- Reviews Officer performance weekly and monthly.
- Does not routinely dispatch every task to every Technician.

## 3.2 Officer Maintenance — Operational Owner

- Converts department targets into executable plans.
- Creates, schedules, and assigns tasks to Technicians.
- Maintains task priorities and team workload.
- Ensures planned work is ready (scope, tools, materials, safety requirements).
- Reviews progress and resolves operational blockers within authority.
- Verifies submitted work and provides feedback to Technicians.
- Escalates issues beyond authority with facts and recommended options.

## 3.3 Technician — Task Owner / Executor

- Reviews assigned work and acknowledges ownership.
- Executes work within competence, authorization, and safe-work requirements.
- Updates progress and records completion evidence.
- Reports blockers early, including impact and support required.
- Reports abnormalities discovered during routine checks or normal work.
- Proposes improvement ideas.
- Does not change task owner, deadline, priority, or work authorization without permission.

## 3.4 Permission matrix

| Capability | Manager | Officer | Technician |
|---|---:|---:|---:|
| View department dashboard | All | Team scope | Personal scope |
| Create department target | Yes | No | No |
| Assign target to Officer | Yes | No | No |
| Create team task | Yes | Yes | No; can submit self-initiated report |
| Assign task to Technician | Yes | Yes, team scope | No |
| Change owner/deadline | Yes | Yes, team scope | No |
| Update task progress | Oversight | Team scope | Own assigned tasks |
| Submit work for verification | Yes | Yes | Yes, own task |
| Verify task completion | Yes | Yes, assigned team | No |
| Report blocker | Yes | Yes | Yes |
| Resolve blocker | Yes | Team scope within authority | Update own action only |
| View performance | All | Team scope | Own scorecard |
| Write review / feedback | Yes | Team members | Self-comment / clarification |
| Manage users and global settings | Authorized Manager/Admin | No | No |

**Security rule:** permissions must be enforced in server-side GAS services. Hiding buttons or menu items in the browser is not access control.

---

# 4. MVP Scope

## 4.1 Included in MVP

1. User directory and role-based access.
2. Role-specific dashboard.
3. Target creation, ownership, measurement, and tracking.
4. Task creation, assignment, acknowledgment, progress, due dates, and verification.
5. Technician My Work view.
6. Task checklist and evidence attachments.
7. Recurring task templates and scheduled generation (basic rules only).
8. Blocker reporting and follow-up ownership.
9. Abnormality / improvement report submission by Technician.
10. Telegram bot pairing and outbound reminders.
11. Notification queue, retry, and notification log.
12. Weekly review and monthly performance scorecard.
13. Basic coaching / feedback notes.
14. Audit log for material changes.

## 4.2 Excluded from MVP

- Full asset register, hierarchy, and criticality ranking.
- Spare-parts and warehouse inventory.
- Procurement and purchase request workflows.
- Maintenance budget and cost realization.
- Attendance, shift scheduling, leave, and payroll.
- Complex PM engine with meter-based scheduling or condition-based maintenance.
- Two-way approval of high-risk work permits / LOTO.
- AI scoring, AI discipline decisions, or automatic employee ranking.
- Integration to another MMS or ERP.
- Public/group broadcast bot functions.

## 4.3 MVP success is not measured by logins alone

The product is successful only if tasks have clear ownership, team members update work, blockers are surfaced early, and the Manager spends less time manually chasing routine updates.

---

# 5. Functional Requirements

## 5.1 User and access management

- Admin-authorized Manager can create, activate, deactivate, and update users.
- Each user has a unique `user_id`, name, email, role, team/discipline, supervisor, and active status.
- Each Technician is mapped to an Officer. Each Officer reports to the Manager.
- A user can only access records allowed by their role and reporting scope.
- Login identity must be verified server-side; never trust an email or role sent only by browser JavaScript.
- Authentication configuration must be tested in the actual GAS deployment before choosing the final execution mode. If `Session.getActiveUser().getEmail()` is unavailable for the intended mix of Workspace and personal Gmail accounts, implement a secure email one-time-code flow or another verified identity mechanism. Do not silently accept a client-supplied email.

## 5.2 Target management

Target types:
- Daily, weekly, monthly, quarterly, annual, and improvement targets.

Required target fields:
- Target ID, title, description, target owner, measurement type, unit, target value, baseline (if relevant), start date, due date, period, status, and created/updated audit fields.

Measurement types:
- Numeric: actual value compared with target value.
- Completion: defined set of deliverables marked achieved.
- Percentage: measured actual percentage against defined target.

Target status:
- `DRAFT`, `ACTIVE`, `AT_RISK`, `ACHIEVED`, `MISSED`, `CANCELLED`.

Target progress must follow its configured measurement method. It must not be inferred from child task completion unless the target explicitly uses task-based progress.

## 5.3 Task management

Task categories:
- Preventive Maintenance.
- Corrective Maintenance.
- Breakdown.
- Routine Inspection.
- Vendor Repair.
- Project / Improvement.
- Other Maintenance Activity.

Required task fields:
- Task ID, title, description, category, equipment/location reference (text for MVP), priority, primary PIC, supporting users, assigned Officer, start date, due date, checklist requirement, safety notes, target link (optional), attachments (optional), and audit fields.

Priority:
- `LOW`, `NORMAL`, `HIGH`, `CRITICAL`.

Task status:
- `OPEN`, `ACKNOWLEDGED`, `IN_PROGRESS`, `BLOCKED`, `SUBMITTED`, `VERIFIED`, `REWORK`, `CANCELLED`.

`OVERDUE` is a derived flag based on the deadline and status; it is not a persisted task status.

Allowed transitions:
- `OPEN` → `ACKNOWLEDGED` or `CANCELLED`.
- `ACKNOWLEDGED` → `IN_PROGRESS`, `BLOCKED`, or `CANCELLED`.
- `IN_PROGRESS` → `BLOCKED` or `SUBMITTED`.
- `BLOCKED` → `IN_PROGRESS` or `CANCELLED`.
- `SUBMITTED` → `VERIFIED` or `REWORK`.
- `REWORK` → `IN_PROGRESS` or `SUBMITTED`.

Every exceptional transition requires authorization and an audit record.

## 5.4 My Work — self-execution

Technician dashboard must show:
- Due today.
- Upcoming.
- In progress.
- Blocked.
- Submitted / waiting verification.
- Recently verified.

Each task card must show title, equipment/location, priority, due date, status, PIC, and one clear next action.

Technician actions:
- Acknowledge task.
- Start task.
- Update progress / note.
- Report blocker.
- Upload evidence.
- Submit for verification.
- View feedback or rework instruction.

The system should help the user answer “What should I do next?” without encouraging work outside authorization or competence.

## 5.5 Blocker management

Every blocker must include:
- Blocker ID and linked task.
- Description and type (material, tool, access, technical, permit, resource, vendor, decision, other).
- Impact and urgency.
- Support required.
- Proposed solution / next action.
- Assigned blocker owner.
- Expected resolution date.
- Status and resolution note.

Blocker status:
- `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `RESOLVED`, `CANCELLED`.

A blocker does not erase the original deadline or overdue history. It provides context and assigns responsibility for removing the obstacle.

## 5.6 Abnormality and improvement reporting

Technician can report an abnormality or improvement idea without waiting for task assignment.

Required fields:
- Report ID, reporter, date/time, equipment/location, report type, description, observed condition, severity, suggested action, photo/evidence, and status.

Officer triage:
- Accept and create task.
- Reject with reason.
- Mark duplicate.
- Request clarification.

Self-initiated reporting does not grant authority to execute high-risk maintenance work.

## 5.7 Recurring task templates

MVP supports simple recurrence patterns:
- Daily.
- Weekly (selected weekdays).
- Monthly (date or ordinal weekday where practical).

Each template must have an active flag, default owner/role, task category, checklist, priority, and next generation date.

Generation must be idempotent: the same template must not create duplicate tasks for the same period if a trigger runs more than once.

## 5.8 Verification and evidence

- Completion evidence may include notes, checklist result, photo, or Drive file reference.
- Officer verifies work quality before `VERIFIED`.
- If rejected, Officer sets `REWORK` with a clear reason and required correction.
- Evidence files are stored in a controlled Google Drive folder; Sheets store Drive file ID, file name, MIME type, size, uploader, and timestamp.
- File upload and access rules must be tested with actual user accounts.

## 5.9 Weekly and monthly performance

### Weekly review

Purpose: operational coaching and recovery actions, not a final ranking.

Contains:
- Commitments due this week.
- Tasks completed / verified.
- Tasks overdue.
- Active blockers.
- Work quality / rework notes.
- One or more improvement actions for next week.
- Employee comments and Officer feedback.

### Monthly review

Purpose: review sustained performance and set next-month improvement commitments.

Proposed score components:

| Indicator | Weight | Measurement concept |
|---|---:|---|
| Target achievement | 30% | Actual result against defined target |
| On-time completion | 20% | Verified tasks completed by due date / eligible tasks due |
| Work quality | 20% | Verification outcome and attributable rework |
| Initiative & problem solving | 20% | Evidence-based reviewer rubric, with examples |
| Discipline & reporting | 10% | Timely updates and complete work records |
| **Total** | **100%** | Configurable |

Scoring rules:
- Exclude cancelled tasks and approved scope changes from denominators.
- Retain original and revised deadlines in history.
- Do not penalize employees for documented blockers outside their control without reviewing the context.
- Do not reward unsafe speed or quantity over safe, quality completion.
- Initiative is reviewed using evidence and a consistent rubric, not simply the number of reports.
- Employee can add a comment or clarification to the monthly review.
- Manager approves / finalizes the monthly review for Officer; Officer reviews Technician. Manager can review all records.

---

# 6. Telegram Integration Specification

## 6.1 Approved approach

Use a dedicated Telegram bot created through `@BotFather`. GAS calls the Telegram Bot API over HTTPS using `UrlFetchApp`. Bot token is stored only in Apps Script Script Properties and is never exposed to frontend JavaScript, Sheets, logs, or source control.

Official API reference: https://core.telegram.org/bots/api

## 6.2 User pairing flow

MVP pairing design uses a one-time linking code:

1. Logged-in employee opens **Settings → Connect Telegram** in MMU.
2. Backend creates a random, short-lived, single-use pairing code linked to that employee.
3. Employee opens the MMU bot and sends `/start <pairing_code>`.
4. A time-driven GAS trigger polls Telegram `getUpdates` and receives the private chat update. MVP uses polling, not webhook.
5. Backend validates code, expiry, unused status, and user status; stores Telegram `chat_id` against the user; then marks code consumed.
6. Bot sends a pairing confirmation message.
7. User may disconnect Telegram; Admin can revoke the pairing.

Pairing codes must be unpredictable, single-use, short-lived (e.g. 10 minutes), rate-limited, and stored as a hash where practical. Never allow pairing using only a Telegram display name or username.

## 6.3 Polling design

- Use `getUpdates` through a time-driven trigger at the smallest interval supported and appropriate for the workload (initially every 1 minute if trigger and quota behavior permit).
- Store the last processed `update_id` in Script Properties.
- Process updates idempotently; duplicate updates must not pair the same account twice or repeat side effects.
- Do not configure a webhook while using `getUpdates`; Telegram documents these as mutually exclusive update-receiving modes.
- If switching to webhook later, treat it as a separately tested architecture change.

## 6.4 Outbound notifications

Initial message types:
- Task assigned.
- Task needs acknowledgment.
- Due tomorrow.
- Due today.
- Task overdue.
- Blocker assigned / escalated.
- Work submitted / rework required.
- Weekly review ready.
- Monthly review ready.

Each message must be concise and include a deep link or Web App link to the relevant MMU page where possible.

## 6.5 Notification queue

Queue states:
- `PENDING`, `PROCESSING`, `API_OK`, `RETRY`, `FAILED`, `CANCELLED`.

Fields include notification ID, recipient user ID, chat ID snapshot, event type, entity ID, message text, scheduled time, attempts, next retry, last error, provider message ID, and created/updated timestamps.

Requirements:
- Idempotency key prevents duplicate reminders for the same user, event, task, and schedule window.
- Retry transient errors with backoff and maximum attempts.
- Do not retry permanent failures indefinitely (e.g. bot blocked by user or invalid chat ID).
- Respect Telegram rate limits; throttle outbound messages and handle HTTP 429 / `retry_after` where returned.
- Log the Telegram API result without storing the bot token.
- `API_OK` means Telegram API accepted the message; it does not mean the user read or necessarily saw it.
- Do not describe an API success as read/delivered confirmation unless a reliable delivery signal is implemented.

## 6.6 Reminder policy

Default policy (configurable):

| Event | Recipient | Timing |
|---|---|---|
| Task assigned | PIC | Immediately |
| Task unacknowledged | PIC | After configurable period, default 4 working hours |
| Due tomorrow | PIC | One reminder in notification window |
| Due today | PIC | One reminder in notification window |
| 1 day overdue | PIC + Officer | First overdue day |
| 2 days overdue | Officer | Follow-up required |
| 3 days overdue | Manager | Escalation unless documented resolution / approved change |
| Blocker created | Blocker owner + Officer | Immediately |
| Weekly review ready | Employee + reviewer | Configured weekly schedule |
| Monthly review ready | Employee + reviewer | Configured monthly schedule |

Default notification window: 07:00–19:00 WIB. Make it configurable for shift work. Avoid repeat messages for the same event. Critical breakdown escalation may use a separate immediate notification policy.

## 6.7 Telegram commands in MVP

Required:
- `/start` — onboarding / pairing.
- `/help` — instructions.
- `/status` — show Telegram connection status if the user can be identified.

Optional only after core outbound notifications work:
- `/mywork` — sends a short list of open tasks and a link to MMU.
- `/mytarget` — sends the user's current targets and a link to MMU.

Do not implement full task editing through chat in MVP. All critical actions remain in the authenticated MMU web app.

---

# 7. UI/UX Requirements

## 7.1 Design direction

- Visual theme: Industrial Integrity.
- Primary: Dark Navy `#1B263B`.
- Background: Off-white `#F8F9FF`.
- Accent: professional blue; use status colors only when meaningful.
- Typography: Inter or a comparable highly readable sans-serif.
- Layout: clean, restrained, card-based, low visual clutter.
- Mobile-first for Technician; desktop-optimized for Manager and Officer.

## 7.2 Navigation by role

**Manager:** Overview, Targets, Tasks, Blockers, Performance, Reviews, Settings.  
**Officer:** Team Overview, Team Tasks, My Work, Blockers, Reports, Reviews.  
**Technician:** My Work, My Targets, Report Abnormality, My Performance, Profile.

## 7.3 Dashboard priorities

**Manager dashboard**
- Department task summary.
- Overdue and high-priority tasks.
- Blockers needing decision.
- Target progress by Officer.
- Weekly/monthly team performance.
- Changes requiring approval.

**Officer dashboard**
- Team workload.
- Tasks due today / upcoming / overdue.
- Unacknowledged tasks.
- Blockers awaiting action.
- Work awaiting verification.

**Technician dashboard**
- What should I do next?
- Due today.
- Upcoming.
- Blocked.
- Work awaiting verification / rework.
- One-tap update and report blocker.

## 7.4 UX constraints

- Keep primary task update flow to a small number of actions.
- Use clear Indonesian labels.
- Make status, deadline, priority, and PIC visible without opening task detail.
- Do not use excessive animation or decorative charts.
- Provide empty states and error states; do not show false success when a server request fails.
- Confirm destructive actions and show audit-relevant changes.

---

# 8. Database Schema (Google Sheets)

## 8.1 Database conventions

The 20 sheets below describe the target end-state schema, not a requirement to create every sheet in the first development sprint. To keep implementation lightweight, create tables incrementally through idempotent schema migrations:

- Stage 1 creates only the core tables: `USERS`, `TARGETS`, `TASKS`, `TASK_UPDATES`, `AUDIT_LOG`, and `APP_SETTINGS`.
- Stage 4 adds `TASK_SUPPORTERS` when multi-person task support is implemented.
- Stage 5 adds checklist, attachment, blocker, abnormality, task-template, and recurring-work tables as those features are implemented.
- Stage 6 adds Telegram pairing and notification tables.
- Stage 7 adds performance review and coaching tables.
- Every migration must be safe to rerun and must not delete or silently rewrite existing user data.

- Each table is a separate sheet with a fixed header row.
- IDs are stable UUID-like identifiers; never use sheet row numbers as record IDs.
- Dates are stored consistently as ISO timestamps or date-only ISO strings, interpreted in Asia/Jakarta.
- Use `created_at`, `created_by`, `updated_at`, and `updated_by` where applicable.
- Use soft-delete / active flags for master records; preserve historical task and audit data.
- Backend repository services map objects to headers; do not scatter raw column indexes throughout business logic.
- Batch reads/writes, `LockService`, `CacheService`, and `PropertiesService` are used where appropriate.

## 8.2 Sheets and fields

### 1. `USERS`
`user_id`, `full_name`, `email`, `role`, `discipline`, `team_id`, `supervisor_user_id`, `telegram_chat_id`, `telegram_username`, `telegram_link_status`, `active`, `notification_enabled`, `created_at`, `created_by`, `updated_at`, `updated_by`.

### 2. `TELEGRAM_LINK_CODES`
`link_id`, `user_id`, `code_hash`, `expires_at`, `consumed_at`, `consumed_chat_id`, `attempt_count`, `status`, `created_at`.

### 3. `TARGETS`
`target_id`, `title`, `description`, `target_type`, `owner_user_id`, `period_start`, `period_end`, `measurement_type`, `unit`, `baseline_value`, `target_value`, `actual_value`, `progress_percent`, `status`, `parent_target_id`, `created_at`, `created_by`, `updated_at`, `updated_by`.

### 4. `TASKS`
`task_id`, `title`, `description`, `category`, `equipment_location`, `priority`, `status`, `primary_pic_user_id`, `assigned_officer_user_id`, `target_id`, `start_at`, `due_at`, `submitted_at`, `verified_at`, `verified_by`, `source_type`, `source_reference_id`, `checklist_required`, `safety_notes`, `cancel_reason`, `created_at`, `created_by`, `updated_at`, `updated_by`.

### 5. `TASK_SUPPORTERS`
`task_support_id`, `task_id`, `user_id`, `role_on_task`, `created_at`, `created_by`.

### 6. `TASK_UPDATES`
`update_id`, `task_id`, `user_id`, `update_type`, `progress_percent`, `note`, `from_status`, `to_status`, `created_at`.

### 7. `TASK_TEMPLATES`
`template_id`, `title`, `description`, `category`, `priority`, `default_pic_user_id`, `default_officer_user_id`, `equipment_location`, `checklist_template_id`, `safety_notes`, `active`, `created_at`, `created_by`, `updated_at`, `updated_by`.

### 8. `RECURRING_RULES`
`recurring_rule_id`, `template_id`, `frequency`, `interval_value`, `weekdays`, `day_of_month`, `start_date`, `end_date`, `next_run_at`, `last_generated_period`, `active`, `created_at`, `updated_at`.

### 9. `CHECKLIST_TEMPLATES`
`checklist_template_id`, `name`, `description`, `active`, `created_at`, `created_by`.

### 10. `CHECKLIST_ITEMS`
`checklist_item_id`, `checklist_template_id`, `item_order`, `item_text`, `response_type`, `required`, `active`.

### 11. `TASK_CHECKLIST_RESPONSES`
`response_id`, `task_id`, `checklist_item_id`, `response_value`, `note`, `responded_by`, `responded_at`.

### 12. `TASK_ATTACHMENTS`
`attachment_id`, `task_id`, `update_id`, `drive_file_id`, `file_name`, `mime_type`, `file_size`, `uploaded_by`, `uploaded_at`.

### 13. `BLOCKERS`
`blocker_id`, `task_id`, `reported_by`, `blocker_type`, `description`, `impact`, `support_required`, `proposed_solution`, `owner_user_id`, `expected_resolution_at`, `status`, `resolution_note`, `resolved_at`, `created_at`, `updated_at`.

### 14. `ABNORMALITY_REPORTS`
`report_id`, `reported_by`, `report_type`, `equipment_location`, `description`, `observed_condition`, `severity`, `suggested_action`, `drive_file_id`, `status`, `triaged_by`, `triage_note`, `created_task_id`, `created_at`, `updated_at`.

### 15. `NOTIFICATION_QUEUE`
`notification_id`, `idempotency_key`, `recipient_user_id`, `chat_id_snapshot`, `event_type`, `entity_type`, `entity_id`, `message_text`, `scheduled_at`, `status`, `attempt_count`, `next_attempt_at`, `last_error_code`, `last_error_message`, `telegram_message_id`, `api_response_summary`, `created_at`, `updated_at`.

### 16. `NOTIFICATION_LOG`
`log_id`, `notification_id`, `attempt_number`, `attempted_at`, `http_status`, `api_ok`, `error_code`, `error_message`, `telegram_message_id`, `duration_ms`.

### 17. `PERFORMANCE_REVIEWS`
`review_id`, `review_period_type`, `period_start`, `period_end`, `subject_user_id`, `reviewer_user_id`, `target_score`, `on_time_score`, `quality_score`, `initiative_score`, `discipline_score`, `overall_score`, `summary`, `employee_comment`, `status`, `finalized_at`, `created_at`, `updated_at`.

### 18. `COACHING_NOTES`
`coaching_id`, `employee_user_id`, `reviewer_user_id`, `related_review_id`, `topic`, `observed_behavior`, `agreed_action`, `due_date`, `follow_up_result`, `status`, `created_at`, `updated_at`.

### 19. `AUDIT_LOG`
`audit_id`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `reason`, `created_at`.

### 20. `APP_SETTINGS`
`setting_key`, `setting_value`, `description`, `updated_by`, `updated_at`.

Do not store Telegram bot token in `APP_SETTINGS` or any Sheet. Store secrets in Apps Script Script Properties.

---

# 9. Technical Architecture

## 9.1 Runtime architecture

- Frontend: HTML Service pages, CSS, and vanilla JavaScript.
- Frontend-to-backend calls: `google.script.run` through a small client service wrapper.
- Backend: GAS service modules and validation layer.
- Database: one dedicated Google Spreadsheet; spreadsheet ID stored in Script Properties.
- File storage: one controlled Drive folder; folder ID stored in Script Properties.
- Telegram: Telegram Bot API via `UrlFetchApp`.
- Scheduler: installable time-driven GAS triggers.
- Version control: Git repository.
- Local deployment workflow: Google `clasp` CLI.

## 9.2 Suggested local project structure

```text
MMU/
├── AGENTS.md
├── README.md
├── PRD/
│   ├── MMU_PRD_v1_0.md
│   ├── MMU_DATABASE_SCHEMA.md
│   └── MMU_ANTIGRAVITY_STAGE_PLAN.md
├── prompts/
│   ├── 00_PROJECT_SETUP.md
│   ├── 01_FOUNDATION_DATABASE.md
│   ├── 02_AUTH_AND_ROLE.md
│   ├── 03_UI_SHELL_DASHBOARDS.md
│   ├── 04_TARGET_TASK_MANAGEMENT.md
│   ├── 05_MY_WORK_BLOCKERS.md
│   ├── 06_TELEGRAM_NOTIFICATIONS.md
│   ├── 07_PERFORMANCE_REVIEWS.md
│   └── 08_QA_DEPLOYMENT.md
├── src/
│   ├── appsscript.json
│   ├── Code.gs
│   ├── Config.gs
│   ├── AuthService.gs
│   ├── DatabaseService.gs
│   ├── UserService.gs
│   ├── TargetService.gs
│   ├── TaskService.gs
│   ├── BlockerService.gs
│   ├── TelegramService.gs
│   ├── NotificationService.gs
│   ├── PerformanceService.gs
│   ├── AuditService.gs
│   ├── TriggerService.gs
│   ├── ValidationService.gs
│   ├── Index.html
│   ├── Styles.html
│   ├── Scripts.html
│   └── partials/
│       ├── Login.html
│       ├── DashboardManager.html
│       ├── DashboardOfficer.html
│       ├── DashboardTechnician.html
│       ├── MyWork.html
│       ├── TaskDetail.html
│       └── Components.html
├── tests/
│   ├── test-cases.md
│   └── test-data.json
├── .clasp.json             # local only; never commit
├── .claspignore
├── .gitignore
└── CHANGELOG.md
```

This is a recommended logical structure, not a requirement to create every file in the first sprint. Add files only when the relevant milestone needs them.

## 9.3 GAS engineering rules

- Keep UI, service/business logic, data access, notification, and validation separate.
- Use `LockService` around ID allocation / writes where concurrent edits can conflict.
- Batch read/write Sheet ranges; avoid per-cell loops for normal operations.
- Use `CacheService` only for non-sensitive, safely refreshable reference data.
- Use `PropertiesService` for secrets and environment configuration.
- Use explicit validation and authorization for every server function.
- Return structured results such as `{ ok, data, error, requestId }`.
- Never expose stack traces or secrets to the client.
- Keep functions small and testable; avoid one giant `Code.gs` file.
- Add audit entries for changes to owner, deadline, priority, status, verification, user role, and settings.
- Create triggers through one idempotent setup function; do not create duplicate triggers on every deployment.
- Add a test mode so reminders can be sent only to an admin/test chat until approved for production.

## 9.4 Google `clasp` workflow

Antigravity edits files in a local project folder. Use Git for checkpoints and `clasp` for syncing the GAS project.

Recommended command flow:

```bash
npm install -g @google/clasp
# Enable Apps Script API in the Google account settings first.
clasp login
clasp create-script --type standalone --title "MMU - Maintenance Monitoring Update"
clasp push
clasp open-script
```

For later updates:

```bash
git status
git add .
git commit -m "MMU: complete stage N"
clasp show-file-status
clasp push
```

Create and update deployments only after a stage passes review. Do not push unreviewed changes directly to the production deployment.

**Important `clasp` cautions:**
- The `clasp` README says it is an open-source tool, not an officially supported Google product.
- `clasp push` replaces the remote project's code set; it is not a safe per-file patch. Review the file status and commit locally before pushing.
- The repository currently warns that its default OAuth client is scheduled to be disabled on 1 March 2027. Before relying on it long term, follow the current `clasp` instructions for bringing your own Google Cloud project / OAuth client.

## 9.5 Authentication decision gate

GAS web apps can execute as the deploying user or as the user accessing the app; each mode has different permission implications. The implementation must not assume the user's email is available in every deployment context.

Stage 0/1 must prototype and document the chosen mode:
- Preferred when all employees use a supported Workspace domain: authenticated Google access restricted to the approved domain plus an application user allowlist.
- If staff use mixed personal Gmail and Workspace accounts or the email identity is not reliably available: implement verified email one-time-code login with server-side sessions, expiry, rate limits, and logout; never trust email passed by browser code.

Do not make the Web App anonymously accessible without a real application authentication layer.

## 9.6 Capacity and limits

The initial 10–30 user scale is reasonable for a carefully batched Sheets-backed GAS MVP, but Google quotas and execution limits can change. Measure response time, trigger duration, UrlFetch usage, and Sheets access during pilot. If the system becomes high-volume or transaction-heavy, plan a later migration to a database service rather than overengineering the first version.

---

# 10. Security, Safety, and Audit Requirements

- Telegram bot token stored in Script Properties only.
- Spreadsheet ID and Drive folder ID stored as environment configuration, not exposed to the browser.
- Restrict access to authorized users.
- Verify role and record scope in every server-side operation.
- Validate user input and file type/size server-side.
- Use pairing code expiry, single-use validation, and rate limiting.
- Record who created, changed, verified, or cancelled important records.
- Do not store passwords or long-lived auth tokens in Sheets.
- Do not include sensitive personnel details in Telegram notifications; send short task metadata and a link to MMU.
- Provide a Telegram disconnect / revoke function.
- Never let automated reminders authorize work, bypass permits, or instruct high-risk action.
- Retain original deadline and change history when deadlines are revised.
- Provide employee comment / clarification in performance reviews.

---

# 11. Acceptance Criteria

The MVP can be accepted when all the following work in a test deployment:

1. Admin-authorized Manager can register and deactivate users.
2. The system enforces Manager, Officer, and Technician access boundaries on the server.
3. Manager can create a measurable target and assign an Officer owner.
4. Officer can create tasks from a target and assign a primary Technician PIC.
5. Technician sees only permitted work and can acknowledge, start, update, block, and submit it.
6. Officer can verify or return a submitted task for rework with a reason.
7. A Technician can report an abnormality without an existing task.
8. A blocker has a named owner and expected resolution date.
9. Telegram can be paired using a time-limited code and sends a confirmation message.
10. A test reminder can be queued, sent, and logged without exposing the bot token.
11. Duplicate reminder generation does not send duplicate messages.
12. Transient Telegram errors are retried; permanent errors are marked failed and visible to an admin.
13. Weekly review and monthly scorecard can be generated from recorded data.
14. Performance formula and period boundaries are consistent and reviewable.
15. Important changes are recorded in `AUDIT_LOG`.
16. The interface is usable on desktop and mobile.
17. User-facing error states are clear; failed requests never display false success.
18. Trigger setup is idempotent and does not create duplicate scheduled triggers.
19. Backup and recovery steps are documented.
20. No production deployment occurs before staging/pilot sign-off.

---

# 12. Success Metrics

Use the first 30 days to establish a baseline. The following are initial targets, not immutable standards:

| Metric | Initial target |
|---|---:|
| Active task with one primary PIC | 100% |
| Active task with due date | 100% |
| On-time task completion | ≥90% |
| Daily/weekly work update compliance | ≥95% |
| Overdue rate | <10% |
| Blocker with named owner | 100% |
| Telegram account pairing | ≥95% of active users |
| Reduction in Manager manual reminders | Establish baseline, then target ≥30% reduction by end of pilot |

Review targets after the first 30-day pilot; do not manipulate task deadlines or close tasks prematurely to achieve percentages.

---

# 13. Implementation Governance

- Work one Antigravity stage at a time.
- Each stage must create a review artifact and pass acceptance checks before the next stage starts.
- Antigravity must not silently refactor unrelated modules while implementing a stage.
- Every stage ends with: changed files, summary, test results, known limitations, security considerations, screenshots where UI changed, and explicit items needing user decision.
- Make one Git commit per accepted stage.
- Keep development/test and production GAS projects separate when practical.
- Use synthetic data in screenshots and tests; do not expose employee personal data.

---

# 14. Official Technical References

- Telegram Bot API: https://core.telegram.org/bots/api
- Telegram Bots FAQ: https://core.telegram.org/bots/faq
- Google Apps Script Web Apps: https://developers.google.com/apps-script/guides/web
- Google Apps Script `UrlFetchApp`: https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app
- Google Apps Script quotas: https://developers.google.com/apps-script/guides/services/quotas
- Google `clasp` guide: https://developers.google.com/apps-script/guides/clasp
- Google `clasp` repository: https://github.com/google/clasp
- Antigravity Rules: https://antigravity.google/docs/rules/
- Antigravity Prompting: https://antigravity.google/docs/learn/prompting/
- Antigravity Workflows status: https://antigravity.google/docs/ide/workflows/

---

# 15. Definition of Done

MMU MVP is complete only when the acceptance criteria pass in a staging deployment, the pilot group uses it for real work for an agreed test period, notification errors are observable, role permissions are verified, and the Manager / Officer / Technician workflows are documented. A visually complete dashboard without working task ownership, data integrity, permission checks, and real notification tests is not an MVP release.
