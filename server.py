"""
ER-STT: 응급실 환자 대화 음성인식 → 전사 → (선택) 의무기록 요약

- STT: faster-whisper (완전 오프라인, 한국어). 음성은 PC 밖으로 나가지 않음.
- 요약: 기본 OFF. ANTHROPIC_API_KEY 가 설정된 경우에만 Claude API 로 구조화 요약.
        (요약을 켜면 '전사 텍스트'가 외부로 전송됨 — UI 에서 명시적으로 동의해야 동작)

실행:  run.bat  (또는  .venv 의 python 으로  uvicorn server:app --port 8000)
"""
from __future__ import annotations

import os
import re
import tempfile
import json
import datetime
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

# ---- 설정 (환경변수로 덮어쓰기 가능) -------------------------------------
MODEL_SIZE = os.environ.get("ERSTT_MODEL", "small")        # tiny/base/small/medium/large-v3
DEVICE = os.environ.get("ERSTT_DEVICE", "cpu")             # cpu / cuda
COMPUTE_TYPE = os.environ.get("ERSTT_COMPUTE", "int8")     # int8 / int8_float16 / float16
LANGUAGE = os.environ.get("ERSTT_LANG", "ko")
BEAM_SIZE = int(os.environ.get("ERSTT_BEAM", "1"))         # 1=가장 빠름(greedy), 5=정확
CPU_THREADS = int(os.environ.get("ERSTT_THREADS", "0"))    # 0=자동(물리 코어 수)
# 요약 백엔드: "ollama"(로컬·오프라인) / "anthropic"(클라우드) / "off"
SUMMARY_BACKEND = os.environ.get("ERSTT_SUMMARY", "off").lower()
OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("ERSTT_OLLAMA_MODEL", "exaone3.5:7.8b")
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.environ.get("ERSTT_SUMMARY_MODEL", "claude-opus-4-8")

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
RECORDS_DIR = BASE_DIR / "records"        # 환자별 전사·요약 저장 폴더

app = FastAPI(title="ER-STT")

# 명령어 인식용 경량 모델 (빠른 응답 위해 tiny 기본)
LISTEN_MODEL_SIZE = os.environ.get("ERSTT_LISTEN_MODEL", "base")

# 모델은 무거우므로 첫 요청 때 한 번만 로드 (lazy)
_model = None
_listen_model = None


def get_model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel
        print(f"[ER-STT] Whisper 모델 로딩: {MODEL_SIZE} ({DEVICE}/{COMPUTE_TYPE}, threads={CPU_THREADS or 'auto'}) ...")
        _model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE, cpu_threads=CPU_THREADS)
        print("[ER-STT] 모델 로딩 완료.")
    return _model


def get_listen_model():
    """음성 명령 감지용 경량 모델 (tiny)."""
    global _listen_model
    if _listen_model is None:
        from faster_whisper import WhisperModel
        print(f"[ER-STT] 명령어 인식 모델 로딩: {LISTEN_MODEL_SIZE} ...")
        _listen_model = WhisperModel(LISTEN_MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE, cpu_threads=CPU_THREADS)
    return _listen_model


@app.get("/", response_class=HTMLResponse)
def index():
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


def _ollama_ready() -> bool:
    """Ollama 서버가 떠 있고 지정 모델이 설치돼 있는지 확인."""
    import httpx
    try:
        r = httpx.get(f"{OLLAMA_HOST}/api/tags", timeout=3)
        if r.status_code != 200:
            return False
        names = [m.get("name", "") for m in r.json().get("models", [])]
        # 태그 없이 적어도 베이스 이름이 일치하면 OK (qwen2.5:3b vs qwen2.5:3b-instruct 등)
        base = OLLAMA_MODEL.split(":")[0]
        return any(n == OLLAMA_MODEL or n.startswith(base) for n in names)
    except Exception:
        return False


def _summary_available() -> bool:
    if SUMMARY_BACKEND == "ollama":
        return _ollama_ready()
    if SUMMARY_BACKEND == "anthropic":
        return bool(ANTHROPIC_API_KEY)
    return False


@app.get("/api/status")
def status():
    return {
        "model": MODEL_SIZE,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "language": LANGUAGE,
        "model_loaded": _model is not None,
        "summary_backend": SUMMARY_BACKEND,
        "summary_model": OLLAMA_MODEL if SUMMARY_BACKEND == "ollama" else (ANTHROPIC_MODEL if SUMMARY_BACKEND == "anthropic" else ""),
        "summary_local": SUMMARY_BACKEND == "ollama",
        "summary_available": _summary_available(),
    }


