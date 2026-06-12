@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   ER-STT  응급실 음성기록  (로컬 오프라인)
echo ============================================
echo  브라우저에서  http://localhost:8000  접속
echo  종료: 이 창에서 Ctrl+C
echo --------------------------------------------
REM 인식 모델: small(빠름) / medium(정확, 느림) / large-v3(가장 정확, 매우 느림)
set ERSTT_MODEL=small
REM 의무기록 요약: ollama(로컬·오프라인) / anthropic(클라우드) / off
set ERSTT_SUMMARY=ollama
REM 요약 모델: exaone3.5:7.8b(한국어 정확, 느림) / exaone3.5:2.4b(빠름) / qwen2.5:3b
set ERSTT_OLLAMA_MODEL=exaone3.5:7.8b
REM (클라우드를 쓰려면 위를 anthropic 으로 바꾸고 아래 키를 설정)
REM set ANTHROPIC_API_KEY=sk-ant-...

REM 요약 엔진(Ollama)이 꺼져 있으면 자동으로 켜기
curl -s -o nul http://localhost:11434/api/tags 2>nul || (
  echo Ollama 시작 중...
  start "" /min "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" serve
  timeout /t 3 >nul
)

echo 서버 시작 중... 잠시 후 브라우저가 열립니다.
start "" http://localhost:8000
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
