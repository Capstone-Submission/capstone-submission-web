@echo off
setlocal EnableExtensions
REM Stops everything started by deploy.bat and deploy-dev.bat. Data is never deleted.
REM Usage:  winstop.bat [db]
REM   db   also stop the dev database container (port 5433)

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "STOP_DB=0"
for %%A in (%*) do if /I "%%A"=="db" set "STOP_DB=1"
cd /d "%ROOT%"

echo == Stopping dev servers ^(API and frontend windows^)
taskkill /FI "WINDOWTITLE eq Capstone API*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq Capstone Web*" /T /F >nul 2>&1

REM Fallback: anything still listening on the project ports 4000 and 5173.
for %%P in (4000 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
    echo Port %%P still in use by PID %%I, stopping it
    taskkill /PID %%I /T /F >nul 2>&1
  )
)

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker not found, skipping containers.
  goto done
)
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker is not running, skipping containers.
  goto done
)

echo == Stopping Docker stack capstone-dev ^(API, Nginx, cloudflared^)
docker compose -p capstone-dev down

if "%STOP_DB%"=="1" (
  echo == Stopping dev database
  docker compose -f "%ROOT%\docker-compose.yml" stop db
) else (
  echo Dev database left running. Use "winstop.bat db" to stop it too.
)

:done
echo.
echo Stopped.
exit /b 0