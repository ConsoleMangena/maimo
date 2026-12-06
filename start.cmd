@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Hallucination Hunt - Claim Checker
set "PORT=8787"
if /i "%~1"=="--no-browser" set "NOBROWSER=1"

echo.
echo  ==========================================================
echo    HALLUCINATION HUNT  -  university policy claim checker
echo  ==========================================================
echo.

rem ---------- 1. Node.js --------------------------------------
where node >nul 2>nul
if errorlevel 1 goto :need_node
where npm >nul 2>nul
if errorlevel 1 goto :need_node

for /f "tokens=1,2 delims=." %%a in ('node -p "process.versions.node"') do (
  set "NODE_MAJOR=%%a"
  set "NODE_MINOR=%%b"
)
if not defined NODE_MAJOR goto :need_node
if %NODE_MAJOR% LSS 20 goto :old_node
if %NODE_MAJOR% EQU 20 if %NODE_MINOR% LSS 6 goto :old_node
echo  [1/4] Node.js %NODE_MAJOR%.%NODE_MINOR% found.

rem ---------- 2. Packages -------------------------------------
if exist "node_modules\vite\package.json" if exist "node_modules\react\package.json" goto :deps_ready
echo  [2/4] Installing packages - needs internet, first run only...
call npm install --no-fund --no-audit
if errorlevel 1 goto :npm_failed
echo  [2/4] Packages installed.
goto :env_check

:deps_ready
echo  [2/4] Packages already installed.

rem ---------- 3. API key --------------------------------------
:env_check
if not exist ".env" goto :env_new
findstr /b /r /c:"CAIMEX_API_KEY=." ".env" >nul 2>nul
if errorlevel 1 goto :env_new
echo  [3/4] API key found.
goto :build

:env_new
if not exist ".env" if exist ".env.example" copy /y ".env.example" ".env" >nul
if not exist ".env" >".env" echo CAIMEX_API_KEY=
echo.
echo  A CAIMEX key is needed once. Notepad will open the file .env
echo  Paste your key on the line CAIMEX_API_KEY=  then save and close Notepad.
echo.
start /wait "" notepad ".env"
findstr /b /r /c:"CAIMEX_API_KEY=." ".env" >nul 2>nul
if errorlevel 1 goto :no_key
echo  [3/4] API key saved.

rem ---------- 4. Build ----------------------------------------
:build
node -e "const fs=require('fs'),p=require('path');const walk=d=>fs.readdirSync(d,{withFileTypes:true}).reduce((m,e)=>{const f=p.join(d,e.name);if(e.isDirectory())return Math.max(m,walk(f));try{return Math.max(m,fs.statSync(f).mtimeMs)}catch{return m}},0);let src=walk('src');for(const f of ['index.html','package.json','vite.config.js']){try{src=Math.max(src,fs.statSync(f).mtimeMs)}catch{}}let out=0;try{out=fs.statSync('dist/index.html').mtimeMs}catch{};process.exit(out>src?0:1)" >nul 2>nul
if not errorlevel 1 goto :build_ready
echo  [4/4] Building the app - a few seconds...
call npm run build >"%TEMP%\hc-build.log" 2>&1
if errorlevel 1 goto :build_failed
echo  [4/4] App built.
goto :serve

:build_ready
echo  [4/4] App already built.

rem ---------- 5. Serve -----------------------------------------
:serve
echo.
netstat -ano | findstr /c:"LISTENING" | findstr /c:":%PORT% " >nul 2>nul
if not errorlevel 1 goto :already_running

echo   Server: http://localhost:%PORT%
echo   Keep this black window open while you use the checker.
echo   Close it to stop the server.
echo.
if defined NOBROWSER goto :run
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & explorer http://localhost:%PORT%"
:run
node --env-file=.env server.mjs
set "CODE=%ERRORLEVEL%"
echo.
if not "%CODE%"=="0" echo  The server stopped unexpectedly. See the lines above.
if not "%CODE%"=="0" pause
exit /b %CODE%

:already_running
echo   The checker is already running on port %PORT%.
if defined NOBROWSER goto :already_shown
echo   Opening it in your browser.
start "" http://localhost:%PORT%
:already_shown
echo.
echo   If the browser stays empty, close the other black window and try again.
ping -n 9 127.0.0.1 >nul
exit /b 0

rem ---------- Problems ----------------------------------------
:need_node
echo.
echo   Node.js was not found on this computer.
echo   Install the LTS version from https://nodejs.org and double-click this file again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b 1

:old_node
echo.
echo   Node.js %NODE_MAJOR%.%NODE_MINOR% is too old. Version 20.6 or newer is required.
echo   Install the LTS version from https://nodejs.org and double-click this file again.
echo.
pause
exit /b 1

:npm_failed
echo.
echo   Installing packages failed. Check the internet connection and try again.
echo   If it keeps failing, delete the node_modules folder and run this file again.
echo.
pause
exit /b 1

:no_key
echo.
echo   No key was saved. Open the file .env in Notepad, put your CAIMEX key
echo   after the = sign, save, then double-click this file again.
echo.
pause
exit /b 1

:build_failed
echo.
echo   Building the app failed. Details:
echo.
type "%TEMP%\hc-build.log"
echo.
pause
exit /b 1