@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    """업로드된 오디오 → 전사 텍스트(타임스탬프 포함). 완전 오프라인."""
    data = await audio.read()
    if not data:
        raise HTTPException(400, "빈 오디오 파일입니다.")

    suffix = Path(audio.filename or "audio.webm").suffix or ".webm"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        tmp.write(data)
        tmp.close()
        model = get_model()
        segments, info = model.transcribe(
            tmp.name,
            language=LANGUAGE,
            vad_filter=True,                       # 무음 구간 제거 → 속도↑·환각↓
            vad_parameters={"min_silence_duration_ms": 500},
            beam_size=BEAM_SIZE,
            condition_on_previous_text=False,      # 이전 문맥 비조건화 → 속도↑·루프 방지
        )
        seg_list = []
        full = []
        for s in segments:
            seg_list.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
            full.append(s.text.strip())
        return {
            "language": info.language,
            "duration": round(info.duration, 2),
            "segments": seg_list,
            "text": " ".join(full).strip(),
        }
    finally:
        try:
            os.unlink(tmp.name)
        except OSError:
            pass


@app.post("/api/listen")
async def listen(audio: UploadFile = File(...)):
    """짧은 오디오 구간을 빠르게 전사(tiny 모델). 음성 명령("진료 시작/종료") 감지용."""
    data = await audio.read()
    if not data:
        return {"text": ""}
    suffix = Path(audio.filename or "cmd.wav").suffix or ".wav"
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        tmp.write(data)
        tmp.close()
        model = get_listen_model()
        segments, _ = model.transcribe(
            tmp.name, language=LANGUAGE, beam_size=1,
            vad_filter=False, condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments)
        return {"text": text.strip()}
    finally:
        try:
            os.unlink(tmp.name)
        except OSError:
            pass


SUMMARY_PROMPT = """당신은 응급실 의무기록 작성을 돕는 보조 도구입니다.
아래 [대화]는 의료진과 환자의 대화를 음성인식한 것입니다.
대화에서 임상 정보를 뽑아 아래 JSON 형식으로만 출력하세요. JSON 외의 다른 텍스트는 쓰지 마세요.

JSON 키:
- "name": 대화에서 환자 본인의 이름이 언급되면 그 이름. 호칭과 함께 불린 경우에도 호칭을 떼고 이름만 추출하세요.
    예) "홍길동님"→"홍길동", "김철수 씨"→"김철수", "이영희 환자분"→"이영희", "박민수 보호자"→(보호자이므로 제외).
    의료진(간호사·선생님 등) 이름은 제외. 실제 이름 없이 "환자분/보호자" 처럼 호칭만 있으면 빈 문자열 "". 언급이 전혀 없어도 "".
- "cc": 주증상과 발병 시점 (문자열)
- "pi": 현병력 — 증상의 경과·양상·동반증상·악화/완화 인자 (문자열)
- "pmh": 과거력 — 기저질환·복용 중인 약·알레르기·수술력 등. 각 항목을 배열의 개별 문자열로 나눠서. (문자열 배열)
- "plan": 치료·검사 계획 중 대화에 언급된 것 (문자열)

규칙:
- 대화에 실제로 나온 내용만 사용. 추측하거나 진단을 단정하지 마세요.
- 언급이 없는 항목은 빈 문자열 "" 또는 빈 배열 [] 로 두세요.

[예시]
대화: "이영희 환자분 맞으시죠? 네. 어제부터 머리가 아프고 토했어요. 당뇨 있고 메트포민 먹어요. 고혈압도 있고요. 일단 CT 찍어볼게요."
출력: {{"name":"이영희","cc":"두통, 어제부터","pi":"어제 발병한 두통, 구토 동반","pmh":["당뇨, 메트포민 복용 중","고혈압"],"plan":"Brain CT 예정"}}
(위에서 "이영희 환자분" 처럼 호칭과 함께 불려도 호칭을 떼고 "이영희"로 추출함에 유의)

[대화]
{transcript}

[출력]
"""


async def _summarize_ollama(prompt: str) -> str:
    """로컬 Ollama 로 요약. 텍스트가 PC 밖으로 나가지 않음. JSON 강제 출력."""
    import httpx
    payload = {
        "model": OLLAMA_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
        "format": "json",                         # 유효한 JSON 보장
        "options": {"temperature": 0.2},
    }
    try:
        async with httpx.AsyncClient(timeout=300) as client:
            r = await client.post(f"{OLLAMA_HOST}/api/chat", json=payload)
        if r.status_code != 200:
            raise HTTPException(502, f"Ollama 오류 {r.status_code}: {r.text[:300]}")
        return r.json().get("message", {}).get("content", "").strip()
    except httpx.RequestError as e:
        raise HTTPException(502, f"Ollama 연결 실패(서버가 실행 중인지 확인): {e}")


