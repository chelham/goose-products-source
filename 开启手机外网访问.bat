@echo off
chcp 65001 >nul
cd /d "%~dp0"
title GooseOps 5.9 - Mobile Remote Access (HTTPS Tunnel)
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js not found. Please install from https://nodejs.org/
  pause
  exit /b 1
)
node scripts/start-mobile-tunnel.mjs
pause
