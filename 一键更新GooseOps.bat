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

node server/updater.mjs
if %errorlevel% neq 0 (
  echo.
  echo Update failed. Please check network connection and try again.
  pause
  exit /b 1
)

echo.
echo Update complete! Please close any old black GooseOps window, then press any key to launch the new version...
pause
call "/¨GooseOps.bat"
