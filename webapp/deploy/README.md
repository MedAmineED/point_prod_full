# Deploying Point Prod (API + dashboard)

Target: `https://point-prod.nrjcallcenter.com` on the shared production server 137.74.47.140 (Debian 13, Apache, MariaDB, Node 20).
Installed there in `/var/www/point-prod`, API on 127.0.0.1:4610, dashboard on 127.0.0.1:3610.
The server runs other Node.js projects, so everything here is **added**, never changed in place:

| What | Point Prod's own | Shared with others (left untouched) |
| --- | --- | --- |
| Code | `/var/www/point-prod` (or the server's usual apps folder) | other app folders |
| Processes | systemd `point-prod-api`, `point-prod-web` | other apps (run in `screen` sessions / `npm start`) |
| Ports | 2 free ports on 127.0.0.1, checked with `ss -ltn` first | ports already in use |
| Apache | one new vhost `point-prod.nrjcallcenter.com.conf` | other vhosts, `apache2.conf` |
| MySQL | new database `point_prod` | other databases |
| TLS | `certbot --apache -d point-prod.nrjcallcenter.com` only | other certificates |

## Steps

```bash
# 1. Look first: ports, running apps, Apache sites, Node version
ss -ltnp; ps -eo pid,cmd | grep -E "node|next"; apache2ctl -S; node -v

# 2. Code (from the dev machine), without secrets, outputs or node_modules
rsync -az --delete --exclude node_modules --exclude .next --exclude 'dist' --exclude '.env' \
  --exclude output --exclude .browser-profile --exclude logo --exclude tools --exclude .claude ./ server:/var/www/point-prod/

# 3. Install only what the API and dashboard need
cd /var/www/point-prod && npm ci -w api -w web --include-workspace-root

# 4. Database and API config (api/.env from api/.env.example, production values:
#    DATABASE_URL to point_prod, PORT=<free>, HOST=127.0.0.1, WEB_URL=https://point-prod.nrjcallcenter.com,
#    new JWT_SECRET / CODE_PEPPER / ROBOT_API_KEY, SMTP_*)
mysql -e "CREATE DATABASE IF NOT EXISTS point_prod CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
cd api && npx prisma migrate deploy && npm run build && node --env-file=.env dist/seed.js   # prints the first access codes once

# 5. Dashboard build (API_URL is only used by Next's own /api proxy; Apache routes /api directly)
cd ../web && API_URL=http://127.0.0.1:<API_PORT> npm run build

# 6. Services
cp deploy/systemd/point-prod-api.service /etc/systemd/system/
sed 's/__WEB_PORT__/<WEB_PORT>/' deploy/systemd/point-prod-web.service > /etc/systemd/system/point-prod-web.service
systemctl daemon-reload && systemctl enable --now point-prod-api point-prod-web
journalctl -u point-prod-api -f     # logs (emails are printed here while SMTP is empty)

# 7. Apache vhost + HTTPS
sed -e 's/__API_PORT__/<API_PORT>/g' -e 's/__WEB_PORT__/<WEB_PORT>/g' deploy/apache/point-prod.nrjcallcenter.com.conf \
  > /etc/apache2/sites-available/point-prod.nrjcallcenter.com.conf
a2ensite point-prod.nrjcallcenter.com && apache2ctl configtest && systemctl reload apache2
certbot --apache -d point-prod.nrjcallcenter.com
```

## Updating later

For this existing production installation, stage a new timestamped folder under
`/var/www/point-prod-releases`; do not synchronize over the active release. Link the existing
API runtime configuration, install from the lockfile, generate Prisma Client and build/test
before switching either service. Preserve the current font bytes when building the web app.
Back up the database and service overrides, inspect pending migrations, then apply only the
expected changes during a short API maintenance window. Never run the initial user seed on
this existing database. Switch the two `50-point-prod-release.conf` overrides, validate the
authenticated API and served web assets, and retain the previous folders for rollback.

## Backend Débordement source

For the Débordement feature, the robot, its payload, its schedule and its extraction scripts were unchanged. The API reads
`Extract_Debordement_IB` after storing the existing extraction, and before sending its state email.
The import uses the Google Sheets **read-only** scope. It never writes to the spreadsheet.

1. Install the updated API/web dependencies from the lockfile. `google-auth-library` is now an
   explicit API dependency; credentials are never needed by the browser.
2. Provide the existing service-account JSON to the **API service user** on the server. Set
   `DEBORDEMENT_GOOGLE_CREDENTIALS` in `api/.env` to its absolute path (for example,
   `/etc/point-prod/google-service-account.json`). If unset, the API looks for exactly one JSON
   file in the project's `google_api` directory. Do not put key contents in logs, source code,
   browser assets or this document. The spreadsheet must be shared with that service account.
3. The defaults are spreadsheet `1NqJ7jzKaLEQLd7goUcyUcuhXmT7c0KWARtQjBpXmXnk`,
   tab `Extract_Debordement_IB`. Override using `DEBORDEMENT_SPREADSHEET_ID` and
   `DEBORDEMENT_SHEET_TAB` if necessary.
4. Apply `20261105140000_add_debordement` with the normal `prisma migrate deploy` command,
   then generate Prisma Client and build the API/web. This migration only adds a nullable
   `Agent.agent_eloquant`, its unique index and the separate `debordement_data` table. It does
   not rewrite sales, leads, publications, users or existing agent values.
5. Restart only `point-prod-api` and `point-prod-web`. No robot deployment or restart is needed.
6. In **Gestion → Identifiants Eloquant**, ADMIN/SUPERADMIN can map existing agents. Individual
   ADMIN create/edit forms also contain the field. Unmapped source rows are retained and counted;
   mapping an identifier links its imported history. Existing responsable permissions are unchanged.
7. The original Point Prod shows one `TR_debordement` KPI and two agent-table columns,
   `lead_debordement` and `TR Débordement`, for every existing role. Publication freezes these values
   into the snapshot used by published views, the public page and the publication email.
   Publish or republish a day to include its imported figures; older snapshots are not rewritten.
   Existing draft/publication permissions and the public page's today-only behavior are unchanged.
   Leads are `answered`; TR is `sum(client_raw) / sum(answered)`, with no rate for zero calls.
   Eloquant mapping stays restricted to ADMIN/SUPERADMIN.

A failed Sheets read, invalid snapshot or failed new-table transaction preserves previous
Débordement data and does not roll back the original extraction. Its failed-source status appears
in the extraction-state email. Refreshes replace represented dates instead of adding the daily
counts again; dates absent from the sheet are kept as history.

Set `DEBORDEMENT_ENABLED=false` and restart the API to disable the additional source if needed.
There is no reason to drop its table or reverse the migration to disable it.

Verification before deploying:

```bash
npm run build -w api
npm test
npm run typecheck -w web
npm run build -w web
# Optional real-database checks: ONLY a disposable localhost database whose name starts
# with point_prod_debordement_test. Never set this to the production database.
DEBORDEMENT_TEST_DATABASE_URL='mysql://...@127.0.0.1:PORT/point_prod_debordement_test' \
  node --test --experimental-test-isolation=none api/dist/debordement/debordement-database.spec.js
```

## Active production release — 2026-11-05

The running API and web use `/var/www/point-prod-releases/20261105T121344Z` through
`50-point-prod-release.conf` drop-ins for the two Point Prod systemd services. Updating only
`/var/www/point-prod` will not update the active application. Existing runtime configuration is
linked from `/var/www/point-prod/api/.env` and `/var/www/point-prod/api/config`; credentials are
backend-only under `/etc/point-prod/google_api` (directory 700, key 600).

Only migration `20261105140000_add_debordement` was applied with explicit user approval. A private
consistent backup and original-column hashes are under `/var/backups/point-prod/20261105T121344Z`.
All 14 existing business tables matched their before/after hashes and row counts. No seed, manual
source import, publication or email was performed. The new table starts empty; the backend imports
it on the next normal robot completion. Agents must be associated under Gestion, and a day must
be published to include its new figures in public views and publication emails.

Code rollback restores only the previous Point Prod service drop-ins recorded in
`service-overrides-before.json`, followed by daemon-reload and restarting these two services.
The previous application folder was retained. Do not drop the new schema, restore the database
or rerun a seed as part of a code rollback.

Post-activation label-only update: `Answered` is now displayed as `lead_debordement`; the stored
field, counters and TR calculation are unchanged.

Display-only follow-up: the web service now runs from the release's `web-full-agent-names`
subdirectory. Full names wrap without ellipsis; the new source headings wrap and table spacing
is tighter. The API service still uses the same release API directory. This web-only update
performed no database operations and did not restart the API or robot.

Email-layout follow-up: the API service now starts `api/dist-email-layout/main.js` in the same
release, with the same API working directory and environment. The renderer uses one full-width
ranking per row (760px email container), fixed column proportions, wrapping headers/names and
readable card rows. Only the API was reloaded; no database write, manual publication or test email
was performed. Previous API output and service override are retained for code rollback.

### QoS update — 5 November 2026

The active API output is now `api/dist-qos` under the same release. The prior
`api/dist-email-layout` output and its service override are preserved for rollback
in `/var/backups/point-prod/20261105T121344Z/qos/`. Only the API was restarted.
No database migration, manual import, publication or email was run.

The Telco definition accepts `QOS_GRAFANA` and shows the top **QoS** card through
all existing views and publication emails. The new `grafana-qos` robot source
reads the final rendered Conquest Box Global stat, Grafana panel171. It preserves
Grafana's mixed-source calculation and distinguishes loading, errors, zero and
No data. The displayed whole-percent rules are ≤85 red,86–89 orange,≥90 green.
The prior TR source, schedule, sales/leads and permissions are unchanged.

Robot source is updated in this workspace and the clean local `robot_point_prod`
checkout. `output/robot-qos-update-2026-11-05.patch` contains only that robot change,
without credentials or browser sessions. On another clean checkout of the same
robot version: stop its schedule, run `git apply --check <patch>` then
`git apply <patch>`, keep its `.env` and browser profiles, and restart the usual
schedule. No production extraction was forced. The next normal run must ingest
QoS; the next normal publication exposes that frozen value publicly and in email.

The active frontend is now `web-qos-cards` in the same release, with auto-fit cards
for medium desktop widths. It retains the full-agent-name layout. The build reused
the exact prior production font bytes after Google CSS returned URLs incompatible
with the current Next loader. `qos/web-service.conf` preserves the prior override;
`web-full-agent-names` remains intact for rollback. API activation and frontend
activation were separate, each restarting only its own service.

### Current runtime after font and Sheets-read fixes — 6 November 2026

- Web: `web-qos-font-fix` in the same release. A clean build corrected a cached
  HTML/CSS font-class mismatch (`--font-ui` was missing at runtime, producing
  Times New Roman). Original Schibsted Grotesk / Big Shoulders verified in browser;
  `verify-fonts.py` now checks actual served HTML classes against CSS declarations.
- API: `api/dist-debordement-read-retry`. One retry after1second for temporary
  Sheets transport failures (including actual wrapped Gaxios timeouts),408/429/5xx.
  Each attempt retains25secondHTTP/30secondouterdeadline, max2attempts. Known
  access failures fail immediately with sanitized specific messages. Parser,
  import transaction and prior-data preservation are unchanged.
- Backup: `/var/backups/point-prod/20261105T121344Z/debordement-read-retry/api-service.conf`.
  Prior compiled outputs remain intact. No migration/manualimport/publication/test
  email during this fix. Live read-only source check:282rows, latest day2026-11-04.
- User confirmed Grafana needs VPN and requested deferral; local manual robot
  run46 completed PARTIAL with60leadrows, other extraction timeouts. Do not report
  Grafana/QoS extraction as successfully activated on that machine.

## Current production release — 6 November 2026, Energy and activity separation

Both PointProd services now use `/var/www/point-prod-releases/20261106T142101Z`:
API working directory `api`, output `api/dist/main.js`; web working directory `web`.
Their loopback ports remain 4610 and 3610. The API retains its existing `.env`,
configuration directory and backend Google credentials through symlinks. Other applications,
Apache configuration and database connection settings were not changed.

This release adds the Energy calculation, focused activity navigation, extraction filters and
per-activity notification preferences. Only migration
`20261106120000_recipient_activity_scope` was applied; it adds nullable JSON
`NotificationRecipient.activitySlugs`. Existing recipients retain their addresses, event
switches and all-activity delivery until an admin selects their preferred scope. Registration
added only `conquest-energy` with the `energy` definition: **zero teams, agents, runs or sales**.
No initial user seed, manual ingestion, publication or test email was run.

The private backup and verification results are in
`/var/backups/point-prod/20261106T142101Z`. `activation/before-energy.sql` is the consistent
database dump taken while the API was stopped, before migration. All 15 existing business
tables matched their original-column hashes and row counts after activation, excluding the
intentional new Energy activity row. Telco's authenticated point-prod response also matched
its pre-deployment hash exactly. Both Teams endpoints returned arrays (Telco 2, Energy 0),
activity-specific history and notification endpoints returned 200, and Energy returned only
its six requested columns and two Grafana KPIs. API verification: 112 passed, 0 failed,
1 optional database test skipped; API build, web typecheck and production web build passed.
Served HTML font variables and all five original production font files were verified.

An initial service-switch check expected 200 from the protected dashboard root; the correct
signed-out response is a redirect to login. The guard restored the previous code, archived
the new empty Energy activity and kept the additive schema. The corrected check uses
`/login` for readiness; the subsequent activation passed and re-enabled Energy.

For code rollback, run the guarded `rollback.sh` in that backup directory as root. It restores
the two prior service overrides and archives the newly registered Energy activity so the old
API, which has no Energy calculation, continues serving Telco. Energy data is retained.
Do not drop the notification column or restore the database as part of a code rollback.

The Windows robot runs on a different host and was **not** updated or scheduled by this
server deployment. Keep Telco explicitly scoped to `--job telco`. Energy remains empty until
its real ingestion team is configured and the Windows Energy task is separately enabled;
the prepared job currently expects team slug `ncc-energy-conquest`. See
[windows/README.md](windows/README.md) for installation and Task Scheduler settings.

### Telco default dashboard follow-up — 6 November 2026

The web service now uses `web-telco-default-20261106T143231Z` under the same release.
Opening `/` or clicking **Tableau de bord** starts on Telco when that activity is accessible,
even after browsing Energy. Explicit Energy URLs and the activity switcher still select Energy;
users without Telco access fall back to an accessible activity. Activity-specific screens retain
their context. Only `activity-context.tsx` and `Shell.tsx` changed.

Web typecheck and production build passed. Browser checks confirmed Energy selection and return
to Telco through the dashboard link. Staged and served web checks passed, including unchanged
font bytes. Only the web service restarted; the API PID/start timestamp stayed identical, and
no database commands were run. The previous web override and verification records are retained
under the backup's `telco-default` directory. `rollback-web.sh` there restores the preceding
frontend only; the main release rollback also accepts this frontend directory.

### Energy test-mode notice — 6 November 2026

The web service now uses `web-energy-test-20261106T144809Z` in the same release.
Energy entry points and its public page show a dismissible modal titled
“Conquest Energy est en mode test”, with the exact message
“Les données ne sont pas fiables, car cette activité est en mode test.”
The notice appears once per visit to Energy, remains dismissed while navigating within that
activity, and returns after leaving and re-entering or reloading. **J’ai compris** and Escape
dismiss it. The native modal keeps keyboard focus inside and restores focus on close.
Telco and generic administration screens do not show it; Telco remains the default dashboard.

Web typecheck/build and local browser checks passed, including the public Energy page,
dismissal and activity switching. Staged and active HTTP checks verified the exact revised
message, modal CSS, unchanged production font bytes and absence of the notice on public Telco.
Only the web service restarted; the API PID/start timestamp remained identical. No database,
robot, publication or notification changes were made. The preceding frontend override and
`rollback-web.sh` are retained under the backup's `energy-test-mode` directory; the main
release rollback also accepts this latest frontend directory.

### First manual Energy robot run — 6 November 2026

After explicit user approval, one Energy ingestion team was created: `Conquest Energy`, slug
`ncc-energy-conquest`. All four sources were extracted afresh from this development workspace,
initially into a local test receiver, then imported with the normal Energy-only robot push.
Production run **#61** completed **SUCCESS**: Salesforce 53 records (51 ventes, 2 CC),
Diabolocom 40 source rows, Grafana TR 8.17%, QoS 100%. The API automatically created 27 Energy
agents. Its authenticated live board returned 458 leads, 45 clients and Client/Lead TR 9.83%,
with the six Energy columns and both Grafana KPIs. Telco agent hashes and its team, sales,
lead-stat and run counts matched the saved pre-import baseline. Verification is retained in
`energy-test-mode/first-energy-run-verification.json` under the private release backup.

No day was published and no Windows task was changed. The Energy test-mode notice remains
active. The production ingestion team is now ready for subsequent Energy runs from an updated
Windows robot, using the existing `--job conquest-energy` configuration.

### Energy percentage thresholds — 6 November 2026

The API service now uses `api-energy-thresholds-20261106T153243Z` under the same release.
Energy TR and TR_GRAFANA are red below 10%, orange from 10% to below 15%, and green from 15%.
Energy QoS is red at or below 85%, orange strictly above 85% and below 90%, and green from 90%.
Comparisons use exact stored ratios before display rounding; Telco keeps its existing rules.
Only the Energy definition, KPI comparison helper and Energy regression tests changed.

The API build and suite passed (113 passed, 0 failed, 1 optional database test skipped).
Live verification confirmed the new TR levels and exact threshold boundaries, unchanged Energy
values, and an identical Telco response hash. All 15 business tables retained their row counts
and original-column hashes. Only the API restarted; the frontend PID/start timestamp stayed
identical. No migration, ingestion, publication or test email was performed.

Before/after checks, the previous API override and `rollback-api.sh` are retained under the
backup's `energy-thresholds` directory. The main release rollback also accepts this API directory.

## Not yet deployed — 7 November 2026, restructuring (git tag `v1-baseline` = the version running in production)

The repository is now a git repository; `v1-baseline` is the exact state of the 6 November release.
This version is **not deployed**: releasing it needs explicit approval and these steps on top of the usual ones.

- Migration `20261107100000_activity_test_mode` (adds `Activity.testMode`, sets it on `conquest-energy`). Additive; a code rollback can leave the column in place.
- The API reads `api/config/activities.json` for the seed and `npm --prefix api run activity:register -- <slug>`; `activity:energy` no longer exists. Nothing to run on this database.
- Owner capabilities are now the `OWNER` role (publish, sales list, extractions, explicit draft page) instead of one matricule: unchanged for the only existing owner.
- Web: new dependency `motion`; `npm ci -w api -w web --include-workspace-root` installs it. Same ports, same env, same fonts.
- Windows robot: the extractor folders moved to `extractors/<name>` and `bridge` to `tools/bridge`; move each `.env` and `.browser-profile` once (see [windows/README.md](windows/README.md)). The robot refuses to start if a `workspace` folder of `robot.json` is missing, so a wrong move is caught before any browser opens. Launchers accept any job: `run-activity.cmd <job>`.
- rsync excludes: `--exclude tools` replaces `--exclude bridge`; `tmp/` and `docs/` can be excluded too.

## Web update — 10 December 2026, CSV export

The web service now runs from `/var/www/point-prod-releases/20261210T103830Z-web-csv` (copy of `20261206T164115Z-web`;
API unchanged, still `20261206T164115Z-api`). Signed-in point prod pages (dashboard, Brouillon, Publié) get an
**Exporter CSV** button. The file is built in the browser from the data the API already returned to that user
(their role and teams decide it; the selected team filter applies), so there is no new endpoint. Not on `/p/<slug>`.
Format: `;`, decimal commas, UTF-8 BOM, percents in points, formula-like text neutralised.
Only `lib/csv.ts` (new) and `components/ActivityPointProd.tsx` changed. Typecheck and build passed, font files identical.
Only point-prod-web restarted; API PID unchanged; no database operation. Rollback, as root:
`/var/backups/point-prod/20261210T103830Z-web-csv/rollback.sh`.
