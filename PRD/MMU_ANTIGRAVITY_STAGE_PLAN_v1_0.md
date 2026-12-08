# MMU — Antigravity Staged Development Plan

**Companion to:** `MMU_PRD_v1_0.md`  
**Goal:** Build MMU in small, reviewable increments using Google Antigravity, GAS, Google Sheets, Telegram Bot API, Git, and `clasp`.

---

# 1. How to Work With Antigravity

Do not ask Antigravity to build the entire application in one prompt. That produces too many simultaneous assumptions, makes review difficult, and increases the risk of a large rewrite.

Use this cycle for every stage:

1. Open the MMU project folder in Antigravity.
2. Give Antigravity only the prompt for the current stage.
3. Ask it to inspect the PRD and current files before editing.
4. Ask it to prepare a plan / implementation artifact first if the change is more than trivial.
5. Approve only the plan and file scope for that stage.
6. Let it implement only that stage.
7. Review the code diff, UI preview/screenshots, tests, and known limitations.
8. Fix defects before proceeding.
9. Run the stage acceptance checklist.
10. Commit the accepted result in Git. Push to GAS only when the stage requires a GAS test.

**Review gate:** do not start the next stage while a P0 acceptance test from the current stage is failing.

Antigravity documentation currently distinguishes persistent project rules from multi-step skills. The old Workflows feature is documented as deprecated. Use `AGENTS.md` for persistent project rules and keep the stage prompts as Markdown files in `prompts/`; do not make the project depend on legacy workflow commands.

---

# 2. Project Folder Setup

Recommended root folder:

```text
MMU/
├── AGENTS.md
├── README.md
├── PRD/
│   ├── MMU_PRD_v1_0.md
│   └── MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md
├── prompts/
├── src/
├── tests/
├── docs/
├── .gitignore
└── CHANGELOG.md
```

Use Node.js and `clasp` only after the local project structure is ready. Enable the Apps Script API and authenticate using the intended Google account. Do not commit `.clasp.json`, local OAuth credential files, bot tokens, or other secrets.

---

# 3. Persistent Project Rules — `AGENTS.md`

Create this file in the MMU repository root and keep it active throughout development:

```md
# MMU Project Rules

1. Read PRD/MMU_PRD_v1_0.md before implementing a feature.
2. Build only the stage explicitly requested. Do not implement future stages early.
3. Do not redesign or refactor unrelated modules without approval.
4. Keep frontend, backend services, data access, validation, and integrations separated.
5. Backend authorization is mandatory for every read/write operation. UI hiding is not security.
6. Never trust role, user ID, email, owner ID, or permissions supplied only by the browser.
7. Never hardcode Telegram bot tokens, spreadsheet IDs, Drive IDs, or credentials in source code.
8. Store secrets in Apps Script Script Properties. Never send secrets to the browser or write them to logs.
9. Use stable IDs; never use Google Sheets row numbers as record IDs.
10. Use batch Sheets reads/writes and LockService where concurrent writes can conflict.
11. Keep operations idempotent where triggers, retries, or repeated requests may occur.
12. All task, target, role, deadline, verification, and cancellation changes must be auditable.
13. Do not bypass safety procedures, permits, isolation/LOTO, or work authorization.
14. Do not create false success UI when a backend request fails.
15. Keep UI clean, mobile-first, readable, and consistent with Industrial Integrity:
    Navy #1B263B, off-white #F8F9FF, restrained blue accent, Inter typography.
16. Use Indonesian labels and Asia/Jakarta timezone for user-facing dates.
17. Add or update tests for every behavior changed.
18. At the end of each stage, report files changed, tests executed, test results,
    known limitations, security concerns, screenshots if UI changed, and the next stage dependency.
19. Do not deploy to production without explicit approval.
20. Never commit secrets, employee personal data, real bot tokens, or production spreadsheet data.
```

---

# 4. Stage Roadmap and Review Gates

