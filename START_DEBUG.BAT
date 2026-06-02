@echo off
REM ============================================================
REM  followback-audit - START_DEBUG.BAT
REM  Same as START.BAT, but ALWAYS pauses at the end so you can
REM  read all the logs and any error messages.
REM ============================================================

REM Move to the folder this BAT file lives in.
cd /d "%~dp0"

REM --- Check that Node.js is installed ---
where node >nul 2>nul
if errorlevel 1 (
    echo Node.js was not found on this system.
    echo Please install Node.js from https://nodejs.org/ and try again.
    goto :end
)

echo Node.js version:
node --version
echo.

REM --- Install npm dependencies if node_modules is missing ---
if not exist "node_modules" (
    echo Installing npm dependencies...
    call npm install
    if errorlevel 1 (
        echo.
        echo Failed to install npm dependencies.
        goto :end
    )
)

REM --- No browser download needed: we use the Microsoft Edge that is
REM     already installed on Windows (driven via Playwright channel msedge). ---

REM --- Run the tool ---
echo Starting followback-audit (debug mode)...
call npm start

echo.
echo ============================================================
echo  Script finished. Review the output above.
echo ============================================================

:end
echo.
pause
