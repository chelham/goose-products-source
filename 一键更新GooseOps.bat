@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul || (echo Node.js 20+ required & pause & exit /b 1)
(
  node server\updater.mjs
  if errorlevel 1 (
    echo Update failed. See the message above and data\server.log.
    pause
    exit /b 1
  )
  exit /b 0
)