| Stage | Name | Scope | Review result |
|---|---|---|---|
| 0 | Project setup & technical proof | Repo, PRD, AGENTS.md, auth proof, GAS feasibility | Approved architecture note |
| 1 | Database foundation | Sheet schema, initializer, repository layer, dummy data | Database test report |
| 2 | Authentication & roles | Login, session, role checks, user admin | Role/security test report |
| 3 | UI shell & dashboards | Navigation, role dashboards, responsive layout | Screenshots and UX approval |
| 4 | Target & task management | Target, task CRUD, assignments, statuses, audit | Workflow test report |
| 5 | My Work, blocker & evidence | Technician self-execution, blocker, abnormality, Drive upload | End-to-end task demo |
| 6 | Telegram integration & reminders | Bot pairing, polling, queue, outbound reminders | Telegram integration test |
| 7 | Weekly/monthly performance | Reviews, scorecard, feedback, summaries | Formula validation report |
| 8 | QA, staging, pilot & release | Security tests, data backup, deploy, pilot fixes | Pilot sign-off |

Recommended sequence is linear. Small UI polishing can occur after a stage, but do not start performance scoring until the task data and verification flow are stable.

---

# 5. Stage Specifications and Copy/Paste Prompts

## STAGE 0 — Project setup and technical proof

### Objective
Create a controlled local project and verify the risky technical assumptions before building business features.

### Antigravity tasks
- Inspect the PRD and stage plan.
- Create the repo folders, `AGENTS.md`, `README.md`, `.gitignore`, and `CHANGELOG.md`.
- Do not build functional app pages or business workflows yet.
- Create a technical decision note covering GAS deployment mode, identity retrieval, Google account mix, Drive file access, and `clasp` setup.
- Build only tiny proof-of-concept functions if needed to test the deployment identity and GAS connectivity.
- Identify exactly how the project will be connected to a standalone GAS project.

### Copy/paste prompt

```text
We are starting Stage 0 of MMU — Maintenance Monitoring Update.
Read PRD/MMU_PRD_v1_0.md and this staged plan in full.

Your task is ONLY project setup and technical proof. Do not build application features.
Create the project directory structure, AGENTS.md, README.md, .gitignore,
CHANGELOG.md, and a technical decision note under docs/.

Verify and document:
1. A workable local development and Git approach.
2. How this local project will connect to a standalone GAS project using clasp.
3. The deployment identity options and whether the intended users can be reliably
   identified server-side. Do not assume Session.getActiveUser().getEmail() works
   in every deployment context.
4. Whether users will be restricted to a Workspace domain or whether a verified
   email OTP approach is required for mixed Google accounts.
5. How Drive uploads will be authorized and stored.
6. Required Apps Script scopes and secrets, without using real secrets.

Do not create the production spreadsheet, real Telegram bot, or production deployment.
Do not commit credentials. End with a Stage 0 report and list unresolved decisions.
```

### Acceptance / review checklist
- [ ] Folder structure exists and is tidy.
- [ ] `AGENTS.md` contains project guardrails.
- [ ] `.gitignore` excludes `.clasp.json`, `.clasprc.json`, secrets, test exports, and local environment files.
- [ ] Authentication approach is proven or explicitly marked as a blocker.
- [ ] GAS deployment model is documented.
- [ ] No functional scope has been built prematurely.

**Review gate:** approve the authentication approach before Stage 2.

---

## STAGE 1 — Database foundation

### Objective
Create the Google Sheets schema and reliable repository functions, without building the complete UI.

### Antigravity tasks
- Implement a database initializer for only the six core sheets: `USERS`, `TARGETS`, `TASKS`, `TASK_UPDATES`, `AUDIT_LOG`, and `APP_SETTINGS`.
- Add a schema registry for future tables, but create each future table only in the stage that implements that feature.
- Add schema versioning and safe, idempotent migration behavior.
- Add repository helpers for read-by-ID, list/filter, insert, update, and soft-deactivate.
- Use stable IDs, header mapping, batch operations, and locks where needed.
- Create synthetic dummy data for Manager, Officers, Technicians, targets, and tasks.
- Add a database health-check function.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 1: Database Foundation.
Read the PRD database schema and AGENTS.md.

