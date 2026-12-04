@echo off
setlocal EnableExtensions
title Push to GitHub
cd /d "%~dp0"

set "REPO_URL=https://github.com/DineshTechs/refProject.git"
set "BRANCH=main"

where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed. Install it from https://git-scm.com and run this file again.
  pause
  exit /b 1
)

if not exist ".git\" (
  git init
  if errorlevel 1 goto :fail
)

rem Never upload secrets: stop if .env would be committed.
if exist ".env" (
  git check-ignore -q .env
  if errorlevel 1 (
    echo .env is not ignored by .gitignore. Stopping so your secrets are not uploaded.
    pause
    exit /b 1
  )
)

rem Use "main" as the branch name (GitHub's default).
for /f "delims=" %%b in ('git branch --show-current') do set "CURRENT=%%b"
if not "%CURRENT%"=="%BRANCH%" (
  git branch -M %BRANCH%
  if errorlevel 1 goto :fail
)

rem Point "origin" at your repository.
git remote get-url origin >nul 2>nul
if errorlevel 1 (
  git remote add origin %REPO_URL%
) else (
  git remote set-url origin %REPO_URL%
)

rem Commit any changes.
git add -A
git diff --cached --quiet
if errorlevel 1 (
  set "MSG="
  set /p "MSG=Commit message (press Enter for 'Update project'): "
  call :commit
  if errorlevel 1 goto :fail
) else (
  echo No new changes to commit.
)

echo Pushing to %REPO_URL% ...
echo A GitHub sign-in window may open the first time.
git push -u origin %BRANCH%
if not errorlevel 1 goto :done

echo.
echo The push was rejected. This usually means the GitHub repository already has
echo commits that are not on this computer (for example a README created on GitHub).
set "ANS="
set /p "ANS=Download those commits, merge them with yours, and push again? (y/n): "
if /i not "%ANS%"=="y" goto :fail
git pull origin %BRANCH% --allow-unrelated-histories --no-edit
if errorlevel 1 (
  echo The merge has conflicts. Fix the files git lists, then run:
  echo   git add -A ^&^& git commit --no-edit
  echo and run this file again.
  goto :fail
)
git push -u origin %BRANCH%
if errorlevel 1 goto :fail

:done
echo.
echo Done: https://github.com/DineshTechs/refProject
pause
exit /b 0

:commit
if "%MSG%"=="" set "MSG=Update project"
git commit -m "%MSG%"
exit /b %errorlevel%

:fail
echo.
echo Stopped because of the error above.
pause
exit /b 1
