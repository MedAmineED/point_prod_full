# Débordement — additive source and structured agent forms

User requests direct implementation without changing current calculations, permissions, publication, or existing extraction behavior. The working directory is not a Git repository; `.superpowers/debordement/baseline` and its SHA-256 manifest are the recoverable source baseline. No production deployment or Google Sheets writes are included.

## Verified source

Read-only Google service-account inspection of spreadsheet `1NqJ7jzKaLEQLd7goUcyUcuhXmT7c0KWARtQjBpXmXnk`, tab `Extract_Debordement_IB`, on 2026-11-05:

- Headers: `date_actual`, `first_day_of_week`, `first_queue`, `agent_team`, `assignment_site`, `pp`, `answered`, `client_raw`, `completed`, `agent_eloquant`.
- 282 rows, 10 dates; dates are Google Sheets serial dates, not UTC timestamps.
- 1,002 answered calls; 103 raw clients. 191 blank client counts mean no raw-client count and contribute zero to totals.
- All current rows belong to `FR_Box_4_Partner` / `Conquest Box` / `NCC - Tunis`.
- No missing source-agent identifiers or duplicate composite source keys.

## Data and safety

- Add nullable unique `Agent.agentEloquant`, database column `agent_eloquant`. Existing agents remain null until explicitly assigned. Identifiers are trimmed/lowercased, with internal spaces and punctuation preserved.
- Add Prisma `DebordementData`, database table `debordement_data`. Preserve the source identifier separately from a nullable foreign key to `Agent.agentEloquant`: unmatched source rows must be retained and included in source totals. Mapping changes relink matching raw rows transactionally, without changing historical source identifiers or another agent's mapping.
- Preserve date, week start, queue, team, site, pp, answered, nullable client_raw/completed, source identifier, run, and import timestamp. Unique key: activity/date/queue/team/site/source identifier.
- Refresh only dates represented in a successfully parsed snapshot, in one transaction on the new table. Repeated hourly snapshots replace totals; they never add totals again. Empty/malformed sheets or failed reads keep previously imported data. Existing sales/leads/KPIs and published snapshots are unchanged.
- Leads Débordement = answered. TR Débordement = sum(client_raw) / sum(answered), null when denominator is zero, per agent and total. Never average per-agent percentages or substitute the existing Salesforce client metric.

## Backend integration (robot unchanged)

- Add a backend-only, read-only Google Sheets step for Telco after the existing extraction payload is stored and before the extraction-state email is sent. Resolve the existing `google_api` JSON server-side or an explicitly configured credentials path; never expose keys in web code or logs.
- No robot source, configuration, dependency, scheduling or payload changes. The backend appends the new source status. A Debordement failure reports a partial extraction while allowing successful existing sources to be stored.
- Store new-source rows in a separate transaction after existing data storage and before run finalization/email. Failed robot runs also attempt the backend read before their failure email while retaining their original failure status. A new-table failure is reported as a source failure and must not roll back the existing source data.
- All existing Point Prod readers receive the integrated KPI and agent columns through their authorized live or published projection. Published/public/email figures come from the frozen publication snapshot. The separate raw-source summary endpoint remains an ADMIN diagnostic; mapping endpoints remain ADMIN/SUPERADMIN. Draft rights, publication rights, public identity filtering and today-only behavior are unchanged.
- ADMIN/SUPERADMIN can list/edit Eloquant mappings via dedicated endpoints, without gaining unrelated existing agent-edit rights. Add a restricted optional field to the existing ADMIN agent create/edit paths; responsables cannot set it.
- Existing agent/team-member responses omit the new restricted scalar for responsables. All alias changes use serializable transactions with conflict retries so concurrent structured edits cannot cascade a different raw source key onto the wrong agent.

## Interface

- In the original Point Prod views for all roles, the public page and publication email, add only a TR_debordement KPI card and two columns (lead_debordement and TR Débordement) in the existing agent table. No separate Débordement panel/table, extra counters, source identifier column or association controls on this screen. Existing calculations and correction permissions remain unchanged. Publication snapshots now include the additional figures and KPI; existing snapshots are not backfilled from live data.
- Add an Eloquant mapping tab under Gestion for ADMIN/SUPERADMIN. Show unmatched source identifiers to help manual assignment.
- Replace agent-creation textarea with a structured individual agent form (name, matricule, Diabolocom email, Salesforce name, Eloquant identifier for admins, team). Retain multi-agent roster creation through repeatable name inputs rather than pasted text. Existing edit forms stay structured and gain the restricted Eloquant field.
- Use existing styling, accessible labels, error states, and save/busy states. Preserve logical delete, restore, status, team-scoping, and import duplicate handling.

## Verification

Run baseline API build/tests and workspace tests. Add backend parser/date/validation/idempotence/aggregation/access-control/mapping/notification-order tests before implementation. Validate Prisma schema and migration on a disposable database if available, run full tests, API build, frontend typecheck/build, verify robot files match the baseline, and independently review the complete changes. Finish with deployment instructions and explicit limits of verification.

## Original TR presentation thresholds (user follow-up)

Original Telco TR uses exact ratios: below 5% red, from 5% up to but excluding 7% orange, at least 7% green. Missing TR stays neutral. Apply consistently to original cards, agent/team values, public views and publication email. Grafana and Débordement thresholds and all calculations remain unchanged.
