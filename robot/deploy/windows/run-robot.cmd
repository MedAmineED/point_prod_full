@echo off
rem Runs one pass of the robot: every activity of robot\config\robot.json, one session per site
rem (Salesforce, Diabolocom, Grafana) shared by the activities, each one sent before the next.
rem The work is done by run-activity.ps1 (no -Job), which shows the output in this window and appends
rem it to robot\logs\robot.log. For one activity, use run-activity.cmd <job> or run-<activity>.cmd.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-activity.ps1"
exit /b %errorlevel%
