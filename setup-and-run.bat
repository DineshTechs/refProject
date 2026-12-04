@echo off
setlocal EnableExtensions
title Affiliate Platform - local server
cd /d "%~dp0"

echo ============================================================
echo   Amazon Affiliate SEO Platform - local setup and run
echo ============================================================
echo.

rem --- 1. Node.js -------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)"
if errorlevel 1 (
  echo Node.js 20.9 or newer is required. You have:
  node -v
  echo Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

rem --- 2. Packages -------------------------------------------------
if not exist "node_modules\" (
  echo Installing packages, this takes a few minutes the first time...
  call npm install
  if errorlevel 1 goto :fail
)

rem --- 3. .env -----------------------------------------------------
set "FIRST_RUN=0"
if not exist ".env" set "FIRST_RUN=1"
node scripts\local-setup.mjs env
if errorlevel 1 goto :fail

rem --- 4. Database -------------------------------------------------
node scripts\local-setup.mjs usesdevdb
if errorlevel 1 (
  echo Using the database in DATABASE_URL from .env.
) else (
  echo Starting the local database in a separate window. Keep that window open.
  start "Affiliate DB - keep open" cmd /k npm run db:start
)
node scripts\local-setup.mjs waitdb
if errorlevel 1 goto :fail

echo Applying database migrations...
call npx prisma migrate deploy
if errorlevel 1 goto :fail
call npx prisma generate >nul
if errorlevel 1 goto :fail

echo Adding default categories, menus and pages (existing data is kept)...
call npm run db:seed
if errorlevel 1 goto :fail

rem --- 5. First admin account (first run only) ----------------------
if "%FIRST_RUN%"=="1" (
  echo.
  echo Create your admin login. The password is typed below and is not saved in any file.
  set /p "ADMIN_MAIL=Admin email: "
  call :createadmin
)

rem --- 6. Run --------------------------------------------------------
echo.
echo Starting the website. Admin panel: http://localhost:3000/admin
echo Press Ctrl+C in this window to stop the website.
echo.
start "" "http://localhost:3000/admin"
call npm run dev
goto :eof

:createadmin
if "%ADMIN_MAIL%"=="" (
  echo No email entered. Create an admin later with:
  echo   npm run admin:create -- --email you@example.com --name "Your Name"
  goto :eof
)
call npm run admin:create -- --email "%ADMIN_MAIL%" --name "Site Owner" --role OWNER
goto :eof

:fail
echo.
echo Setup stopped because of the error above.
pause
exit /b 1
