# Prompt — Stage 1: Database Foundation

Referensi sumber: [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)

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
