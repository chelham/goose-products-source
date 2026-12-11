@echo off
cd /d "%~dp0"
title GooseOps 4.7 Local Server
echo ============================================
echo   GooseOps 4.7 Workbench Local Launcher
echo ============================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js not found. Please install from https://nodejs.org/
  pause
  exit /b 1
)

echo Stopping any old server on port 3456 ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3456 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>nul
timeout /t 1 /nobreak >nul

echo Starting GooseOps 4.7 server on port 3456 ...
echo Browser will open automatically in 3 seconds. Keep this window open!
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3456"
node server/index.mjs
pause
