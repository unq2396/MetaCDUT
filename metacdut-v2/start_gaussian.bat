@echo off
cd /d "%~dp0"
set "CDUT_PORT=8766"
if not defined CDUT_PRIVATE for /f "delims=" %%G in ('git rev-parse --path-format=absolute --git-common-dir') do set "CDUT_PRIVATE=%%G\..\metacdut-v2\private"
set "CDUT_WIFI=off"
set "CDUT_ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if exist "%CDUT_ADB%" "%CDUT_ADB%" reverse tcp:8766 tcp:8766
echo http://127.0.0.1:8766/cyber/
python server.py
