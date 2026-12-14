# deploy/windows

Launchers for the Windows Task Scheduler on the robot machine (the robot is installed in `C:\Robots`; adjust the paths in the task if it lives elsewhere).

| File | What it does |
| --- | --- |
| `run-robot.cmd` | **The pass**: every activity of `robot\config\robot.json`, one session per site shared by the activities, each activity sent before the next. Log: `robot\logs\robot.log`. |
| `run-activity.cmd <job>` | One activity only (`telco`, `conquest-energy`, `inbound-energy`, `b2b`), run the same way. Log: `robot\logs\<job>.log`. For a run by hand or a one-off task. |
| `run-b2b.cmd` | `run-activity.cmd b2b`. |
| `Point Prod - Robot.xml` | The scheduled task: `run-robot.cmd` every hour from 09:00 to 20:00, every day. |

Both launchers expect Node.js at `C:\Program Files\nodejs\node.exe` (edit `NODE_EXE` otherwise) and read `robot\.env`.

## One task, not one per activity

The activities used to run as separate tasks (and the B2B robot as a separate install), each with its own Chrome profile and therefore its own Salesforce sign-in. Two of them signing in within the same thirty seconds asked login-tools for the same verification code: Salesforce refused the second one as already used, that robot tried again, and the account ended up blocked. One task running one pass fixes it: a single Salesforce session (and a single Diabolocom and Grafana session) serves every activity.

So the machine must have **one** robot install and **one** scheduled task:

1. Install or update the robot in `C:\Robots` (`git pull` or copy, then `npm ci`), with `robot\.env` filled.
2. Disable or delete the former tasks: the per-activity ones (Telco, Energy, Inbound) and `Point Prod - B2B`. Remove or rename the former robot install so that nothing else can start a Chrome on Salesforce.
3. Optional: copy the former install's `extractors\<site>\.browser-profile\` folders into `C:\Robots\extractors\<site>\` to keep its saved sessions (no new sign-in on the first pass).
4. If `C:\Robots\extractors\salesforce\.signin-blocked` exists, check the account, then `npm run salesforce:unblock` from `C:\Robots`.
5. Run one pass by hand from `C:\Robots`: `deploy\windows\run-robot.cmd`, then read `robot\logs\robot.log` (one `salesforce: signing in` or `existing session reused` for the whole pass, then one `job <activity>: run #… SUCCESS` per activity). From the second pass on, expect `browser: N session cookies restored from the previous run` and `salesforce: existing session reused` (also for Diabolocom): the sign-in happens once a day, when Salesforce has ended the previous session.
6. Import the task: Task Scheduler → *Import Task…* → `Point Prod - Robot.xml`, same account as before, *Run only when user is logged on* (the Chrome window needs a desktop session unless `CHROME_HEADLESS=true` is set in `robot\.env`).

The task's triggers are one per hour from 09:00 to 20:00; to run every 30 minutes as well, add the same triggers at :30 (or set a repetition on a single trigger). The pass takes a few minutes; `MultipleInstancesPolicy` is *IgnoreNew* and the robot's own lock makes a second robot wait anyway.

## Running one activity

`run-activity.cmd b2b` (or `npm run robot -- --job b2b` from `C:\Robots`) runs the same pass for that activity only. If the hourly task is running at that moment, the second robot waits for the lock (up to an hour) instead of opening the same browser profiles.
