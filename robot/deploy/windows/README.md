# deploy/windows

Launchers for the Windows Task Scheduler on the robot machine (the robot is installed in `C:\Robots`; adjust the paths if it lives elsewhere).

| File | What it does |
| --- | --- |
| `run-telco.cmd`, `run-energy.cmd`, `run-inbound-energy.cmd`, `run-b2b.cmd` | **One activity each, the targets of the scheduled tasks**: `run-activity.cmd <job>` with `telco`, `conquest-energy`, `inbound-energy`, `b2b`. |
| `run-activity.cmd <job>` | One activity of `robot\config\robot.json`, through `run-activity.ps1 -Job <job>`: the robot's output in the window and appended to `robot\logs\<job>.log`. |
| `run-robot.cmd` | Every activity in **one pass** (optional alternative to the per-activity tasks), through `run-activity.ps1` without `-Job`; log `robot\logs\robot.log`. |
| `run-activity.ps1` | What the launchers call: finds Node (`PATH`, then `NODE_EXE`, then `C:\Program Files\nodejs\node.exe`), runs `node --env-file=.env src/index.js [--job <job>]` from `robot\`, logs every line, exits with the robot's code. |
| `Point Prod - Robot.xml` | A single hourly task (09:00–20:00) for `run-robot.cmd`: only if one task is preferred to the per-activity ones. |

## One install, the activities' own tasks

Each activity keeps its own scheduled task, with its own times. What changes with this version is the install behind the tasks:

- **One install for the four activities** (the B2B robot is no longer a separate install): one `robot\.env`, one Chrome profile per site (`extractors\<site>\.browser-profile\`) shared by the activities.
- **Sessions kept between runs**: the robot saves each site's session cookies when its browser closes and restores them at the next run (`.browser-profile\session-cookies.json`). Salesforce then signs in about once a day, when it has ended the previous session; Diabolocom signs in at each run (its session dies within minutes, the robot sees it and signs in); Grafana keeps its session.
- **A lock**: when two tasks overlap (inbound at :35 still running when B2B starts at :40, say), the second robot waits for the first to finish, up to an hour, instead of opening a second browser on the same profiles. Two Salesforce sign-ins can therefore never ask login-tools for the same verification code, which is what used to block the account.

### Steps

1. Update the code in `C:\Robots`: `git pull` (or copy the folder), then `npm ci` from `C:\Robots` (one command installs every workspace). Node.js 26. **Keep the server's `extractors\salesforce\config\reports\*.json`** when their filters were edited on the machine: on 15 December the server had telco and energy on the team `Conquest` alone and inbound on `IVR1, Supervision_France`, while the repository's copies say otherwise; copy the server's files back after the update, or set the values wanted. Keep `robot\.env` as it is: `ROBOT_API_URL`, `ROBOT_API_KEY`, `SF_USERNAME`, `SF_PASSWORD`, `LOGIN_TOOLS_EMAIL`, `LOGIN_TOOLS_PASSWORD`, `DIABOLOCOM_USERNAME`, `DIABOLOCOM_PASSWORD`, `GRAFANA_USERNAME`, `GRAFANA_PASSWORD`, `CHROME_PATH`, `CHROME_HEADLESS` (the same keys as before; `CHROME_HEADLESS=true` for unattended runs).
2. The tasks `Point Prod - Telco`, `Point Prod - Energy` and `Point Prod - Inbound Energy` keep calling `run-telco.cmd`, `run-energy.cmd`, `run-inbound-energy.cmd` in `C:\Robots\deploy\windows`: nothing to change.
3. B2B: point the task `Point Prod - B2B` at `C:\Robots\deploy\windows\run-b2b.cmd` (start in `C:\Robots\deploy\windows`, *Do not start a new instance*), and make sure the former B2B install runs no more (disable its task, then remove or rename its folder): nothing else may open a Chrome on Salesforce.
4. Optional: copy the former installs' `extractors\<site>\.browser-profile\` folders into `C:\Robots\extractors\<site>\` to keep their saved sessions. If `C:\Robots\extractors\salesforce\.signin-blocked` exists, check the account, then `npm run salesforce:unblock` from `C:\Robots`.
5. First run by hand, from `C:\Robots\deploy\windows`: `run-b2b.cmd`. The window (and `robot\logs\b2b.log`) should show `salesforce: signing in`, `verification code requested`, `signed in`, then `report "ncc-tunis-b2b-daily-sales": fv1 set to all 40 values the report offers`, `N rows`, `diabolocom: signing in` … `signed in`, and `job b2b: run #… SUCCESS` (PARTIAL with `appels-b2b` in the message while the B2B calls sheet lacks its column « numéro 1 avec 0033xx »). Then `run-inbound-energy.cmd`: expect `browser: 17 session cookies restored from the previous run` and `salesforce: existing session reused`, no code.
6. Schedule: as today (Telco :00, Inbound :05 and :35, Energy :10, B2B :40). Note that the B2B task runs every two hours around the clock and that its night runs always fail (no sale at night: `Aucune ligne reçue`); limiting it to the working hours avoids those failures.

A failed Salesforce sign-in leaves `extractors\salesforce\.signin-blocked` and a screenshot `signin-failed.png` next to it, and blocks the next sign-ins until `npm run salesforce:unblock`; a failed report leaves `extractors\salesforce\output\<report>\<stamp>-failed.png`.

## Running by hand

`run-activity.cmd <job>` for one activity (or `npm run robot -- --job <job>` from `C:\Robots`); `run-robot.cmd` for every activity in one pass (or `npm run robot`). While a task's robot runs, a second one waits for the lock.

## One task instead (optional)

Import `Point Prod - Robot.xml` (Task Scheduler → *Import Task…*, same account, *Run only when user is logged on* unless `CHROME_HEADLESS=true`) to run every activity hourly in one pass, and disable the per-activity tasks. The two setups must not run together.