Create the Google Sheets initializer for ONLY the six Stage 1 core tables: USERS,
TARGETS, TASKS, TASK_UPDATES, AUDIT_LOG, and APP_SETTINGS. Add a schema registry
that declares the future tables from the PRD but does not create them until their
implementation stage. Use schema versioning and safe, idempotent migrations.
Implement a small repository
layer that maps objects by header names rather than scattered numeric column
indexes. Use stable IDs; never use row number as business ID. Use batch read/write
and LockService where appropriate.

Create synthetic test data only. Do not create UI, authentication, Telegram,
performance scoring, or task business workflows in this stage.

Add tests or callable test functions for initialization, insert, update, lookup,
missing sheet detection, and duplicate ID prevention. End with a schema inventory,
changed-file list, test report, and known limitations.
```

### Acceptance / review checklist
- [ ] The six core tables and their headers match the PRD.
- [ ] Future table definitions are registered but not prematurely initialized.
- [ ] Running initializer twice does not duplicate sheets or damage data.
- [ ] IDs are stable and unique.
- [ ] Insert/update/read functions work against a test spreadsheet.
- [ ] Empty and malformed records are handled safely.
- [ ] No Telegram token or production data exists in the workbook.

**Review gate:** inspect every sheet header before allowing feature development.

---

## STAGE 2 — Authentication and role-based access

### Objective
Ensure each person is correctly identified and server functions enforce role permissions.

### Antigravity tasks
- Implement the authentication design approved in Stage 0.
- Implement session lifecycle and expiry.
- Implement user directory management.
- Implement authorization helpers such as `requireUser`, `requireRole`, and `requireRecordScope`.
- Add tests for cross-role and cross-user access attempts.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 2: Authentication and Role-Based Access.
Use the authentication decision approved in docs/technical-decisions.md.

Implement secure server-side user identification, session handling, expiry,
logout, active-user checks, and role/record-scope authorization for Manager,
Officer, and Technician. Do not trust email, role, user ID, or owner ID sent by
browser JavaScript. Every server function that reads or mutates business data
must enforce authorization on the backend.

Add a permission matrix test suite, including attempts by a Technician to read
another Technician's private records, edit another person's task, verify their
own task, or change their role. Do not build target/task business screens yet.

Do not make the web app anonymously accessible unless the verified authentication
layer explicitly protects every request. End with security findings and test results.
```

### Acceptance / review checklist
- [ ] Valid users can sign in and sign out.
- [ ] Inactive users are blocked.
- [ ] Role is loaded from the server-side user record.
- [ ] Technician cannot access another user's private records.
- [ ] Officer is restricted to assigned team scope.
- [ ] Manager scope works as specified.
- [ ] Session expiry and invalid session are handled.

**Review gate:** do not build data screens until role tests pass.

---

## STAGE 3 — UI shell and role dashboards

### Objective
Build and review the overall experience using synthetic/mock data before connecting every feature.

### Antigravity tasks
- Create app shell, login shell, navigation, header, user menu, responsive layout.
- Create role-aware dashboards for Manager, Officer, and Technician.
- Build reusable task cards, status chips, priority labels, empty states, and loading/error states.
- Use static mock data only; no business writes yet.
- Provide desktop and mobile screenshots.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 3: UI Shell and Role Dashboards.
Use the approved visual direction: Industrial Integrity, navy #1B263B,
off-white #F8F9FF, restrained blue accent, Inter typography, clean Apple-like
clarity, mobile-first.

Create a consistent responsive app shell and role-specific dashboards using
synthetic mock data only. Manager dashboard should focus on department exceptions,
Officer dashboard on team execution, and Technician dashboard on the question
"Apa yang harus saya kerjakan berikutnya?".

