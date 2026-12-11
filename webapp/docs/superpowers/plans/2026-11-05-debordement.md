# Débordement Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation; request one independent review at the end. User explicitly requested to start working, so continue without intermediate approval pauses.

**Goal:** Add the read-only Débordement source and restricted metrics while preserving existing production behavior, and replace agent textareas with structured forms.

**Architecture:** Backend reads/parses Sheets after original ingestion and before extraction-state email; the robot is unchanged. API persists the new source separately with a nullable natural-key FK and exposes restricted mapping/stats endpoints. UI integrates one KPI and two columns in the original live activity view; mapping stays under Gestion.

**Tech Stack:** Node 22, google-auth-library, NestJS, Prisma 6.19.3/MySQL, Next 15/React 19, node:test.

**Spec:** `docs/superpowers/specs/2026-11-05-debordement-design.md`

## Global Constraints

- No production or Google Sheets writes; no existing metric/publication changes.
- Additive migration; secrets never committed/logged; old robot payloads supported.
- Integrated metrics: all authorized Point Prod readers/publication/public/email. Raw diagnostic endpoint: ADMIN only. Mapping: ADMIN and SUPERADMIN only.
- Preserve unmapped rows, exact daily totals, source dates, and old successful data on failures.
- No Git repository: use baseline copies, manifests and scoped diff; do not invent Git history.

## Review Focus

- Empty/invalid Sheets reads must not erase previous data or block existing-source ingestion.
- Repeated snapshots, missing aliases, changed mappings and duplicate rows must not double count or misattribute leads.
- Zero leads, blank client_raw and Google serial/text dates must calculate safely.
- Direct endpoint access must reject forbidden roles without leaking metrics in existing/public responses.
- Structured forms must retain bulk creation, current values on errors, and original responsable restrictions.

### Task 1: Parser and baseline

Files: `api/src/debordement/debordement-parser.ts`, `api/src/debordement/debordement-parser.spec.ts`.

- [x] Run API build, workspace tests and frontend typecheck on the baseline; retain logs.
- [x] Write/run failing parser tests for verified columns, serial/ISO/French dates, blank optional counts, strict invalid counts/dates, empty input, composite duplicate rejection, header reordering and preserved source dimensions.
- [x] Implement `parseDebordement(values)` returning normalized records; implement backend Sheets reader with readonly auth, bounded requests and sanitized errors.
- [x] Re-run backend parser tests; robot files must remain identical to baseline.

### Task 2: Additive storage, aggregation and mapping

Files: Prisma schema/migration, `api/src/debordement/*`, `api/src/app.module.ts`.

- [x] Write/run failing aggregation, permission, snapshot and mapping tests using literal source counts and an isolated database where available.
- [x] Add nullable unique agent alias and new mapped table with nullable natural-key FK and raw source key.
- [x] Implement `importRows(activityId, runId, rows)`, `summary(activityId, day)`, mapping-list and transactional assignment, including aliases cleared/changed and duplicate conflicts.
- [x] Add ADMIN-only stats and ADMIN/SUPERADMIN mapping controllers with date/activity validation.
- [x] Validate/generate Prisma and run API tests.

### Task 3: Backend integration before notification

Files: API ingest service/tests, API Sheets reader/dependency/configuration, deployment docs. Robot unchanged.

- [x] Write/run failing tests proving import completes before email, old payloads stay unchanged, and Sheets/storage failures preserve existing data and report failed source.
- [x] Run backend readDebordement after original source storage; append source status without changing the robot payload.
- [x] Import new rows before finalizing run and email. Do not add new metrics to public/published views or published emails.
- [x] Run full workspace tests and API build.

### Task 4: Restricted UI and structured forms

Files: integrated Debordement hook/Eloquant management tab, existing activity/manage screens, AgentsDrawer, web types and styles if needed, agent API optional field.

- [x] Add only the TR_debordement KPI for all authorized readers and lead_debordement/TR Débordement columns to the original view, without a separate panel/table or other new controls.
- [x] Add mapping table for ADMIN/SUPERADMIN under Gestion, including all agents and inline labeled input/save states.
- [x] Replace agent textarea with structured individual creation and repeatable roster inputs; add restricted alias field to creation/editing.
- [x] Preserve responsible permissions, current forms/errors and existing bulk duplicate semantics.
- [x] Verify frontend types/build and inspect the rendered UI.

### Task 5: Review and delivery

- [x] Exercise live source read in read-only mode against the implemented parser; verify totals 1002/103 against the captured snapshot (live source may have advanced).
- [x] Run complete workspace tests, Prisma validation, API build, frontend build; record failures and limitations.
- [x] Independently review baseline diff, fix material findings with regression coverage.
- [x] Provide migration/backend rollout instructions; robot unchanged; do not deploy without authorization.
