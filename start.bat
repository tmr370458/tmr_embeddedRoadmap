@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   Embedded Roadmap - Local Preview
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found.
    echo Install Node.js 22+ from https://nodejs.org/
    pause
    exit /b 1
)

set "PNPM=pnpm"
where pnpm >nul 2>nul
if errorlevel 1 (
    echo [INFO] pnpm not found, falling back to npx.
    set "PNPM=npx --yes pnpm@11"
)

if not exist "node_modules" (
    echo [INFO] First run: installing dependencies, please wait...
    call %PNPM% install
    if errorlevel 1 (
        echo [ERROR] Install failed. Check your network.
        pause
        exit /b 1
    )
)

echo.
echo [INFO] Server: http://localhost:5173/
echo [INFO] Browser opens in a few seconds.
echo [INFO] Close this window to stop the server.
echo.

start "" cmd /c "timeout /t 8 >nul & start http://localhost:5173/"
call %PNPM% dev

echo.
echo [INFO] Server stopped.
pause
