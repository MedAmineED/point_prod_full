@echo off
setlocal
rem Runs one pass of the robot: every activity of robot\config\robot.json, one session per site
rem (Salesforce, Diabolocom, Grafana) shared by the activities, each one sent before the next.
rem Appends its output to robot\logs\robot.log. For one activity, use run-activity.cmd <job>.
cd /d "%~dp0..\..\robot"
if errorlevel 1 exit /b 1
if not exist "logs" mkdir "logs"
if not exist "logs" exit /b 1
set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" (
  echo Set NODE_EXE to your installed node.exe in run-robot.cmd.
  exit /b 1
)
echo [%date% %time%] Starting the pass>>"logs\robot.log"
"%NODE_EXE%" --env-file=.env src/index.js >>"logs\robot.log" 2>&1
exit /b %errorlevel%
