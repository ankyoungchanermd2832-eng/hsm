"""
집 수납 관리 앱 (Home Storage Manager)

집 도면 사진을 업로드하고, 방마다 다각형으로 경계를 그리면 3D로 입체 표현합니다.
각 방 안에 책장/서랍장/장롱/선반 같은 수납가구를 배치하고, 가구 안의 바구니(칸)마다
어떤 물건이 들어있는지 기록해두면 나중에 물건 이름으로 검색해서 위치(방 > 가구 > 바구니)를
바로 찾을 수 있습니다.

데이터는 로컬 JSON 파일(data/db.json)에 저장됩니다. 별도 DB 서버가 필요 없습니다.

실행:  run.bat  (또는  uvicorn home_storage.server:app --port 8010 --reload)
"""
from __future__ import annotations

import json
import re
import threading
import uuid
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Form, HTTPException, UploadFile, File
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
DB_FILE = DATA_DIR / "db.json"

DATA_DIR.mkdir(exist_ok=True)
UPLOADS_DIR.mkdir(exist_ok=True)

app = FastAPI(title="Home Storage Manager")

_lock = threading.Lock()

# 수납가구 종류별 기본 크기(미터 단위, 3D 박스 크기로 사용)
STORAGE_TYPES = {
    "bookshelf": {"label": "책장", "width": 0.9, "depth": 0.3, "height": 1.8, "color": "#c08552"},
    "drawer": {"label": "서랍장", "width": 0.6, "depth": 0.45, "height": 0.9, "color": "#7a8fa6"},
    "wardrobe": {"label": "장롱", "width": 1.2, "depth": 0.6, "height": 2.0, "color": "#8a6bb1"},
    "shelf": {"label": "선반", "width": 0.8, "depth": 0.25, "height": 0.3, "color": "#5aa06b"},
}


# ---- 저장소 (JSON 파일) ----------------------------------------------------
def _new_db() -> dict:
    return {"houses": {}}


def load_db() -> dict:
    if not DB_FILE.exists():
        return _new_db()
    try:
        return json.loads(DB_FILE.read_text(encoding="utf-8"))
    except Exception:
        return _new_db()


def save_db(db: dict) -> None:
    DB_FILE.write_text(json.dumps(db, ensure_ascii=False, indent=2), encoding="utf-8")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def _safe_filename(name: str) -> str:
    return re.sub(r"[^\w.\-]", "_", name)


# ---- id로 상위 구조까지 찾아주는 헬퍼 --------------------------------------
def find_house(db: dict, house_id: str) -> dict:
    h = db["houses"].get(house_id)
    if not h:
        raise HTTPException(404, "집 정보를 찾을 수 없습니다.")
    return h


def find_room(db: dict, room_id: str):
    for house in db["houses"].values():
        room = house["rooms"].get(room_id)
        if room:
            return house, room
    raise HTTPException(404, "방을 찾을 수 없습니다.")


def find_storage(db: dict, storage_id: str):
    for house in db["houses"].values():
        for room in house["rooms"].values():
            storage = room["storages"].get(storage_id)
            if storage:
                return house, room, storage
    raise HTTPException(404, "수납가구를 찾을 수 없습니다.")


def find_basket(db: dict, basket_id: str):
    for house in db["houses"].values():
        for room in house["rooms"].values():
            for storage in room["storages"].values():
                basket = storage["baskets"].get(basket_id)
                if basket:
                    return house, room, storage, basket
    raise HTTPException(404, "바구니를 찾을 수 없습니다.")


def find_item(db: dict, item_id: str):
    for house in db["houses"].values():
        for room in house["rooms"].values():
            for storage in room["storages"].values():
                for basket in storage["baskets"].values():
                    item = basket["items"].get(item_id)
                    if item:
                        return house, room, storage, basket, item
    raise HTTPException(404, "물건을 찾을 수 없습니다.")


# ---- 정적 파일 --------------------------------------------------------------
@app.get("/", response_class=HTMLResponse)
def index():
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


@app.get("/api/storage-types")
def storage_types():
    return STORAGE_TYPES


# ---- 집 ---------------------------------------------------------------------
@app.get("/api/houses")
def list_houses():
    with _lock:
        db = load_db()
    out = []
    for h in db["houses"].values():
        out.append({
            "id": h["id"], "name": h["name"],
            "floorplan_image": h.get("floorplan_image"),
            "room_count": len(h["rooms"]),
        })
    out.sort(key=lambda x: x["name"])
    return {"houses": out}


