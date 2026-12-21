@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules call npm install --include=dev
if not exist dist call npm run build
start /b cmd /c "timeout /t 2 >nul & start http://localhost:3000"
call npm start
pause
