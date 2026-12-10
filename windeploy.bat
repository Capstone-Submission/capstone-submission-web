@echo off
setlocal EnableExtensions
REM Windows version of deploy.sh, using a DEV database.
REM Same stack as production (API, Nginx, cloudflared via docker-compose.prod.yml),
REM but DATABASE_URL points to the existing DEV database (docker-compose.yml, host port 5433),
REM so it uses the same data you see locally. The stack's own empty db container still
REM starts (compose requires it) but is not used.
REM The API's /app/uploads is bind-mounted to the .\uploads folder of this project, so
REM the local app and the online stack read and write the same files.
REM
REM Usage:  deploy-dev.bat [pull] [seed] [down]
REM   pull  git pull --ff-only first
REM   seed  load dev accounts and demo data (npm run db:seed, safe to repeat)
REM   down  stop the stack (data is kept) and exit

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "ENVF=%ROOT%\.env.devdeploy"
set "DO_PULL=0"
set "DO_SEED=0"
set "DO_DOWN=0"
for %%A in (%*) do (
  if /I "%%A"=="pull" set "DO_PULL=1"
  if /I "%%A"=="seed" set "DO_SEED=1"
  if /I "%%A"=="down" set "DO_DOWN=1"
)
cd /d "%ROOT%"

where docker >nul 2>&1 || (echo [ERROR] Docker not found. Start Docker Desktop and retry. & exit /b 1)
docker info >nul 2>&1 || (echo [ERROR] Docker is not running. Start Docker Desktop and retry. & exit /b 1)

if not exist "%ENVF%" (
  copy /Y "%ROOT%\production.env.example" "%ENVF%" >nul
  echo Created .env.devdeploy from production.env.example.
  echo [ACTION] Open it and set JWT_ACCESS_SECRET, CORS_ORIGIN and CLOUDFLARE_TUNNEL_TOKEN.
  echo          Database values are ignored, this script uses the dev database settings.
  exit /b 1
)

REM Dev database settings (the POSTGRES_* values only satisfy compose interpolation).
REM Values set here override anything in .env.devdeploy.
set "POSTGRES_DB=capstone"
set "POSTGRES_USER=capstone"
set "POSTGRES_PASSWORD=capstone"
set "DATABASE_URL=postgresql://capstone:capstone@host.docker.internal:5433/capstone"
if not defined DUMMY_PASSWORD set "DUMMY_PASSWORD=CapstoneDemo123!"

set "UPLOADS_WIN=%ROOT%\uploads"
set "UPLOADS_YML=%UPLOADS_WIN:\=/%"
if not exist "%UPLOADS_WIN%" mkdir "%UPLOADS_WIN%"
set "OVR=%TEMP%\capstone-dev-uploads.override.yml"
> "%OVR%" echo services:
>> "%OVR%" echo   api:
>> "%OVR%" echo     volumes:
>> "%OVR%" echo       - type: bind
>> "%OVR%" echo         source: %UPLOADS_YML%
>> "%OVR%" echo         target: /app/uploads

set "COMPOSE=docker compose -p capstone-dev --env-file "%ENVF%" -f "%ROOT%\docker-compose.prod.yml" -f "%OVR%""

if "%DO_DOWN%"=="1" (
  %COMPOSE% down
  exit /b %errorlevel%
)

findstr /R /C:"^JWT_ACCESS_SECRET=.*REPLACE_WITH" /C:"^CORS_ORIGIN=.*REPLACE_WITH" /C:"^CLOUDFLARE_TUNNEL_TOKEN=.*REPLACE_WITH" "%ENVF%" >nul
if not errorlevel 1 (
  echo [ERROR] Set JWT_ACCESS_SECRET, CORS_ORIGIN and CLOUDFLARE_TUNNEL_TOKEN in .env.devdeploy; placeholders cannot be deployed.
  exit /b 1
)

if "%DO_PULL%"=="1" (
  echo == git pull
  git pull --ff-only || (echo [ERROR] git pull failed. & exit /b 1)
)

echo == Validating compose file
%COMPOSE% config --quiet || (echo [ERROR] Compose validation failed. & exit /b 1)

echo == Building api and nginx
%COMPOSE% build api nginx || (echo [ERROR] Build failed. & exit /b 1)

echo == Making sure the dev database is running on port 5433
netstat -ano | findstr /R /C:":5433 .*LISTENING" >nul
if errorlevel 1 (
  docker compose -f "%ROOT%\docker-compose.yml" up -d db || (echo [ERROR] Could not start the dev database. & exit /b 1)
  timeout /t 8 /nobreak >nul
) else (
  echo Dev database already listening on 5433
)

echo == Running migrations
%COMPOSE% run --rm api npm run db:migrate || (echo [ERROR] Migration failed. & exit /b 1)

if "%DO_SEED%"=="1" (
  echo == Seeding dev data
  %COMPOSE% run --rm -e NODE_ENV=development -e DUMMY_PASSWORD api npm run db:seed || (echo [ERROR] Seed failed. & exit /b 1)
)

echo == Starting stack
%COMPOSE% up -d --remove-orphans || (echo [ERROR] Could not start the stack. & exit /b 1)
%COMPOSE% ps

echo.
echo Done. The site uses the dev database and is served through the Cloudflare Tunnel hostname you configured.
echo Stop it later with: deploy-dev.bat down
exit /b 0