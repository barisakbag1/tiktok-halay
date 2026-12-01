@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ================================
echo  TikTok Halay / Dugun - Kurulum
echo ================================
where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo Node.js bulunamadi.
  echo https://nodejs.org adresinden LTS surumunu indirip kurun, sonra bu dosyayi tekrar calistirin.
  echo.
  pause
  exit /b 1
)
echo Node.js surumu:
node -v
echo.
echo Paketler kuruluyor, lutfen bekleyin...
call npm install
if errorlevel 1 (
  echo.
  echo Kurulum basarisiz oldu. Internet baglantinizi kontrol edin.
  pause
  exit /b 1
)
echo.
echo Kurulum tamamlandi. Oyunu baslatmak icin BASLAT.bat dosyasina cift tiklayin.
echo.
pause