Include navigation, task cards, status/priority labels, loading state, empty state,
error state, and a clear mobile layout. Do not connect business CRUD or Telegram.
Do not invent extra product modules. Provide screenshots at desktop and mobile
breakpoints and a concise UI review report.
```

### Acceptance / review checklist
- [ ] Three role dashboards are visually distinct but consistent.
- [ ] Technician can identify the next task quickly.
- [ ] Manager sees overdue, blockers, risks, and progress—not excessive task detail.
- [ ] Layout works at common phone and desktop widths.
- [ ] Indonesian labels are consistent.
- [ ] Loading, empty, and error states are present.

**Review gate:** approve dashboard hierarchy and navigation before feature wiring.

---

## STAGE 4 — Target and task management

### Objective
Implement the central business workflow: Manager sets target; Officer converts it to tasks; Technician receives an owned task.

### Antigravity tasks
- Implement Target CRUD and target measurement.
- Implement Task CRUD, assignment, status transitions, and deadline changes.
- Add one primary PIC and optional supporters; create the `TASK_SUPPORTERS` migration.
- Implement task history and audit log.
- Connect dashboard widgets to real data.
- Do not add Telegram yet.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 4: Target and Task Management.

Implement backend services and UI for:
1. Manager creates measurable department targets and assigns an Officer owner.
2. Officer creates tasks linked to a target and assigns one primary Technician PIC.
3. Authorized users can update task priority, dates, and details within their scope.
4. The task state machine exactly follows the PRD.
5. Owner, deadline, priority, status, verification, and cancellation changes are
   written to AUDIT_LOG with before/after values and reason where required.
6. Target progress follows its configured measurement method.

Do not implement Telegram, recurring task generation, performance score, or
advanced analytics yet. Connect only the relevant dashboard cards to real records.
Add tests for all allowed/forbidden status transitions and role permissions.
```

### Acceptance / review checklist
- [ ] Manager can create target and assign Officer.
- [ ] Officer can create task and assign Technician.
- [ ] Every task has exactly one primary PIC.
- [ ] Task status transitions follow the PRD.
- [ ] Overdue is derived and not saved as task status.
- [ ] Deadline/owner changes preserve history and reason.
- [ ] Unauthorized role actions are rejected on the server.

**Review gate:** run a complete Manager → Officer → Technician assignment demo.

---

## STAGE 5 — My Work, blockers, abnormality, and evidence

### Objective
Make the Technician experience self-executing and give the Officer clear blocker ownership.

### Antigravity tasks
- Implement My Work filters: today, upcoming, in progress, blocked, submitted, verified/rework.
- Implement acknowledge, start, progress update, submit, and rework actions.
- Implement task checklists and evidence upload to Drive.
- Implement blocker lifecycle with owner and expected resolution.
- Implement abnormality report and Officer triage.
- Add simple recurring task templates and idempotent daily/weekly/monthly generation rules.
- Do not add automatic Telegram notifications yet.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 5: My Work, Blockers, Abnormality Reports, and Evidence.

Build the Technician My Work page with clear next action, due date, priority,
status, and task owner. Add acknowledge, start, progress update, report blocker,
submit for verification, and rework flows. Add task checklist responses and
Drive attachment upload with server-side validation.

Implement blocker records with type, impact, support required, proposed solution,
owner, expected resolution date, and resolution. Implement Technician abnormality
reports and Officer triage into accepted/task-created, rejected with reason,
duplicate, or clarification requested. Add simple recurring task templates and
idempotent daily/weekly/monthly generation rules.