@app.post("/api/houses")
def create_house(name: str = Form(...)):
    name = name.strip() or "우리집"
    with _lock:
        db = load_db()
        hid = new_id()
        db["houses"][hid] = {
            "id": hid, "name": name, "floorplan_image": None,
            "floorplan_size": None, "rooms": {},
        }
        save_db(db)
    return {"id": hid, "name": name}


@app.get("/api/houses/{house_id}")
def get_house(house_id: str):
    with _lock:
        db = load_db()
        house = find_house(db, house_id)
    return house


@app.delete("/api/houses/{house_id}")
def delete_house(house_id: str):
    with _lock:
        db = load_db()
        find_house(db, house_id)
        del db["houses"][house_id]
        save_db(db)
    return {"ok": True}


@app.post("/api/houses/{house_id}/floorplan")
async def upload_floorplan(house_id: str, image: UploadFile = File(...),
                            width: int = Form(...), height: int = Form(...)):
    """도면 사진 업로드. width/height 는 브라우저에서 읽은 원본 이미지 픽셀 크기(방 좌표 정규화에 사용)."""
    data = await image.read()
    if not data:
        raise HTTPException(400, "빈 이미지입니다.")
    with _lock:
        db = load_db()
        house = find_house(db, house_id)
        suffix = Path(image.filename or "floorplan.jpg").suffix or ".jpg"
        fname = f"{house_id}{suffix}"
        (UPLOADS_DIR / fname).write_bytes(data)
        house["floorplan_image"] = f"/uploads/{fname}"
        house["floorplan_size"] = {"width": width, "height": height}
        save_db(db)
    return {"url": house["floorplan_image"], "width": width, "height": height}


# ---- 방 ---------------------------------------------------------------------
@app.post("/api/houses/{house_id}/rooms")
def create_room(house_id: str, name: str = Form(...), polygon: str = Form(...),
                 height: float = Form(2.4)):
    try:
        pts = json.loads(polygon)
        pts = [[float(p[0]), float(p[1])] for p in pts]
    except Exception:
        raise HTTPException(400, "폴리곤 형식이 올바르지 않습니다.")
    if len(pts) < 3:
        raise HTTPException(400, "방은 최소 3개의 점이 필요합니다.")
    with _lock:
        db = load_db()
        house = find_house(db, house_id)
        rid = new_id()
        house["rooms"][rid] = {
            "id": rid, "house_id": house_id, "name": name.strip() or "방",
            "polygon": pts, "height": height, "storages": {},
        }
        save_db(db)
        room = house["rooms"][rid]
    return room


@app.put("/api/rooms/{room_id}")
def update_room(room_id: str, name: Optional[str] = Form(None),
                 polygon: Optional[str] = Form(None), height: Optional[float] = Form(None)):
    with _lock:
        db = load_db()
        _, room = find_room(db, room_id)
        if name is not None:
            room["name"] = name.strip() or room["name"]
        if polygon is not None:
            try:
                pts = json.loads(polygon)
                room["polygon"] = [[float(p[0]), float(p[1])] for p in pts]
            except Exception:
                raise HTTPException(400, "폴리곤 형식이 올바르지 않습니다.")
        if height is not None:
            room["height"] = height
        save_db(db)
    return room


@app.delete("/api/rooms/{room_id}")
def delete_room(room_id: str):
    with _lock:
        db = load_db()
        house, room = find_room(db, room_id)
        del house["rooms"][room["id"]]
        save_db(db)
    return {"ok": True}


# ---- 수납가구 ----------------------------------------------------------------
@app.post("/api/rooms/{room_id}/storages")
def create_storage(room_id: str, type: str = Form(...), name: str = Form(""),
                    x: float = Form(0.5), y: float = Form(0.5), rotation: float = Form(0)):
    if type not in STORAGE_TYPES:
        raise HTTPException(400, "알 수 없는 수납가구 종류입니다.")
    defaults = STORAGE_TYPES[type]
    with _lock:
        db = load_db()
        _, room = find_room(db, room_id)
        sid = new_id()
        room["storages"][sid] = {
            "id": sid, "room_id": room_id, "type": type,
            "name": name.strip() or defaults["label"],
            "x": x, "y": y, "rotation": rotation,
            "width": defaults["width"], "depth": defaults["depth"], "height": defaults["height"],
            "baskets": {},
        }
        save_db(db)
        storage = room["storages"][sid]
    return storage


