@echo off
cd /d "%~dp0"
if not exist "out\main\index.js" (
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
start "" "node_modules\electron\dist\electron.exe" .
