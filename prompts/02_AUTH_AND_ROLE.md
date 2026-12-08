# Prompt — Stage 2: Authentication and Role-Based Access

Referensi sumber: [PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md](../PRD/MMU_ANTIGRAVITY_STAGE_PLAN_v1_0.md)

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
