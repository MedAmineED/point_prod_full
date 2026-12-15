# Point Prod robot

Extracts each activity's data of the day and sends it to the Point Prod API (`POST /api/ingest`, `x-robot-key` header).
This repository is the robot part of the Point Prod project; the API and dashboard live in the main repository.

```
robot ── one pass ──> activity telco ─────────┐  sources read from shared sessions, one per site:
                      activity conquest-energy ├──> extractors/salesforce   (sales)        Salesforce session
                      activity inbound-energy  │    extractors/diabolocom   (leads, calls)  Diabolocom session
                      activity b2b ────────────┘    extractors/grafana      (KPIs)          Grafana session
      ── sends ──> https://point-prod.nrjcallcenter.com/api   (each activity sent before the next one starts)
```

| Folder | What it does |
| --- | --- |
| `robot/` | Runs the pass over the jobs of `robot/config/robot.json` (one per activity), maps the extractors' output and sends it; see `robot/README.md` |
| `extractors/salesforce` | Puppeteer Salesforce extractor (2FA code read from login-tools): `src/session.js` is the session the robot uses, `src/index.js` its command line |
| `extractors/diabolocom` | Puppeteer Diabolocom extractor (agent productivity, calls per queue), same layout |
| `extractors/grafana` | Puppeteer Grafana extractor (panel query or displayed percent), same layout |
| `shared/` | Browser, config loading, CLI, logging and output helpers |
| `deploy/windows/` | Task Scheduler launchers: `run-<activity>.cmd` (one activity each, the tasks' targets), `run-activity.cmd <job>`, `run-robot.cmd` (every activity in one pass) and the optional single task `Point Prod - Robot.xml` |

## One session per site

A pass opens each site once (Salesforce with its login-tools code, Diabolocom, Grafana), at the first source that needs it, and every activity extracts from those sessions; the sessions are closed when the pass ends. Salesforce therefore sees one sign-in per pass, which is what stops the verification-code collisions of separate per-activity robots (two sign-ins in the same thirty seconds use the same code; the second is refused, and repeated attempts get the account blocked). `npm run robot -- --job b2b` runs the same pass for one activity.

## Updating a machine from the previous layout

The extractors moved: `sf_extraction` → `extractors/salesforce`, `diabolocom_extraction` → `extractors/diabolocom`,
`grafana_extraction` → `extractors/grafana`. After `git pull`, move each old folder's `.env` and `.browser-profile/`
into the matching `extractors/<name>/` (the saved sessions keep working, no new sign-in), delete the old folders,
then run `npm ci`. The robot refuses to start if a `workspace` folder of `robot.json` is missing.

A machine that ran the activities as separate installs (the B2B robot apart from the others) must keep **one** install: the activities' tasks share its sessions and take turns through its lock; see `deploy/windows/README.md`.

## Setup

Requires Node.js 22+ and Google Chrome. The machine must use an IP allowed on the Point Prod server.

```bash
npm ci
cp robot/.env.example robot/.env    # fill in the API key and the accounts
```

## Run

```bash
npm run robot                      # the pass: every activity, one session per site, each activity sent before the next
npm run robot -- --job b2b         # one activity, same pass
npm run robot:push                 # resend the latest files without opening any session
npm test
```

On Windows, each activity has its own scheduled task calling `deploy/windows/run-<activity>.cmd`, on one install whose sessions are shared and kept between runs (a second robot waits for the lock while one runs); `run-robot.cmd` runs every activity in one pass instead. See `deploy/windows/README.md`.

Sessions are kept in each extractor's `.browser-profile/` (never committed): Chrome keeps the sites' persistent cookies there, and the robot saves the session cookies that Salesforce, login-tools and Diabolocom use (which Chrome drops when it exits) in `.browser-profile/session-cookies.json` when the browser closes and sets them again at the next launch, so the first pass of the day signs in and the following passes log `existing session reused`. The robot never waits for a person: a sign-in that fails makes every source of that site fail for the pass and is reported in the runs' emails. A refused Salesforce verification code is tried once more after ten seconds (two attempts in all); after a failed Salesforce sign-in, no new attempt is made until `npm run salesforce:unblock` (see `extractors/salesforce/README.md`). If a site asks for a reCAPTCHA, run its extractor by hand (for example `npm run extract:diabolocom`) and finish in the window: the session is saved for the next passes.

## Configuration (no secrets)

- `robot/config/robot.json`: schedule, jobs (one per activity), sources and field mapping, validated at start-up
- `extractors/*/config/reports/*.json`: one file per report (Salesforce report and filters, Diabolocom groups, Grafana panel)
- `extractors/*/config/config.json`: `"headless": true` to run without a visible window

Secrets only go in `.env` files, which git ignores.
