# extractors/salesforce

Extracts Salesforce (papernest) report data with Puppeteer. Everything that can change lives in `config/`, not in code. Package `@sales-automation/extractor-salesforce`; the robot uses it as the `sales` source through `src/session.js` (one session for every activity of a pass, see `robot/README.md`); `src/index.js` is the command line on top of it.

## How it works

1. Opens **login-tools** first and signs in, so a verification code is ready.
2. Opens **Salesforce**. It reuses the saved session in `.browser-profile/` when possible; otherwise it signs in and, if asked, reads the code from login-tools. After the password it watches the page until it shows the app, the verification page or the login form again (each comes after a navigation of its own, so a single look could miss the verification page).
3. For each report in `config/reports/`, it opens the report with its filters in the URL (`fv0`, `fv1`, …). This overrides the filter values for this view only; the saved report is not changed.
4. It reads the report data from Salesforce's own JSON response (`ReportPage.runReport`), not from the on-screen grid, so there's no scrolling and no fragile selectors.
5. It writes `output/<report>/<timestamp>.json` and `.csv`.

## Setup

```bash
npm install            # from the project root (npm workspaces)
cp .env.example .env   # then fill in the four credentials (optional under the robot: robot/.env is passed through)
```

## Run

```bash
npm start                                   # all reports (from the root: npm run extract:salesforce)
npm start -- --report ncc-tunis-daily-sales # one report
npm run columns                             # list each report's columns (to fill "columns")
npm test
```

## Configuration

| File | What it holds |
| --- | --- |
| `config/config.json` | Browser options, URLs, login selectors, how to find the code on login-tools |
| `config/reports/*.json` | One file per extraction: report id, filters, columns (validated by `src/config.js`) |
| `.env` | Credentials only |
| `.browser-profile/` | Saved Chrome session (created on the first run; keep it when moving the folder). Salesforce's and login-tools' session cookies are saved in `session-cookies.json` there when the browser closes and restored at the next launch, since Chrome drops them at exit; delete that file to force a fresh sign-in |

### Adding a report

Create `config/reports/<name>.json`:

```json
{
  "name": "my-report",
  "reportId": "00O...",
  "filters": [{ "index": 0, "label": "Equipe", "values": ["Conquest"] }],
  "columns": [{ "column": "FULL_NAME", "header": "Agent" }]
}
```

- `filters[].index` is the position of the filter in the report's filter list, counting only the report's own filters (the first one is `0`). "Me montrer" and the date filter don't count. The run fails if Salesforce didn't apply a configured filter. A report page that has delivered no data within `browser.timeoutMs` is opened once more before the report fails (Lightning sometimes leaves a report loading for good); a failed report leaves a screenshot of its page in `output/<report>/<stamp>-failed.png`, and the error says what the run-report action answered, if anything. A filter of the report that is not listed here keeps the value saved in the report. `"values": "all"` sets every value the report offers for that filter, read from the report's description at each run: the B2B report uses it for « Type d'enregistrement de l'opportunité » (index 1), so a new record type is taken automatically and nothing is enumerated. (The « Toutes » choice saved in the report is not usable: Salesforce stores it with an empty value, and the Lightning page never finishes running the report with it.) Each run logs `filters applied: 0: … | 1: … | 2: …`, the filters Salesforce used, saved and overridden alike.
- `columns` empty means every column, with Salesforce's labels as headers. Use `npm run columns` to see the column API names. Add `"use": "value"` to get the raw value instead of the label (for example `2026-10-29` instead of `29/10/2026`).

### Verification code

login-tools serves its 2FA codes as JSON at `/api/2fas/`. `loginTools.code.tokenName` picks which code to use, matching the name shown on the "2FA Codes" page. If the code has less than `minSecondsRemaining` seconds left, the script waits for the next one, so it never types a code that's about to expire.

If Salesforce refuses the code (expired, already used), the script waits 10 seconds, reads a code different from the refused one and tries once more: **two attempts in all, ten seconds apart** (`salesforce.verificationRetry` in `config/config.json`: `times` = 1 more attempt, `delayMs` = 10000). After that it gives up and the failed sign-in blocks further attempts (see below): two spaced attempts are tolerated by Salesforce, a burst of them is not. Under the robot, one pass means one sign-in for every activity, so the code is never asked for twice in the same thirty seconds. After the code is submitted, Salesforce replaces the page several times (contentDoor, the session page, then the app): the sign-in watches the page every half second until it lands in the app, shows the code field again (refused) or the login form (refused), instead of reading it once. A session kept from a previous run is checked the same way, since Lightning bounces it through my.salesforce.com before the app.

### Failed sign-in

A sign-in that fails after the password was sent (wrong password, refused or expired code, a Salesforce check) is not retried. The extractor saves a screenshot in `signin-failed.png`, writes `.signin-blocked` (time, error, page URL) and every later run fails at once with `salesforce: sign-in blocked since …` instead of trying again, so hourly runs cannot lock the account. Once the account, the password or the code is fixed, run `npm run unblock` here (from the root: `npm run salesforce:unblock`) to allow sign-ins again. A saved session that still works is used even while blocked.