Do not implement Telegram or performance scoring in this stage. Respect all
competence, permit, LOTO, and safety restrictions. Add end-to-end tests and show
a realistic mobile Technician workflow.
```

### Acceptance / review checklist
- [ ] Technician sees work grouped by date and status.
- [ ] Task update history is recorded.
- [ ] Required checklist items cannot be skipped.
- [ ] File upload is restricted and stored in the configured Drive folder.
- [ ] Blocker requires an owner and expected resolution date.
- [ ] Officer can triage abnormality reports.
- [ ] Recurring task generation does not create duplicates when executed repeatedly.
- [ ] Work cannot be marked verified by Technician.
- [ ] Rework reason is visible to the task owner.

**Review gate:** perform a mobile end-to-end task with one blocker and one rework cycle.

---

## STAGE 6 — Telegram bot pairing and reminder engine

### Objective
Connect MMU with Telegram in a controlled test mode and prove notifications are reliable and non-duplicative.

### Antigravity tasks
- Add Script Properties configuration for bot token and bot settings.
- Implement one-time pairing code generation and verification.
- Implement Telegram `getUpdates` polling and `update_id` cursor storage.
- Implement notification queue and log.
- Implement test-chat mode first.
- Implement reminder scheduler and idempotency keys.
- Add retry handling and Telegram rate limiting.
- Do not build a full Telegram chatbot.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 6: Telegram Integration and Reminder Engine.
Use Telegram Bot API, not WhatsApp. Read the official API docs when necessary.

Requirements:
1. Bot token is read only from Apps Script Script Properties.
2. Implement a one-time, expiring pairing code shown to the logged-in user.
3. User sends /start <code> to the bot; GAS time-driven polling uses getUpdates
   to validate the code and store the Telegram chat_id for that MMU user.
4. Store the last processed update_id and make update processing idempotent.
5. Use polling only in this MVP; do not configure a webhook at the same time.
6. Implement NOTIFICATION_QUEUE and NOTIFICATION_LOG, including idempotency,
   attempts, retry/backoff, permanent failure, HTTP/API error details, and timestamps.
7. Implement task assigned, due soon, due today, overdue, blocker, and review-ready
   notification events according to the PRD.
8. Implement a TEST_MODE that routes messages only to an approved test chat until
   an admin explicitly turns it off.
9. Respect Telegram limits and handle 429 / retry_after.
10. Never claim an API-accepted message was read by the user.

Do not expose the bot token to frontend or logs. Do not implement task editing
through Telegram chat. Include a manual test plan using a test bot and test users.
```

### Acceptance / review checklist
- [ ] Test users can pair through an expiring one-time code.
- [ ] Pairing cannot be reused or used after expiry.
- [ ] Bot token exists only in Script Properties.
- [ ] Duplicate update or scheduler execution does not create duplicate pairing or reminders.
- [ ] All message types tested in test mode.
- [ ] Rate-limit and blocked-bot errors are visible and handled.
- [ ] Queue/log clearly distinguishes API acceptance from read receipt.
- [ ] No scheduled message goes to real employees before user approval.

**Review gate:** approve test notifications and reminder frequency before production routing.

---

## STAGE 7 — Weekly and monthly performance review

### Objective
Create a transparent, evidence-based review process from stable task and target records.

### Antigravity tasks
- Implement weekly review summary.
- Implement monthly scorecard using weights and definitions in PRD.
- Implement reviewer comments, employee clarification, and coaching commitments.
- Ensure scope changes, cancelled tasks, and documented blockers are treated consistently.
- Add formula tests with hand-calculated examples.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 7: Weekly and Monthly Performance Review.

Implement weekly operational review and monthly performance scorecard using the
formulas and safeguards in the PRD. Show the underlying counts and records behind
each score so an employee and reviewer can understand how it was calculated.
Add reviewer feedback, employee comment/clarification, and coaching commitments.

Do not create opaque AI ratings, automatic disciplinary recommendations, or
leaderboards. Do not penalize documented external blockers without review. Keep
safety and quality above speed. Add tests using hand-calculated sample data for
each component and the overall score.
```

### Acceptance / review checklist
- [ ] Weekly review summarizes commitments, verified work, overdue tasks, and blockers.
- [ ] Monthly scorecard calculates all components using the PRD weights.
- [ ] Cancelled tasks and approved scope changes are handled consistently.
- [ ] Scores can be traced to source records.
- [ ] Employee can add clarification.
- [ ] Manager / Officer can set a follow-up coaching action.
- [ ] No automatic disciplinary conclusion is generated.

**Review gate:** validate example employee score manually before accepting the scorecard.

---

## STAGE 8 — QA, staging, pilot, and release

### Objective
Verify security, reliability, usability, and operating readiness before production use.

### Antigravity tasks
- Run full regression tests for all roles.
- Test on desktop and mobile.
- Test trigger idempotency and notification retries.
- Test backup/restore procedure.
- Review privacy and access to Drive attachments.
- Create staging deployment and pilot checklist.
- Document production rollout and rollback.
- Do not publish production without explicit user approval.

### Copy/paste prompt

```text
Implement ONLY MMU Stage 8: Quality Assurance, Staging, Pilot, and Release Readiness.

