# Prompt — Stage 0: Project Setup & Technical Proof

Referensi sumber: [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)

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
