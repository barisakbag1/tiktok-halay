@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Once KUR.bat dosyasini calistirin.
  pause
  exit /b 1
)
echo Sunucu baslatiliyor...
echo Oyun:  http://localhost:3456/
echo Prova: http://localhost:3456/prova?key=prova
echo.
start "" "http://localhost:3456/"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3456/prova?key=prova"
node server.js
pause