Do not add new product features. Review the complete MMU system against the PRD
acceptance criteria. Run role/security tests, data integrity tests, task workflow
tests, Telegram pairing/notification tests, trigger idempotency tests, Drive access
tests, and desktop/mobile UI checks.

Create a defect register with severity (P0/P1/P2), reproduction steps, owner, and
fix status. Fix P0 defects before sign-off. Prepare staging deployment instructions,
backup/restore instructions, rollback plan, pilot user guide, and 30-day pilot
measurement sheet. Do not deploy to production or send messages to real employees
without explicit approval.

End with a release-readiness report and a list of unresolved risks.
```

### Acceptance / review checklist
- [ ] All P0 defects resolved.
- [ ] Role and data scope tests pass.
- [ ] Telegram test mode and real-user routing are separately controlled.
- [ ] No secret or real employee data in source control.
- [ ] Backup and restore tested.
- [ ] Production rollback plan exists.
- [ ] Pilot group and support owner identified.
- [ ] Manager, Officer, Technician guides prepared.
- [ ] Release is not deployed without approval.

---

# 6. Standard Antigravity Stage Review Template

After every stage, ask Antigravity to fill this report:

```text
STAGE REVIEW REPORT

Stage number/name:
Scope requested:
Scope completed:
Files created/changed:
Database changes:
UI changes (screenshots/preview links):
Tests executed:
Test results (pass/fail):
Security checks:
Known limitations:
Open decisions:
P0/P1/P2 defects:
Manual review steps for the user:
Git commit recommendation:
GAS push/deployment required? Why?
Ready for next stage? YES / NO
```

---

# 7. Recommended Review Rhythm

- **After Stage 0:** approve architecture, identity, and account model.
- **After Stage 1:** review Google Sheets schema before adding records through UI.
- **After Stage 2:** test all roles and unauthorized access attempts.
- **After Stage 3:** review dashboard layout on desktop and mobile.
- **After Stage 4:** test the Manager → Officer → Technician task flow.
- **After Stage 5:** test blocker, evidence, abnormality, and rework flows.
- **After Stage 6:** test Telegram with a private test bot and selected test chats.
- **After Stage 7:** manually verify score calculations.
- **After Stage 8:** approve or reject the pilot release.

Do not move to the next stage because Antigravity says “done.” Move only when the acceptance checklist passes.

---

# 8. Deployment Notes

- Keep a separate GAS development project and production project when practical.
- Keep `.clasp.json` and OAuth credential files local and out of Git.
- Run `clasp show-file-status` before every push.
- Commit accepted changes before `clasp push`.
- Create a GAS version and update the staging deployment for test cycles.
- Never make unreviewed changes directly in the live production deployment.
- Monitor GAS quotas, trigger runtime, Sheets access, and Telegram request failures during the pilot.

---

# 9. Initial 30-Day Pilot

Suggested pilot sequence:

**Week 1:** one Officer and a small Technician group; validate My Work, due dates, blocker flow, and usability.  
**Week 2:** expand to the remaining Officers; turn on Telegram reminders for test-approved recipients.  
**Week 3:** review overdue causes, update quality, and task ownership; adjust notification schedule.  
**Week 4:** conduct first formal weekly/monthly review and compare manual Manager reminder frequency against the baseline.

Pilot exit criteria:
- Most active tasks have a single clear PIC and deadline.
- Team members consistently use My Work and update task status.
- Telegram pairing and reminders operate without duplicate spam.
- Officer follows up routine issues without Manager intervention.
- Manager dashboard surfaces exceptions accurately.
- No unresolved P0 security or data-integrity issue.

