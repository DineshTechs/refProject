@echo off
setlocal
title Affiliate Platform - fast local server
cd /d "%~dp0"
rem Runs the optimised production build. Pages load fast because nothing is compiled
rem on each visit. Code changes need a rebuild. Run setup-and-run.bat once before this.
if not exist ".env" (
  echo Run setup-and-run.bat first.
  pause
  exit /b 1
)
set "REBUILD=y"
if exist ".next\BUILD_ID" set /p "REBUILD=Rebuild first? Needed after code changes or a git pull. (y/N): "
if /i "%REBUILD%"=="y" (
  echo Building, this takes 1-3 minutes...
  call npx next build
  if errorlevel 1 (
    echo Build failed. If the dev server is running, close it and try again.
    pause
    exit /b 1
  )
)
echo.
echo Starting. Admin panel: http://localhost:3000/admin
echo Press Ctrl+C to stop. Close setup-and-run.bat first: both use port 3000.
start "" "http://localhost:3000/admin"
call npm start
