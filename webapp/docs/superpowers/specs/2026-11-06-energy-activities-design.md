# Energy and activity separation

## User requirements

- Implement locally only. Do not deploy, publish, migrate production, or modify Windows scheduled tasks.
- Keep the existing Point Prod theme, colors, typography, light/dark mode and production rules for Telco.
- Add `conquest-energy` as an independent robot job and dashboard activity with its own team, reports, KPI values and run history. Future activities use the same navigation and filtering.
- Salesforce opportunity types: `France : Opportunité Energie` OR `France : Opportunité Compensation Carbone`; retain the existing Conquest/Supervision_France and NCC - Tunis filters.
- Diabolocom group: user supplied `FR_NCC_Energy_Conques`; read-only service verification found the actual exact group `FR_NCC_Energy_Conquest` (id 2796). Use the verified name with the final t.
- Grafana: read Conquest Energy TR Ops and QoS. Verified dashboard configuration: Energy Global cells are blank placeholders; the populated NCC - Tunis cards use TR panel 162 backed by table 151 and QoS panel 176 backed by mixed-source panel 150. Read those actual cards, never Box panels or fabricated data.
- Energy columns: Nom & Prénom, Lead, Vente, Client, CC, TR. An opportunity name containing `COMP` (case insensitive) counts as CC and is excluded from Vente. Example: three opportunities including one COMP => Vente 2, CC 1. Client follows Telco phone deduplication, including all sales. TR = Client / Lead; no denominator => no rate.
- Energy has no Débordement columns, import or KPI.
- Energy thresholds (updated 6 November 2026): TR and TR_GRAFANA <10% red; >=10% and <15% orange; >=15% green. QoS <=85% red, strictly >85% and <90% orange, >=90% green. Use exact stored ratios before display rounding; no data stays neutral. Telco is unchanged.
- Admins control each notification recipient's scope: all activities (including future additions), or selected activities. The scope applies to robot results/incidents and publication emails, with existing event switches retained.

## Design decisions

- Dashboard: compact activity selection followed by exactly one clearly identified activity's detailed production and recent extractions. Selection is reflected in the URL; no shared rankings or mixed detailed totals.
- Sidebar: concise activity entries, expand only the current activity's views. Preserve available roles and rights. Activity-specific history links carry the activity query.
- Runs: activity, status and inclusive local-date range filters processed by the server before pagination. Use cursor pagination, load more, counts/empty/error/loading states, clear filters, and preserve filter state in the URL.
- Motion: existing easing and theme tokens, short fades/position transitions on deliberate navigation, filter changes and disclosure; keyboard focus and reduced-motion support.
- Notifications: one nullable JSON `activitySlugs` field on NotificationRecipient; null means all, [] means none. Existing recipients remain all. Validate selected slugs and fail closed for malformed scopes or activity-specific notices without context. Add a migration file but do not apply it to production.
- Register an Energy calculation definition. Reuse phone/client logic without changing Telco semantics or misusing the cybersecurity storage flag to mean CC.
- Seed new installs with Energy and provide a dedicated idempotent activity-registration script for an existing database. Do not run broad seeds or register production data during implementation.
- Keep Windows runs explicit with `--job telco` and `--job conquest-energy`. Provide launchers/logs and scheduling instructions; do not change the server itself.

## Validation

Meaningful tests for Energy calculations and boundaries, notification scoping and validation, run filters/pagination and permissions, job selection and concurrent browser protection. Build API, run workspace tests, typecheck/build web, and review desktop/mobile views in both themes. Live extractor checks are read-only source reads and write only local output, never ingest Energy to production before deployment approval.
