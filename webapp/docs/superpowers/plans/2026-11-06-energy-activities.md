# Energy activities implementation plan

**Goal:** Add Energy extraction and clean, scalable activity separation without changing the theme or deploying.
**Architecture:** Shared extractors with per-activity reports/jobs, dedicated Energy computation, activity-scoped navigation/history, and recipient activity scopes in the API.
**Tech stack:** Existing Node.js/Puppeteer, NestJS/Prisma/MySQL, Next.js/React/CSS.
**Spec:** `docs/superpowers/specs/2026-11-06-energy-activities-design.md`

## Constraints

No deployment or production database changes. Preserve Telco behavior and existing theme. No credentials in source, logs or documentation. This workspace has no .git, so work in place and do not initialize or commit a repository.

## Tasks

1. Energy: test computation/thresholds first; implement definition, seed and idempotent registration; discover Grafana panels; configure separate source reports and robot job; test selection/concurrent execution and document Windows launchers.
2. Dashboard: rebuild activity navigation and focused overview with existing tokens; add per-activity extraction history, URL filters, abortable requests, pagination and smooth accessible motion. Verify types and visual behavior.
3. Notifications: test recipient scope and controller validation first; add nullable activitySlugs migration, scope all notification producers, and implement admin recipient scope controls using shared themes. Generate Prisma client locally, never migrate production.
4. Integrate: API build, complete workspace tests, web typecheck/build, independent review and desktop/mobile/light/dark visual checks. Fix concrete findings. Report local implementation and pending deployment clearly.

## Review focus

- Fast activity/filter switching must never display the previous activity's data under the new heading.
- Per-activity histories must filter in the database before pagination; invalid dates/cursors/statuses fail safely.
- Targeted notification recipients must never receive notices from another activity or a missing activity context.
- Energy COMP sales are excluded from Vente but retained in Client deduplication and CC counts.
- Browser profiles cannot be used simultaneously by independent jobs; Windows exit status and logs remain useful.

## Progress

- Recon complete. User explicitly requested implementation and prohibited deployment. Proceed within this specification.
- Energy definition, reports/job and idempotent activity registration implemented. CC/client/TR/QoS behavior has dedicated tests; Telco rules remain unchanged.
- Activity chooser, focused dashboard, sidebar, guarded detail state, filtered/paginated run history and smooth reduced-motion-aware navigation implemented.
- Activity-scoped notification migration, validated recipient controls and all real email producers implemented. Migration remains unapplied.
- Independent review found two UI issues (late callbacks on activity switches and a misleading published-view label); both fixed and re-reviewed.
- Final workspace suite: 157 tests, 0 failures. API build, web typecheck and final web production build passed. The final rebuild includes the CSS compatibility correction and reduced-motion-aware route animation.
- Live Energy source verification: Salesforce 38 rows, including 2 COMP names; Diabolocom 40 agent rows; Grafana QoS 100%, TR 0.07281553398058252. Outputs are local only; no Energy ingestion or deployment.
- Ruling: the actual Diabolocom group is `FR_NCC_Energy_Conquest` (2796), verified through the source API. Use it instead of the supplied truncated `FR_NCC_Energy_Conques`.
- Ruling: populated Energy Grafana cards are NCC Tunis (QoS176/TR162 backed by151); Energy Global cells are blank placeholders.
- Ruling: this host's headful Chrome stalled even for existing Telco panels. Added optional CHROME_HEADLESS true/false override, tested default preservation, and set it true only in local robot/.env. Live headless checks succeeded; Windows defaults are unchanged.
- Visual QA used a temporary loopback-only API with synthetic records, not the production database. Checked activity isolation, filtered Energy history, notification scope save/reload, both themes and mobile layout with no page overflow. Evidence screenshots are in output/activity-ui-review. Temporary local servers are stopped at completion.
- No .git exists in the provided workspace; no repository initialization, commit or worktree was created. No production migration, registration, email, release or Windows task mutation was performed.
