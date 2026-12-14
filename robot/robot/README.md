# robot

Runs the extractors and sends their output to the Point Prod API (`POST /api/ingest`). One run = one *pass*: the activities (*jobs*) of `config/robot.json` one after the other, each one extracted and sent before the next starts, all of them extracting from the same **sessions**, one per site (Salesforce, Diabolocom, Grafana), opened once for the pass and closed at its end. `config/robot.json` holds everything but the secrets (`robot/.env`, see `.env.example`).

```bash
npm start                      # every activity in one pass: one session per site, shared by the activities
npm start -- --job b2b         # one activity (repeatable), run the same way; unknown names are rejected before anything opens
npm run push                   # resend the latest extraction files without opening any session
npm run schedule               # keep running and repeat the pass at the slots of "schedule"
npm test
```

From the project root: `npm run robot`, `npm run robot -- --job <activity>`, `npm run robot:push`, `npm run robot:schedule`. On Windows: `deploy/windows/run-robot.cmd` (the pass) and `deploy/windows/run-activity.cmd <activity>`.

## One pass

```
pass ─ lock ─┬─ job telco ──────────── POST /ingest/runs ─ sources ─ POST /ingest
             ├─ job conquest-energy ── POST /ingest/runs ─ sources ─ POST /ingest
             ├─ job inbound-energy ─── POST /ingest/runs ─ sources ─ POST /ingest
             └─ job b2b ────────────── POST /ingest/runs ─ sources ─ POST /ingest
                                        │
                      sources: salesforce ─┐  extractors/salesforce  session (opened once, at the first source that needs it)
                               diabolocom ─┤  extractors/diabolocom  session
                               grafana ────┘  extractors/grafana     session        all closed at the end of the pass
```

Between passes the sessions survive too: `shared/browser.js` saves each site's session cookies when its browser closes and sets them again at the next launch (Chrome alone drops them at exit), so a day normally starts with one sign-in per site and the next passes reuse it until the site ends the session (Salesforce: its inactivity timeout). Within a pass, Salesforce, Diabolocom and Grafana each see **one sign-in at most**, whatever the number of activities: the shared session is what keeps two activities from asking Salesforce for a verification code in the same thirty seconds (the second code is refused as already used, and repeated attempts get the account blocked). A pass with `--job b2b` goes through exactly the same steps for that one activity.

`src/sessions.js` holds the pass' sessions. A site whose session could not be opened (sign-in refused, blocked, site down) stays failed for the whole pass: every later source of that site reports the same error, and no second sign-in is attempted. An extraction that overruns `extractorTimeoutMinutes` fails, the site's session is closed (its browser is stuck) and the next source of that site opens a fresh one. Opening a session is bound by the same limit.

## From a job to the API payload

A job is `{ activity, team, sources }`. For each source (`src/run.js`) the robot:

1. asks the site's session for the report: `session.extract(report)` of `<project root>/<workspace>/src/session.js`, which also writes `<workspace>/output/<report>/<timestamp>.json` and `.csv` (with `--skip-extract`, the newest existing file is read instead);
2. maps each record through `fields` (payload key → extractor column header, or a list of headers where the first non-empty value wins), then through the source *kind* (`src/kinds.js`), and appends the items to `payload[kind.payloadKey]`.

The payload is `{ activity, team, runId, sources: [{ name, status, rows | error }], sales: [], leads: [], queueLeads: [], kpis: [] }`. A failed source is reported in `sources` and the others are still sent; when every source fails the run is closed with `/ingest/runs/:id/fail` and the API sends the failure email. The next activity starts whatever happened to the previous one.

`src/config.js` validates `robot.json` at start-up (URL, key variable, timeout, schedule, every job and source, including that each `workspace` folder exists and has its `src/session.js`), and `src/sessions.js` checks that every source's `report` is configured in its extractor, so a typo fails before any browser opens. Errors name the job and the source.

## Adding things

- **A source** to an existing activity: add a report to the extractor (`extractors/<name>/config/reports/`), then a `{ name, kind, workspace, report, fields }` entry under the job's `sources`. `kind` picks the payload list and the mapping; `fields` must provide the keys that kind expects (`sales`: externalId, agentName, opportunityName, phone, recordType, offer, provider, stage, accountId, date; `leads`: agentEmail, leads, date; `queueLeads`: agentEmail, queue, leads, date; `kpis`: key, value, date).
- **A kind** of source: one entry in `src/kinds.js` with `payloadKey` (the payload list, which the API must accept) and `map(record)` (picked record → payload item). The config validation and the error messages follow automatically.
- **An activity**: a new job in `robot.json` (`activity` = the API activity slug, `team` = the ingestion team slug, both existing on the API). It is part of the next pass; nothing to add on the Windows robot.
- **A site**: a new extractor workspace with a `src/session.js` exporting `openSession()` → `{ site, reports, extract(reportName) → { headers, records, file }, close() }` and `reportNames()`, plus its CLI `src/index.js` on top of it (see the existing ones).

## Lock and schedule

A pass takes `robot/.execution.lock` (`src/lock.js`): a second robot started meanwhile (a run by hand while the task runs, say) waits up to an hour for its turn instead of opening the same Chrome profiles; a crashed robot's lock goes stale after two minutes.

`schedule` = `{ from, to, everyMinutes, timeZone }` gives the daily slots (10:00, 12:00 … 20:00 Africa/Tunis by default). `--schedule` waits for the next slot, runs the pass, and waits again; without it the robot runs one pass and exits (what the Windows task uses).
