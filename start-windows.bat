@echo off
rem Double-click to start Couch Remote on Windows.
setlocal
cd /d "%~dp0"
title Couch Remote

where node >nul 2>nul || (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.
  goto :fail
)
for /f %%v in ('node -p "parseInt(process.versions.node)"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 20 (
  echo Couch Remote needs Node.js 20.9 or newer. Get the LTS version from https://nodejs.org
  goto :fail
)

rem Next.js needs its compiler package for this exact system, e.g. @next/swc-win32-x64-msvc.
rem If it is missing, node_modules is incomplete or came from another computer: reinstall cleanly.
for /f %%a in ('node -p "process.arch"') do set NODE_ARCH=%%a
set SWC=node_modules\@next\swc-win32-%NODE_ARCH%-msvc
if not exist "%SWC%\package.json" (
  echo Installing dependencies, this takes a minute...
  call npm ci --include=optional --no-audit --no-fund || goto :fail
)
if not exist "%SWC%\package.json" (
  echo The Next.js compiler for win32-%NODE_ARCH% did not install. Check your internet connection and antivirus, then run this again.
  goto :fail
)

if not exist .next\BUILD_ID (
  echo Building Couch Remote...
  call npx next build || goto :fail
)

node server.mjs
pause
exit /b 0

:fail
echo.
echo Setup failed. See Troubleshooting in README.md, or open an issue on GitHub with the text above.
pause
exit /b 1
