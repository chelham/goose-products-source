@echo off
cd /d "%~dp0"
start "" wscript.exe //nologo "scripts\start-mobile.vbs"
exit /b 0