@app.put("/api/storages/{storage_id}")
def update_storage(storage_id: str, name: Optional[str] = Form(None),
                    x: Optional[float] = Form(None), y: Optional[float] = Form(None),
                    rotation: Optional[float] = Form(None)):
    with _lock:
        db = load_db()
        _, _, storage = find_storage(db, storage_id)
        if name is not None:
            storage["name"] = name.strip() or storage["name"]
        if x is not None:
            storage["x"] = x
        if y is not None:
            storage["y"] = y
        if rotation is not None:
            storage["rotation"] = rotation
        save_db(db)
    return storage


@app.delete("/api/storages/{storage_id}")
def delete_storage(storage_id: str):
    with _lock:
        db = load_db()
        _, room, storage = find_storage(db, storage_id)
        del room["storages"][storage["id"]]
        save_db(db)
    return {"ok": True}


# ---- 바구니 ------------------------------------------------------------------
@app.post("/api/storages/{storage_id}/baskets")
def create_basket(storage_id: str, name: str = Form(...)):
    with _lock:
        db = load_db()
        _, _, storage = find_storage(db, storage_id)
        bid = new_id()
        storage["baskets"][bid] = {
            "id": bid, "storage_id": storage_id, "name": name.strip() or "바구니", "items": {},
        }
        save_db(db)
        basket = storage["baskets"][bid]
    return basket


@app.put("/api/baskets/{basket_id}")
def update_basket(basket_id: str, name: str = Form(...)):
    with _lock:
        db = load_db()
        _, _, _, basket = find_basket(db, basket_id)
        basket["name"] = name.strip() or basket["name"]
        save_db(db)
    return basket


@app.delete("/api/baskets/{basket_id}")
def delete_basket(basket_id: str):
    with _lock:
        db = load_db()
        _, _, storage, basket = find_basket(db, basket_id)
        del storage["baskets"][basket["id"]]
        save_db(db)
    return {"ok": True}


# ---- 물건 --------------------------------------------------------------------
@app.post("/api/baskets/{basket_id}/items")
def create_item(basket_id: str, name: str = Form(...), qty: int = Form(1), memo: str = Form("")):
    with _lock:
        db = load_db()
        _, _, _, basket = find_basket(db, basket_id)
        iid = new_id()
        basket["items"][iid] = {
            "id": iid, "basket_id": basket_id, "name": name.strip() or "물건",
            "qty": max(1, qty), "memo": memo.strip(),
        }
        save_db(db)
        item = basket["items"][iid]
    return item


@app.put("/api/items/{item_id}")
def update_item(item_id: str, name: Optional[str] = Form(None), qty: Optional[int] = Form(None),
                 memo: Optional[str] = Form(None)):
    with _lock:
        db = load_db()
        _, _, _, _, item = find_item(db, item_id)
        if name is not None:
            item["name"] = name.strip() or item["name"]
        if qty is not None:
            item["qty"] = max(1, qty)
        if memo is not None:
            item["memo"] = memo.strip()
        save_db(db)
    return item


@app.delete("/api/items/{item_id}")
def delete_item(item_id: str):
    with _lock:
        db = load_db()
        _, _, _, basket, item = find_item(db, item_id)
        del basket["items"][item["id"]]
        save_db(db)
    return {"ok": True}


# ---- 검색 --------------------------------------------------------------------
@app.get("/api/houses/{house_id}/search")
def search_items(house_id: str, q: str = ""):
    q = q.strip().lower()
    with _lock:
        db = load_db()
        house = find_house(db, house_id)
    results = []
    if q:
        for room in house["rooms"].values():
            for storage in room["storages"].values():
                for basket in storage["baskets"].values():
                    for item in basket["items"].values():
                        hay = f"{item['name']} {item.get('memo','')}".lower()
                        if q in hay:
                            results.append({
                                "item": item,
                                "basket": {"id": basket["id"], "name": basket["name"]},
                                "storage": {"id": storage["id"], "name": storage["name"], "type": storage["type"]},
                                "room": {"id": room["id"], "name": room["name"]},
                            })
    # 이름이 검색어로 시작하는 항목을 우선 정렬
    results.sort(key=lambda r: (not r["item"]["name"].lower().startswith(q), r["item"]["name"]))
    return {"results": results}


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
