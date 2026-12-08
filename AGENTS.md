# MMU Project Rules

1. Read `PRD/MMU_PRD_v1_0.md` before implementing a feature.
2. Build only the stage explicitly requested. Do not implement future stages early.
3. Do not redesign or refactor unrelated modules without approval.
4. Keep frontend, backend services, data access, validation, and integrations separated.
5. Backend authorization is mandatory for every read/write operation. UI hiding is not security.
6. Never trust role, user ID, email, owner ID, or permissions supplied only by the browser.
7. Never hardcode Telegram bot tokens, spreadsheet IDs, Drive IDs, or credentials in source code.
8. Store secrets in Apps Script Script Properties. Never send secrets to the browser or write them to logs.
9. Use stable IDs; never use Google Sheets row numbers as business IDs.
10. Use batch Sheets reads/writes and LockService where concurrent writes can conflict.
11. Keep operations idempotent where triggers, retries, or repeated requests may occur.
12. All task, target, role, deadline, verification, and cancellation changes must be auditable.
13. Do not bypass safety procedures, permits, isolation/LOTO, or work authorization.
14. Do not create false success UI when a backend request fails.
15. Keep UI clean, mobile-first, readable, and consistent with Industrial Integrity: navy #1B263B, off-white #F8F9FF, restrained blue accent, Inter typography.
16. Use Indonesian labels and Asia/Jakarta timezone for user-facing dates.
17. Add or update tests for every behavior changed.
18. At the end of each stage, report files changed, tests executed, test results, known limitations, security concerns, screenshots if UI changed, and the next stage dependency.
19. Do not deploy to production without explicit approval.
20. Never commit secrets, employee personal data, real bot tokens, or production spreadsheet data.
