# Prompt — Stage 4: Target and Task Management

Referensi sumber: [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)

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
