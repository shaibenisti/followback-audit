@echo off
REM ============================================================
REM  followback-audit - START.BAT
REM  Installs dependencies if needed, then runs the tool.
REM  On success the window closes automatically.
REM  On failure it shows the error and waits for a key press.
REM ============================================================

REM Move to the folder this BAT file lives in.
cd /d "%~dp0"

REM --- Check that Node.js is installed ---
where node >nul 2>nul
if errorlevel 1 (
    echo Node.js was not found on this system.
    echo Please install Node.js from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

REM --- Install npm dependencies if node_modules is missing ---
if not exist "node_modules" (
    echo Installing npm dependencies...
    call npm install
    if errorlevel 1 (
        echo.
        echo Failed to install npm dependencies.
        pause
        exit /b 1
    )
)

REM --- No browser download needed: we use the Microsoft Edge that is
REM     already installed on Windows (driven via Playwright channel msedge). ---

REM --- Run the tool ---
echo Starting followback-audit...
call npm start
if errorlevel 1 (
    echo.
    echo The tool exited with an error.
    pause
    exit /b 1
)

REM Success: close the terminal automatically.
exit /b 0
