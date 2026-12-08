# Prompt — Stage 6: Telegram Integration and Reminder Engine

Referensi sumber: [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)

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
