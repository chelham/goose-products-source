@echo off
cd /d "%~dp0"
title GooseOps 4.2 Local Server
echo ============================================
echo   GooseOps 4.2 Workbench Local Launcher
echo ============================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js not found. Please install from https://nodejs.org/
  pause
  exit /b 1
)

if not exist ".env" (
  echo [INFO] First launch: creating .env from .env.example ...
  copy ".env.example" ".env" >nul
  echo Please paste your LINGXING_MCP_KEY in Notepad, press Ctrl+S to save, then close Notepad.
  notepad ".env"
)

echo.
echo Starting local server on port 3456 ...
echo Browser will open automatically in 3 seconds. Keep this window open while using GooseOps!
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3456"
node server/index.mjs
pause
