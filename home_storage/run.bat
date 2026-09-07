@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   우리집 수납 관리 (Home Storage Manager)
echo ============================================
echo  브라우저에서  http://localhost:8010  접속
echo --------------------------------------------

if not exist .venv (
  echo 최초 실행: 가상환경을 만들고 필요한 패키지를 설치합니다... (인터넷 필요, 1~2분 정도 걸려요)
  python -m venv .venv
  if errorlevel 1 (
    echo.
    echo [오류] Python 이 설치되어 있지 않거나 PATH 에 등록되어 있지 않습니다.
    echo        https://www.python.org/downloads/ 에서 설치할 때
    echo        "Add python.exe to PATH" 체크박스를 꼭 체크한 뒤 다시 실행해주세요.
    echo.
    pause
    exit /b 1
  )
  .venv\Scripts\python.exe -m pip install --upgrade pip >nul
  .venv\Scripts\python.exe -m pip install -r requirements.txt
  if errorlevel 1 (
    echo.
    echo [오류] 필요한 패키지 설치에 실패했습니다. 인터넷 연결을 확인한 뒤 다시 실행해주세요.
    echo.
    pause
    exit /b 1
  )
  echo 설치 완료!
)

echo 서버를 별도 창에서 시작합니다...
start "Home Storage Server (이 창을 닫으면 서버가 꺼져요)" cmd /k ".venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8010"

echo 서버가 준비될 때까지 기다리는 중...
set /a WAITCOUNT=0

:waitloop
curl -s -f -o nul http://127.0.0.1:8010/ >nul 2>&1
if not errorlevel 1 goto serverready
set /a WAITCOUNT+=1
if %WAITCOUNT% GEQ 30 goto waittimeout
timeout /t 1 >nul
goto waitloop

:serverready
start "" http://localhost:8010
goto afterwait

:waittimeout
echo.
echo 서버 시작이 예상보다 오래 걸리고 있어요.
echo "Home Storage Server" 라는 이름의 다른 창이 떠 있는지 확인해서
echo 거기에 오류 메시지가 있는지 봐주세요. 오류가 없다면 잠시 후
echo 브라우저에서 http://localhost:8010 을 직접 열어보세요.

:afterwait
echo.
echo 이 창은 닫아도 괜찮아요. 서버를 끄려면 "Home Storage Server" 창에서
echo Ctrl+C 를 누르거나 그 창을 닫아주세요.
pause
