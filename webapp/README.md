# Point Prod

Daily production per agent ("point prod"), extracted by a robot and reviewed in a dashboard.

```
robot ──runs──> extractors/* (Salesforce sales, Diabolocom leads, Grafana KPIs)
  │
  └──POST /api/ingest (x-robot-key)──> api (NestJS + Prisma + MySQL) <──/api── web (Next.js dashboard)
                                          ├── extra sources read by the API itself (Débordement sheet)
                                          └── emails (SMTP)
```

## Layout

| Folder | What it does |
| --- | --- |
| `extractors/salesforce`, `extractors/diabolocom`, `extractors/grafana` | Puppeteer extractors, one per outside system, configured in their `config/` folders; each writes `output/<report>/<timestamp>.json` |
| `shared/` | What the extractors and the robot share: browser, config loading, CLI, logging, output |
| `robot/` | Runs the extractors per activity ("jobs"), maps their output and sends it to the API; see `robot/README.md` |
| `api/` | Stores sales, leads and KPIs, matches agents, computes the point prod, publishes, manages users and emails |
| `web/` | Dashboard: sign-in, point prod per activity, agents, extractions, administration, public page |
| `deploy/` | Apache, systemd and Windows Task Scheduler files, plus the release notes |
| `tools/` | Developer tools: SSH bridge to the server, prod → local database copy |
| `docs/` | Design specs, plans, brand assets, deliverables |

## Run it locally

```bash
npm install                 # once, from this folder (all workspaces)
npm run api:migrate         # create / update the MySQL tables (api/.env DATABASE_URL)
npm run api:seed            # activities of api/config/activities.json + first accounts; prints their passwords once
npm run api                 # API on http://localhost:4100/api        (npm run api:dev to rebuild on change)
npm run web                 # dashboard on http://localhost:3000
npm run robot               # every job: extract now and send to the API
npm run robot -- --job telco  # one job (any activity slug of robot/config/robot.json)
npm run robot:push          # resend the latest extraction files without extracting
npm run robot:schedule      # keep running: every 2 h from 10:00 to 20:00 (robot/config/robot.json)
npm run db:pull             # copy the production database into the local one (tools/db/pull-prod.sh)
npm test                    # every workspace
npm run typecheck           # dashboard types
```

`npm --prefix api run user:password -- EMP-10016` gives an account a new temporary password (useful after `db:pull`).

## Roles

| Role | Sees | Can |
| --- | --- | --- |
| Admin | Live data, every activity | Publish a day, correct figures, manage agents, teams, activities and notifications |
| Superadmin | Published days, every activity | Manage users, teams and the Eloquant identifiers |
| Owner | Published days, every activity; draft, sales list and extractions on explicit pages | Publish |
| Responsable | Published days, only their activities / teams | What an admin granted them on the Access page |

## How an activity is defined

Everything activity-specific lives in configuration and in one definition file; services never name an activity.

- **Calculation** (`api/src/activities/definitions/<name>.ts`, registered in `registry.ts`): columns, thresholds, how a sale is classified and described, how rows and totals are computed. Shared pieces (Lead / Vente / Client / TR columns, phone-based client deduplication, Grafana KPIs, threshold helpers) are in `helpers.ts`, so a definition states only what differs. Admins pick a calculation when they create an activity on the dashboard.
- **Extensions** (`api/src/activities/extensions/`): extra sources the API reads itself, such as Débordement from the Google Sheet. A definition opts in with `extensions: ['debordement']`; the extension brings its columns, its KPI, its row values and what the public page must hide.
- **Activities** (`api/config/activities.json`): the activities created by the seed, or one at a time with `npm --prefix api run activity:register -- <slug>`. Existing activities are never changed by these commands. An activity can be flagged **test mode** on the dashboard (Gestion → Activités): its views then warn that the figures are not reliable.
- **Robot job** (`robot/config/robot.json`): which extractor reports feed the activity and how their columns map to the API payload. See `robot/README.md` to add a source, a kind of source or an activity.
- **Dashboard**: renders whatever columns, KPIs and features the API describes; nothing is per activity there.

Adding an activity is therefore: a definition (or an existing one), an entry in `activities.json` or a creation on the dashboard, a job in `robot.json`, and on the Windows robot a task calling `deploy/windows/run-activity.cmd <job>`.

## Rules that are easy to change

- **Point prod columns and thresholds:** the definition files above. Telco: TR good from 7 %, warn from 5 %; QoS judged on the displayed whole percent. Energy: TR good from 15 %, warn from 10 %; QoS red through 85 %, exact ratios.
- **Public point prod:** `/p/<activity slug>` shows today's published point prod without signing in; the site's IP restriction decides who reaches it. Admins can close it per activity.
- **Who gets which email:** admins choose on the Notifications page which addresses receive the robot status emails and the published point prod, for which activities; nobody receives them by default. SMTP settings go in `api/.env`; check them with `npm --prefix api run mail:test -- you@example.com`. Without `SMTP_HOST`, emails are printed in the API log.
- **Robot incidents:** the API emails when a run dies or when no run starts for 90 minutes between 10:00 and 21:00 (`api/src/config/notifications.ts`).
- **Schedule, sources and field mapping:** `robot/config/robot.json`, validated at start-up.
- **Failed sign-ins:** the robot never waits for a person. A sign-in that fails makes that source fail and is reported in the run's email; an extractor still running after `extractorTimeoutMinutes` is stopped the same way. If a site asks for a reCAPTCHA, run its extractor by hand (for example `npm run extract:diabolocom`) on the robot's machine and finish the sign-in in the window: the session is saved for the next runs.
- **Agent matching** between Salesforce names and Diabolocom emails: `api/src/agents/agent-matcher.ts`. Wrong matches are fixed by editing the agent in the dashboard.

Sales are identified by their Salesforce opportunity id, so sending the same data twice never creates duplicates. Leads are running totals per agent and day: each run replaces the day's value. KPIs are one value per activity, indicator and day.

## Deploying

See `deploy/README.md`. Nothing is deployed by building or testing; migrations and activity registration are run explicitly during a release.
