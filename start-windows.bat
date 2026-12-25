@echo off
rem Double-click to start Couch Remote on Windows.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules call npm install
if not exist .next\BUILD_ID call npx next build
node server.mjs
pause
