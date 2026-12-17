@echo off
cd /d "%~dp0"
title GooseOps One-Click Updater
echo ============================================
echo   GooseOps One-Click Safe Updater
echo   (.env and data/ will NEVER be overwritten)
echo ============================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js not found. Please install from https://nodejs.org/
  pause
  exit /b 1
)

echo Stopping old GooseOps server on port 3456 ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3456 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>nul

node server/updater.mjs
if %errorlevel% neq 0 (
  echo.
  echo Update failed. Please check network connection and try again.
  pause
  exit /b 1
)

echo.
echo Update complete! Starting GooseOps silently in background (no black box)...
start "" wscript.exe //nologo "%~dp0scripts\start-silent.vbs"
timeout /t 2 /nobreak >nul
exit /b 0
