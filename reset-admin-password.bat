@echo off
setlocal
title Reset admin password
cd /d "%~dp0"
echo Sets a new password for an admin login (creates the admin if it does not exist).
set /p "ADMIN_MAIL=Admin email: "
if "%ADMIN_MAIL%"=="" (
  echo No email entered.
  pause
  exit /b 1
)
call npm run admin:create -- --email "%ADMIN_MAIL%" --name "Site Owner" --role OWNER
pause
