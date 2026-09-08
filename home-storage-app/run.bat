@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   우리집 수납정리 (Home Storage App)
echo ============================================
echo  브라우저가 자동으로 열립니다.
echo  종료하려면 이 창에서 Ctrl+C 를 누르세요.
echo --------------------------------------------

where node >nul 2>nul
if errorlevel 1 (
  echo [안내] 이 프로그램을 실행하려면 Node.js가 필요해요.
  echo        https://nodejs.org 에서 설치한 뒤 이 파일을 다시 더블클릭해주세요.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo 처음 실행이라 필요한 파일을 설치하고 있어요. 잠시만 기다려주세요...
  call npm install
  if errorlevel 1 (
    echo.
    echo [오류] 설치 중 문제가 발생했어요. 인터넷 연결을 확인한 뒤 다시 시도해주세요.
    pause
    exit /b 1
  )
  echo 설치 완료!
)

echo 서버를 시작합니다...
timeout /t 1 >nul
start "" http://localhost:5173/
call npm run dev

pause
