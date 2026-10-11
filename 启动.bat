@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo   ============================================
echo     3D Room Viewer - Local Launcher
echo   ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [ERROR] Node.js not found.
  echo   Please install from: https://nodejs.org
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo   First run: installing dependencies, please wait...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   [ERROR] npm install failed. Check network and retry.
    pause
    exit /b 1
  )
)

set PORT=5390

echo   Starting server on http://127.0.0.1:%PORT%/
echo   Your browser will open automatically in a few seconds.
echo   Close this window to stop the server.
echo.

start "" cmd.exe /c "ping -n 4 127.0.0.1 >nul & start http://127.0.0.1:%PORT%/"

call npm run dev -- --host 127.0.0.1 --port %PORT%

echo.
echo   Server stopped.
pause