async def _summarize_anthropic(prompt: str) -> str:
    """클라우드 Claude 로 요약. 주의: 전사 텍스트가 외부로 전송됨."""
    import httpx
    payload = {"model": ANTHROPIC_MODEL, "max_tokens": 1500,
               "messages": [{"role": "user", "content": prompt}]}
    headers = {"x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01",
               "content-type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            r = await client.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload)
        if r.status_code != 200:
            raise HTTPException(502, f"Anthropic API 오류 {r.status_code}: {r.text[:300]}")
        body = r.json()
        return "".join(block.get("text", "") for block in body.get("content", [])).strip()
    except httpx.RequestError as e:
        raise HTTPException(502, f"API 요청 실패: {e}")


def _parse_summary(raw: str) -> dict:
    """모델이 낸 JSON 텍스트를 {cc, pi, pmh[], plan} 로 정규화."""
    import re
    data = {}
    try:
        data = json.loads(raw)
    except Exception:
        m = re.search(r"\{.*\}", raw, re.S)      # 혹시 앞뒤에 잡텍스트가 붙은 경우
        if m:
            try:
                data = json.loads(m.group(0))
            except Exception:
                data = {}

    def as_text(v):
        if isinstance(v, list):
            return "\n".join(str(x).strip() for x in v if str(x).strip())
        return str(v or "").strip()

    pmh = data.get("pmh", [])
    if isinstance(pmh, str):
        # 문자열이면 줄/쉼표 기준으로 분리
        pmh = [p.strip() for p in re.split(r"[\n,]", pmh) if p.strip()]
    elif not isinstance(pmh, list):
        pmh = []
    pmh = [str(p).strip() for p in pmh if str(p).strip()]

    return {
        "name": as_text(data.get("name")),
        "cc": as_text(data.get("cc")),
        "pi": as_text(data.get("pi")),
        "pmh": pmh,
        "plan": as_text(data.get("plan")),
        "raw": raw if not data else "",          # 파싱 실패 시 디버그용 원문
    }


@app.post("/api/summarize")
async def summarize(transcript: str = Form(...)):
    """전사본 → 구조화 의무기록 요약(주증상/현병력/과거력/치료계획). 백엔드는 ERSTT_SUMMARY."""
    if not transcript.strip():
        raise HTTPException(400, "전사본이 비어 있습니다.")
    prompt = SUMMARY_PROMPT.format(transcript=transcript)

    if SUMMARY_BACKEND == "ollama":
        raw = await _summarize_ollama(prompt)
    elif SUMMARY_BACKEND == "anthropic":
        if not ANTHROPIC_API_KEY:
            raise HTTPException(400, "ANTHROPIC_API_KEY 가 설정되지 않았습니다.")
        raw = await _summarize_anthropic(prompt)
    else:
        raise HTTPException(400, "요약 기능이 비활성화되어 있습니다. ERSTT_SUMMARY=ollama 로 설정하세요.")
    return _parse_summary(raw)


# ---- 환자 기록 저장/목록/불러오기 -----------------------------------------
def _safe_name(name: str) -> str:
    """파일명에 못 쓰는 문자 제거(한글은 유지)."""
    n = re.sub(r'[\\/:*?"<>|]', "", name or "").strip()
    return n.replace(" ", "_")[:50]


def _safe_id(rid: str) -> str:
    """경로 탈출 방지: 안전한 문자만 남김."""
    return re.sub(r"[^\w가-힣\-]", "", rid or "")


@app.post("/api/records/save")
async def save_record(
    id: str = Form(""), name: str = Form(""), transcript: str = Form(""),
    cc: str = Form(""), pi: str = Form(""), pmh: str = Form(""), plan: str = Form(""),
):
    """전사+요약을 환자 기록 파일로 저장. id 가 있으면 그 파일을 갱신, 없으면 새로 생성."""
    RECORDS_DIR.mkdir(exist_ok=True)
    now = datetime.datetime.now().isoformat(timespec="seconds")
    pmh_list = [l.strip() for l in pmh.splitlines() if l.strip()]

    rid = _safe_id(id)
    created = now
    if rid and (RECORDS_DIR / f"{rid}.json").exists():
        try:
            created = json.loads((RECORDS_DIR / f"{rid}.json").read_text(encoding="utf-8")).get("created", now)
        except Exception:
            pass
    else:
        safe = _safe_name(name) or "미상"
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        rid = f"{safe}_{ts}"

    rec = {
        "id": rid, "name": name.strip(), "created": created, "updated": now,
        "transcript": transcript,
        "summary": {"cc": cc, "pi": pi, "pmh": pmh_list, "plan": plan},
    }
    (RECORDS_DIR / f"{rid}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"id": rid, "name": rec["name"], "updated": now}


@app.get("/api/records")
def list_records():
    """저장된 환자 기록 목록(최근 수정순)."""
    RECORDS_DIR.mkdir(exist_ok=True)
    out = []
    for p in RECORDS_DIR.glob("*.json"):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        out.append({
            "id": d.get("id", p.stem),
            "name": d.get("name", "") or "(이름없음)",
            "created": d.get("created", ""),
            "updated": d.get("updated", ""),
            "preview": (d.get("transcript", "") or "")[:50],
        })
    out.sort(key=lambda r: r.get("updated", ""), reverse=True)
    return {"records": out}


@app.get("/api/records/{rid}")
def get_record(rid: str):
    p = RECORDS_DIR / f"{_safe_id(rid)}.json"
    if not p.exists():
        raise HTTPException(404, "기록을 찾을 수 없습니다.")
    return json.loads(p.read_text(encoding="utf-8"))


@app.delete("/api/records/{rid}")
def delete_record(rid: str):
    p = RECORDS_DIR / f"{_safe_id(rid)}.json"
    if p.exists():
        p.unlink()
    return {"ok": True}


# index.html 외 정적 파일 (있다면)
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
