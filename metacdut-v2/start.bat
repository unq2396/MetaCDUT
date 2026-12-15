@echo off
cd /d "%~dp0"
set "CDUT_ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if exist "%CDUT_ADB%" "%CDUT_ADB%" reverse tcp:8765 tcp:8765
echo MetaCDUT 2.0   http://127.0.0.1:8765/
python -c "import socket,sys;sys.exit(socket.socket().connect_ex(('127.0.0.1',8765)))"
if not errorlevel 1 goto running
echo Keep this window open while using the map.
python server.py
goto end
:running
echo Port 8765 already in use. If MetaCDUT is open, use the URL above.
:end
pause
