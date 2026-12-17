@echo off
cd /d "%~dp0"
title GooseOps Silent Auto-Start Setup

set "BASEDIR=%~dp0"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\GooseOps_Silent.lnk"
set "VBS=%~dp0scripts\start-silent.vbs"

if exist "%LNK%" (
  echo ============================================================
  echo   GooseOps Silent Auto-Start is ALREADY ENABLED!
  echo   Shortcut: %LNK%
  echo ============================================================
  echo.
  set /p "ans=Enter Y to DISABLE auto-start, or press Enter to keep it: "
  if /i "%ans%"=="Y" (
    del /f /q "%LNK%" >nul 2>nul
    echo [OK] Auto-start disabled.
  ) else (
    echo [OK] Kept auto-start enabled.
  )
  pause
  exit /b 0
)

powershell -NoProfile -Command "$q=[char]34; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='wscript.exe'; $s.Arguments='//nologo ' + $q + $env:VBS + $q + ' --silent'; $s.WorkingDirectory=$env:BASEDIR; $s.WindowStyle=7; $s.Save()"
if %errorlevel% neq 0 (
  echo [ERROR] Failed to create startup shortcut.
  pause
  exit /b 1
)

echo ============================================================
echo   [OK] GooseOps Silent Auto-Start ENABLED!
echo   Next time Windows starts, GooseOps will run silently in
echo   the background (port 3456) with ZERO black CMD window.
echo   Log file: data\server.log
echo ============================================================
echo.
echo Starting GooseOps silently now...
start "" wscript.exe //nologo "%VBS%"
timeout /t 2 /nobreak >nul
