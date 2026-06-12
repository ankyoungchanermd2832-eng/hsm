# ER-STT · 응급실 음성기록

응급실 환자 대화를 **음성인식(STT)** 으로 전사하고, 선택적으로 **구조화 의무기록**으로 요약해 EMR에 붙여넣을 수 있게 돕는 로컬 도구입니다.

## 특징
- **음성도 요약도 완전 오프라인 처리** — Whisper(STT)와 Ollama(요약 LLM) 모두 내 PC에서 실행. 환자 데이터가 외부로 전송되지 않습니다.
- 실시간 마이크 녹음 + 음성 파일 업로드 둘 다 지원
- 한국어 인식
- C.C / P.I / 과거력·약물 / 알레르기 등 구조화 의무기록 요약 (로컬 EXAONE 3.5)

## 실행
```
run.bat
```
→ 브라우저에서 http://localhost:8000

## 요약 기능 (로컬 Ollama) — 사전 준비
요약은 로컬 LLM(Ollama)으로 동작합니다. 최초 1회 설치 필요:
1. Ollama 설치: `winget install Ollama.Ollama`
2. 한국어 모델 받기: `ollama pull exaone3.5:7.8b`
   - 약한 PC라면 빠른 모델: `ollama pull exaone3.5:2.4b` 후 `run.bat`에서 모델명 변경
3. `run.bat` 실행 (Ollama 서버는 백그라운드 자동 실행)

> 클라우드(Claude) 요약을 원하면 `run.bat`에서 `ERSTT_SUMMARY=anthropic` + `ANTHROPIC_API_KEY` 설정. (이 경우 전사 텍스트가 외부로 전송됨)

## 설정 (환경변수)
| 변수 | 기본값 | 설명 |
|------|--------|------|
| `ERSTT_MODEL` | `small` | STT 모델. tiny/base/small/medium/large-v3 (클수록 정확·느림) |
| `ERSTT_BEAM` | `1` | STT 탐색 폭. 1=빠름, 5=정확 |
| `ERSTT_DEVICE` | `cpu` | NVIDIA GPU 있으면 `cuda` |
| `ERSTT_COMPUTE` | `int8` | GPU 시 `float16` |
| `ERSTT_LANG` | `ko` | 인식 언어 |
| `ERSTT_SUMMARY` | `off` | 요약 백엔드: `ollama` / `anthropic` / `off` |
| `ERSTT_OLLAMA_MODEL` | `exaone3.5:7.8b` | 로컬 요약 모델 |
| `ANTHROPIC_API_KEY` | (없음) | `anthropic` 백엔드 사용 시 필요 |

## ⚠️ 주의 (의료/개인정보)
- 본 도구는 **기록 보조용**입니다. 모든 임상 판단·진단의 책임은 의료진에게 있습니다.
- STT·요약 모두 오인식/오요약이 있을 수 있으니 EMR 입력 전 반드시 검토·수정하세요.
- 환자 식별정보가 포함된 데이터는 병원 정보보호 규정/IRB 및 환자 동의 범위 내에서만 사용하세요.
- 기본 설정(ollama)은 모든 처리가 로컬입니다. `anthropic` 백엔드를 켜면 전사 텍스트가 외부로 전송되니 병원 규정을 확인하세요.

## 첫 실행 시
- STT 모델(`small` ≈ 460MB)과 요약 모델(`exaone3.5:7.8b` ≈ 4.8GB)이 처음 한 번 자동 다운로드됩니다(인터넷 필요). 이후엔 오프라인 동작.
- 모델 로딩은 첫 요청 때 수행되어 수십 초 걸릴 수 있습니다.
