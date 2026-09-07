@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   우리집 수납 관리 (Home Storage Manager)
echo ============================================
echo  브라우저에서  http://localhost:8010  접속
echo  종료: 이 창에서 Ctrl+C
echo --------------------------------------------

if not exist .venv (
  echo 최초 실행: 가상환경을 만들고 필요한 패키지를 설치합니다...
  python -m venv .venv
  .venv\Scripts\python.exe -m pip install --upgrade pip >nul
  .venv\Scripts\python.exe -m pip install -r requirements.txt
)

echo 서버 시작 중... 잠시 후 브라우저가 열립니다.
start "" http://localhost:8010
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8010
pause
