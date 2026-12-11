# Aymen Point Prod views implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement these tasks inline, then request a fresh review.

**Goal:** Give Aymen separate read-only draft and published pages and exclusive access to individual sales for every activity.

**Architecture:** Keep existing default Point Prod behavior. Add explicit live/published selection with server-side authorization, reuse the Point Prod UI across separate routes, and add a read-only paginated sales endpoint/page. Bind the new personal access to Aymen's existing OWNER account with matricule EMP-10000; do not grant it to other owners or IT.

**Tech Stack:** Existing NestJS/Prisma API, Next.js/React UI, node:test.

**Spec:** User request and clarification in this chat: separate draft/published pages; only Aymen sees individual sales records; protect production.

## Global constraints
- Existing aggregation, publication, corrections and robot ingestion behavior remains available to its current users.
- Aymen receives read access, not correction or publication permissions.
- No schema, password, credential, or production data changes.
- Reuse the current French UI, fonts, colors, components and responsive table styles.
- Build and verify before deployment; retain a code/database backup and rollback command.

## Review focus
- Explicit published requests and their history must use snapshots even for users allowed to see live data.
- Unauthorized direct sales requests and draft requests must fail at the API.
- A different OWNER account must not inherit Aymen's personal sales access.
- Invalid dates/pages, empty sales days, page changes and stale network responses must not mix activity/date data.
- Existing public Point Prod and admin publishing/correction permissions must not regress.

### Task 1: API modes and personal sales authorization
- [x] Write failing PointProdService mode/history tests for Aymen, published snapshots, and denied live requests.
- [x] Add explicit optional mode handling to view/history, validating the mode before data access.
- [x] Add capabilities to /auth/me and a dedicated sales controller guarded by Aymen's role and matricule.
- [x] Test denial for every other role/account, scoped date queries, pagination, invalid input, and empty results.
- [x] Run API build and node:test suite.

Interfaces: `PointProdMode = 'live' | 'published'`; optional `mode` query on Point Prod and history. `canViewDrafts` and `canViewSales` booleans on /auth/me. `GET /activities/:slug/sales?date=YYYY-MM-DD&page=1` returns activity, date, page, pageSize, total, totalPages and sales; 50 records per page.

### Task 2: Separate pages and navigation
- [x] Extract existing activity page into a reusable component with optional explicit mode.
- [x] Add /activities/[slug]/draft and /activities/[slug]/published routes; preserve date and mode in history navigation.
- [x] Add /activities/[slug]/sales with day selection, pagination, all sales fields needed to identify a sale, and loading/error/empty states.
- [x] Add Aymen-specific sidebar and activity navigation; keep existing default routes for everyone else.
- [x] Verify the production web build and browser behavior with fixture API data, including mobile, forbidden access, and navigation.

### Task 3: Review and production rollout
- [x] Obtain a fresh independent review of changes against the baseline snapshot and fix actionable findings.
- [x] Compare local baseline with deployed sources before overwriting any file.
- [x] Back up the current deployment and database; prepare a staged build and rollback.
- [x] Run staged API authorization checks and web route checks without production writes or notifications.
- [x] Switch only Point Prod build artifacts, restart its two services, and run read-only smoke checks for Aymen, other roles, and public pages.
- [x] Record checks and rollback location, then report links.

## Execution notes
- Workspace has no usable Git repository; use a source snapshot in `.superpowers/aymen-views/baseline` and a file-based review instead of worktrees/commits.
- Execute inline under the user's implementation request. Preserve existing dependencies and production service configuration.
