@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   GooseOps 2.0 美加双站运营工作台 启动器
echo ============================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 20+: https://nodejs.org/
  pause
  exit /b 1
)

if not exist ".env" (
  echo [提示] 首次启动未找到 .env 文件，已为你从模板复制。
  copy ".env.example" ".env" >nul
  echo 请在记事本中填入你的 LINGXING_MCP_KEY 并保存，关闭记事本后将自动启动...
  notepad ".env"
)

echo.
echo 正在启动本地服务 (http://localhost:3456) ...
echo 启动完成后会自动打开浏览器，请勿关闭此黑色窗口！
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3456"
node server/index.mjs
pause
