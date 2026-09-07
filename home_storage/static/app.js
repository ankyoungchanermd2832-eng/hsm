"use strict";

// ---- 전역 상태 --------------------------------------------------------------
const state = {
  houses: [],
  house: null,        // 현재 선택된 집의 전체 데이터 (GET /api/houses/{id})
  storageTypes: {},   // /api/storage-types
  drawing: null,      // 도면 위에서 방을 그리는 중일 때: {points:[[nx,ny],...]}
  imgNatural: { w: 0, h: 0 },
  roomModal: { roomId: null, placeType: null, selectedStorageId: null, openBasketIds: new Set() },
  three: null,        // {scene,camera,renderer,controls,raycaster,meshes:[]}
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 2200);
}

// ---- API 헬퍼 ---------------------------------------------------------------
async function api(method, url, formData) {
  const opts = { method };
  if (formData) opts.body = formData;
  const res = await fetch(url, opts);
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).detail || msg; } catch (e) {}
    toast("오류: " + msg);
    throw new Error(msg);
  }
  return res.json();
}
function fd(obj) {
  const f = new FormData();
  for (const k in obj) if (obj[k] !== undefined && obj[k] !== null) f.append(k, obj[k]);
  return f;
}

// ---- 초기화 -----------------------------------------------------------------
async function init() {
  state.storageTypes = await api("GET", "/api/storage-types");
  renderStorageTypeToolbar();
  await refreshHouseList();
  wireGlobalEvents();
}

async function refreshHouseList(selectId) {
  const { houses } = await api("GET", "/api/houses");
  state.houses = houses;
  const sel = $("#houseSelect");
  sel.innerHTML = "";
  if (houses.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = "집을 추가해주세요";
    opt.disabled = true;
    sel.appendChild(opt);
    state.house = null;
    renderAll();
    return;
  }
  for (const h of houses) {
    const opt = document.createElement("option");
    opt.value = h.id;
    opt.textContent = h.name;
    sel.appendChild(opt);
  }
  const targetId = selectId || (state.house && state.house.id) || houses[0].id;
  sel.value = houses.some((h) => h.id === targetId) ? targetId : houses[0].id;
  await loadHouse(sel.value);
}

async function loadHouse(houseId) {
  state.house = await api("GET", `/api/houses/${houseId}`);
  state.drawing = null;
  renderAll();
}

function renderAll() {
  renderFloorplanTab();
  render3DTab();
}

// ---- 전역 이벤트 ------------------------------------------------------------
function wireGlobalEvents() {
  $$(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("#newHouseBtn").addEventListener("click", async () => {
    const name = prompt("새 집 이름을 입력하세요 (예: 우리집, 부모님댁)", "우리집");
    if (name === null) return;
    const { id } = await api("POST", "/api/houses", fd({ name }));
    await refreshHouseList(id);
  });

  $("#houseSelect").addEventListener("change", (e) => loadHouse(e.target.value));

  $("#floorplanFile").addEventListener("change", onFloorplanFileChosen);
  $("#changeFloorplanBtn").addEventListener("click", () => $("#floorplanFile").click());

  $("#drawRoomBtn").addEventListener("click", startDrawing);
  $("#undoPointBtn").addEventListener("click", undoPoint);
  $("#clearDrawBtn").addEventListener("click", cancelDrawing);
  $("#finishRoomBtn").addEventListener("click", finishRoom);

  $("#closeRoomModal").addEventListener("click", closeRoomModal);
  $("#roomModal").addEventListener("click", (e) => {
    if (e.target.id === "roomModal") closeRoomModal();
  });

  $("#roomNameInput").addEventListener("change", async (e) => {
    const rm = state.roomModal;
    if (!rm.roomId) return;
    await api("PUT", `/api/rooms/${rm.roomId}`, fd({ name: e.target.value }));
    await loadHouse(state.house.id);
    reopenRoomModal();
  });
  $("#roomHeightInput").addEventListener("change", async (e) => {
    const rm = state.roomModal;
    if (!rm.roomId) return;
    await api("PUT", `/api/rooms/${rm.roomId}`, fd({ height: parseFloat(e.target.value) || 2.4 }));
    await loadHouse(state.house.id);
    reopenRoomModal();
  });

  let searchTimer = null;
  $("#searchInput").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (!q) { $("#searchResults").classList.add("hidden"); return; }
    searchTimer = setTimeout(() => runSearch(q), 200);
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-box")) $("#searchResults").classList.add("hidden");
  });
}

function switchTab(tab) {
  $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + tab));
  if (tab === "view3d") setTimeout(resizeThree, 0);
}

// =============================================================================
// ① 도면 입력 탭
// =============================================================================
function renderFloorplanTab() {
  const house = state.house;
  const hasImg = house && house.floorplan_image;
  $("#noFloorplan").classList.toggle("hidden", !house || hasImg);
  $("#floorplanEditor").classList.toggle("hidden", !hasImg);
  if (!house) return;
  if (hasImg) {
    const img = $("#floorplanImg");
    if (img.dataset.src !== house.floorplan_image) {
      img.dataset.src = house.floorplan_image;
      img.src = house.floorplan_image;
      img.onload = () => {
        state.imgNatural = { w: img.naturalWidth, h: img.naturalHeight };
        sizeFloorplanCanvas();
        drawFloorplanCanvas();
      };
    } else {
      sizeFloorplanCanvas();
      drawFloorplanCanvas();
    }
  }
  renderRoomListCards();
}

async function onFloorplanFileChosen(e) {
  const file = e.target.files[0];
  if (!file || !state.house) return;
  const imgEl = new Image();
  const url = URL.createObjectURL(file);
  imgEl.onload = async () => {
    const w = imgEl.naturalWidth, h = imgEl.naturalHeight;
    URL.revokeObjectURL(url);
    await api("POST", `/api/houses/${state.house.id}/floorplan`,
      (() => { const f = new FormData(); f.append("image", file); f.append("width", w); f.append("height", h); return f; })());
    await loadHouse(state.house.id);
    toast("도면 사진을 업로드했어요. 방 경계를 그려보세요!");
  };
  imgEl.src = url;
  e.target.value = "";
}

function sizeFloorplanCanvas() {
  const img = $("#floorplanImg");
  const canvas = $("#floorplanCanvas");
  const rect = img.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
}
window.addEventListener("resize", () => {
  if (state.house && state.house.floorplan_image) { sizeFloorplanCanvas(); drawFloorplanCanvas(); }
});

// 정규화 좌표(0~1, 이미지 최대변 기준) <-> 캔버스 픽셀 좌표 변환
function normToCanvas(nx, ny) {
  const canvas = $("#floorplanCanvas");
  const { w, h } = state.imgNatural;
  const scaleBase = Math.max(w, h) || 1;
  const px = nx * scaleBase, py = ny * scaleBase;
  return [px * (canvas.width / w), py * (canvas.height / h)];
}
function canvasToNorm(cx, cy) {
  const canvas = $("#floorplanCanvas");
  const { w, h } = state.imgNatural;
  const scaleBase = Math.max(w, h) || 1;
  const px = cx * (w / canvas.width), py = cy * (h / canvas.height);
  return [px / scaleBase, py / scaleBase];
}

const ROOM_COLORS = ["#b5652c", "#4d7ea8", "#5aa06b", "#a15aa0", "#c9a13b", "#c0555a", "#4a9d9c"];

function drawFloorplanCanvas() {
  const canvas = $("#floorplanCanvas");
  if (!canvas.width || !canvas.height) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  (state.house.rooms ? Object.values(state.house.rooms) : []).forEach((room, i) => {
    drawPolygon(ctx, room.polygon.map(([x, y]) => normToCanvas(x, y)), ROOM_COLORS[i % ROOM_COLORS.length], true, room.name);
  });

  if (state.drawing) {
    const pts = state.drawing.points.map(([x, y]) => normToCanvas(x, y));
    drawPolygon(ctx, pts, "#ffd23f", false, null);
    pts.forEach(([x, y]) => {
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd23f"; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#7a5c00"; ctx.stroke();
    });
  }
}

function drawPolygon(ctx, pts, color, closed, label) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (closed) ctx.closePath();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  if (closed) {
    ctx.fillStyle = color + "33";
    ctx.fill();
  }
  if (label) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    ctx.font = "bold 14px sans-serif";
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "rgba(0,0,0,.6)";
    ctx.lineWidth = 3;
    ctx.strokeText(label, cx - 14, cy);
    ctx.fillText(label, cx - 14, cy);
  }
}

function startDrawing() {
  state.drawing = { points: [] };
  $("#drawHint").textContent = "도면 위를 클릭해 방 모서리를 순서대로 찍어주세요.";
  $("#finishRoomBtn").disabled = true;
  drawFloorplanCanvas();
}
function cancelDrawing() {
  state.drawing = null;
  $("#drawHint").textContent = "";
  $("#finishRoomBtn").disabled = true;
  drawFloorplanCanvas();
}
function undoPoint() {
  if (!state.drawing) return;
  state.drawing.points.pop();
  $("#finishRoomBtn").disabled = state.drawing.points.length < 3;
  drawFloorplanCanvas();
}
async function finishRoom() {
  if (!state.drawing || state.drawing.points.length < 3) return;
  const name = prompt("이 방의 이름은?", "방");
  if (name === null) return;
  await api("POST", `/api/houses/${state.house.id}/rooms`, fd({
    name, polygon: JSON.stringify(state.drawing.points), height: 2.4,
  }));
  state.drawing = null;
  $("#drawHint").textContent = "";
  $("#finishRoomBtn").disabled = true;
  await loadHouse(state.house.id);
  toast("방이 추가되었어요. ② 3D로 보기 탭에서 확인해보세요!");
}

$("#floorplanCanvas") && $("#floorplanCanvas").addEventListener("click", (e) => {
  if (!state.drawing) return;
  const rect = e.target.getBoundingClientRect();
  const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
  const [nx, ny] = canvasToNorm(cx, cy);
  state.drawing.points.push([nx, ny]);
  $("#finishRoomBtn").disabled = state.drawing.points.length < 3;
  drawFloorplanCanvas();
});

function renderRoomListCards() {
  const wrap = $("#roomList");
  wrap.innerHTML = "";
  const rooms = state.house ? Object.values(state.house.rooms) : [];
  if (rooms.length === 0) {
    wrap.innerHTML = '<p class="hint">아직 그려진 방이 없어요.</p>';
    return;
  }
  rooms.forEach((room) => {
    const card = document.createElement("div");
    card.className = "room-card";
    card.innerHTML = `
      <div class="room-card-name">${escapeHtml(room.name)}</div>
      <div class="hint">가구 ${Object.keys(room.storages).length}개</div>
      <div class="room-card-actions">
        <button class="btn small" data-act="edit">가구 배치</button>
        <button class="btn small danger" data-act="del">삭제</button>
      </div>`;
    card.querySelector('[data-act="edit"]').addEventListener("click", () => openRoomModal(room.id));
    card.querySelector('[data-act="del"]').addEventListener("click", async () => {
      if (!confirm(`"${room.name}" 방을 삭제할까요? 안의 가구/물건 정보도 함께 삭제됩니다.`)) return;
      await api("DELETE", `/api/rooms/${room.id}`);
      await loadHouse(state.house.id);
    });
    wrap.appendChild(card);
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// =============================================================================
// ② 3D 보기 탭
// =============================================================================
const WORLD_SCALE = 16;

function normToWorldXZ(nx, ny) {
  return [nx * WORLD_SCALE, -ny * WORLD_SCALE];
}

function render3DTab() {
  const rooms = state.house ? Object.values(state.house.rooms) : [];
  $("#no3d").classList.toggle("hidden", rooms.length > 0);
  $("#view3dWrap").classList.toggle("hidden", rooms.length === 0);
  if (rooms.length === 0) return;
  ensureThree();
  rebuildThreeScene();
}

function ensureThree() {
  if (state.three) return;
  const canvas = $("#threeCanvas");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe6ea);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  camera.position.set(WORLD_SCALE * 0.8, WORLD_SCALE * 0.9, WORLD_SCALE * 0.8);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.set(WORLD_SCALE / 2, 0, -WORLD_SCALE / 2);
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 1.0));
  const dir = new THREE.DirectionalLight(0xffffff, 0.6);
  dir.position.set(10, 20, 10);
  scene.add(dir);

  const grid = new THREE.GridHelper(WORLD_SCALE * 2, 40, 0xbbbbbb, 0xcccccc);
  grid.position.set(WORLD_SCALE / 2, -0.02, -WORLD_SCALE / 2);
  scene.add(grid);

  const raycaster = new THREE.Raycaster();

  canvas.addEventListener("click", onThreeClick);

  state.three = { scene, camera, renderer, controls, raycaster, pickables: [] };

  function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();
  resizeThree();
}

function resizeThree() {
  if (!state.three) return;
  const canvas = $("#threeCanvas");
  const w = canvas.clientWidth || canvas.parentElement.clientWidth;
  const h = canvas.clientHeight || 500;
  if (!w || !h) return;
  state.three.camera.aspect = w / h;
  state.three.camera.updateProjectionMatrix();
  state.three.renderer.setSize(w, h, false);
}
window.addEventListener("resize", resizeThree);

function clearGroup(scene, group) {
  if (!group) return;
  scene.remove(group);
  group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
}

function rebuildThreeScene() {
  const t = state.three;
  if (!t) return;
  clearGroup(t.scene, t.buildingGroup);
  const group = new THREE.Group();
  t.pickables = [];

  const rooms = Object.values(state.house.rooms);
  rooms.forEach((room, i) => {
    const color = new THREE.Color(ROOM_COLORS[i % ROOM_COLORS.length]);
    const shapePts = room.polygon.map(([x, y]) => {
      const [wx, wz] = normToWorldXZ(x, y);
      return new THREE.Vector2(wx, wz);
    });
    const shape = new THREE.Shape(shapePts);

    const floorGeo = new THREE.ShapeGeometry(shape);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide }));
    floorMesh.userData = { type: "room", roomId: room.id };
    group.add(floorMesh);
    t.pickables.push(floorMesh);

    const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: room.height || 2.4, bevelEnabled: false });
    wallGeo.rotateX(-Math.PI / 2);
    const wallMesh = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({
      color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
    }));
    wallMesh.userData = { type: "room", roomId: room.id };
    group.add(wallMesh);

    // 방 이름 라벨
    const label = makeTextSprite(room.name);
    const center = shapePts.reduce((s, p) => s.add(p), new THREE.Vector2(0, 0)).multiplyScalar(1 / shapePts.length);
    label.position.set(center.x, (room.height || 2.4) + 0.4, center.y);
    group.add(label);

    // 수납가구
    const bbox = roomBBox(room.polygon);
    Object.values(room.storages).forEach((storage) => {
      const mesh = makeStorageMesh(storage, bbox);
      group.add(mesh);
      t.pickables.push(mesh);
    });
  });

  t.scene.add(group);
  t.buildingGroup = group;
}

function roomBBox(polygon) {
  const xs = polygon.map((p) => p[0]), ys = polygon.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
function localToWorld(bbox, lx, ly) {
  const nx = bbox.minX + lx * (bbox.maxX - bbox.minX);
  const ny = bbox.minY + ly * (bbox.maxY - bbox.minY);
  return normToWorldXZ(nx, ny);
}

function makeStorageMesh(storage, bbox) {
  const info = state.storageTypes[storage.type] || {};
  const [wx, wz] = localToWorld(bbox, storage.x, storage.y);
  const geo = new THREE.BoxGeometry(storage.width, storage.height, storage.depth);
  const mat = new THREE.MeshStandardMaterial({ color: info.color || "#999" });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(wx, storage.height / 2, wz);
  mesh.rotation.y = THREE.MathUtils.degToRad(storage.rotation || 0);
  mesh.userData = { type: "storage", storageId: storage.id, roomId: storage.room_id };
  return mesh;
}

function makeTextSprite(text) {
  const cnv = document.createElement("canvas");
  cnv.width = 256; cnv.height = 64;
  const ctx = cnv.getContext("2d");
  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#2c2620";
  ctx.textAlign = "center";
  ctx.fillText(text, 128, 42);
  const tex = new THREE.CanvasTexture(cnv);
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.4, 0.6, 1);
  return sprite;
}

function onThreeClick(e) {
  const t = state.three;
  const canvas = $("#threeCanvas");
  const rect = canvas.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  t.raycaster.setFromCamera(mouse, t.camera);
  const hits = t.raycaster.intersectObjects(t.pickables, false);
  if (hits.length === 0) return;
  const ud = hits[0].object.userData;
  if (ud.type === "room") openRoomModal(ud.roomId);
  else if (ud.type === "storage") openRoomModal(ud.roomId, ud.storageId);
}

// =============================================================================
// 방 편집 모달 (가구 배치 + 바구니/물건 관리)
// =============================================================================
function renderStorageTypeToolbar() {
  const wrap = $("#storageTypeToolbar");
  const emoji = { bookshelf: "📚", drawer: "🗄️", wardrobe: "🧥", shelf: "🗃️" };
  wrap.innerHTML = "";
  Object.entries(state.storageTypes).forEach(([key, info]) => {
    const btn = document.createElement("button");
    btn.className = "btn storage-type-btn";
    btn.dataset.type = key;
    btn.innerHTML = `<span class="emoji">${emoji[key] || "📦"}</span><span>${info.label}</span>`;
    btn.addEventListener("click", () => {
      state.roomModal.placeType = state.roomModal.placeType === key ? null : key;
      $$(".storage-type-btn").forEach((b) => b.classList.toggle("active", b.dataset.type === state.roomModal.placeType));
    });
    wrap.appendChild(btn);
  });
}

function openRoomModal(roomId, focusStorageId) {
  state.roomModal.roomId = roomId;
  state.roomModal.placeType = null;
  state.roomModal.selectedStorageId = focusStorageId || null;
  state.roomModal.openBasketIds = new Set();
  $$(".storage-type-btn").forEach((b) => b.classList.remove("active"));
  $("#roomModal").classList.remove("hidden");
  renderRoomModal();
}
function reopenRoomModal() {
  if (state.roomModal.roomId) renderRoomModal();
}
function closeRoomModal() {
  $("#roomModal").classList.add("hidden");
  state.roomModal.roomId = null;
  rebuildThreeScene();
}

function currentRoom() {
  if (!state.house || !state.roomModal.roomId) return null;
  return state.house.rooms[state.roomModal.roomId] || null;
}

function renderRoomModal() {
  const room = currentRoom();
  if (!room) { closeRoomModal(); return; }
  $("#roomNameInput").value = room.name;
  $("#roomHeightInput").value = room.height;
  drawRoomTopdown(room);
  renderStorageDetail(room);
}

function drawRoomTopdown(room) {
  const canvas = $("#roomTopdownCanvas");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const bbox = roomBBox(room.polygon);
  const pad = 30;
  const w = bbox.maxX - bbox.minX || 1, h = bbox.maxY - bbox.minY || 1;
  const scale = Math.min((canvas.width - pad * 2) / w, (canvas.height - pad * 2) / h);
  const toXY = ([x, y]) => [pad + (x - bbox.minX) * scale, pad + (y - bbox.minY) * scale];

  ctx.beginPath();
  const pts = room.polygon.map(toXY);
  ctx.moveTo(pts[0][0], pts[0][1]);
  pts.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.closePath();
  ctx.fillStyle = "#efe6d3";
  ctx.fill();
  ctx.strokeStyle = "#b5652c";
  ctx.lineWidth = 2;
  ctx.stroke();

  const emoji = { bookshelf: "📚", drawer: "🗄️", wardrobe: "🧥", shelf: "🗃️" };
  Object.values(room.storages).forEach((storage) => {
    const [cx, cy] = [pad + storage.x * (canvas.width - pad * 2), pad + storage.y * (canvas.height - pad * 2)];
    const selected = storage.id === state.roomModal.selectedStorageId;
    ctx.beginPath();
    ctx.arc(cx, cy, selected ? 20 : 16, 0, Math.PI * 2);
    ctx.fillStyle = selected ? "#fff2df" : "#ffffff";
    ctx.fill();
    ctx.lineWidth = selected ? 3 : 2;
    ctx.strokeStyle = (state.storageTypes[storage.type] || {}).color || "#999";
    ctx.stroke();
    ctx.font = "18px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji[storage.type] || "📦", cx, cy + 1);
    storage._canvasPos = [cx, cy];
  });

  canvas.onclick = (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (canvas.width / rect.width);
    const cy = (e.clientY - rect.top) * (canvas.height / rect.height);

    // 기존 가구 클릭 판정 (선택)
    for (const storage of Object.values(room.storages)) {
      const [sx, sy] = storage._canvasPos || [-999, -999];
      if (Math.hypot(sx - cx, sy - cy) < 20) {
        state.roomModal.selectedStorageId = storage.id;
        renderRoomModal();
        return;
      }
    }
    // 새 가구 배치
    if (state.roomModal.placeType) {
      const lx = (cx - pad) / (canvas.width - pad * 2);
      const ly = (cy - pad) / (canvas.height - pad * 2);
      if (lx < 0 || lx > 1 || ly < 0 || ly > 1) return;
      placeStorage(room.id, state.roomModal.placeType, lx, ly);
    }
  };
}

async function placeStorage(roomId, type, x, y) {
  const info = state.storageTypes[type];
  const { id } = await api("POST", `/api/rooms/${roomId}/storages`, fd({ type, name: info.label, x, y }));
  state.roomModal.selectedStorageId = id;
  state.roomModal.placeType = null;
  $$(".storage-type-btn").forEach((b) => b.classList.remove("active"));
  await loadHouse(state.house.id);
  state.roomModal.roomId = roomId;
  renderRoomModal();
}

function renderStorageDetail(room) {
  const col = $("#storageDetailCol");
  const storages = Object.values(room.storages);
  const emoji = { bookshelf: "📚", drawer: "🗄️", wardrobe: "🧥", shelf: "🗃️" };

  let html = '<div class="storage-list">';
  if (storages.length === 0) {
    html += '<p class="hint">아직 배치된 가구가 없어요. 왼쪽에서 종류를 고르고 방 그림을 클릭해보세요.</p>';
  }
  storages.forEach((s) => {
    const itemCount = Object.values(s.baskets).reduce((n, b) => n + Object.keys(b.items).length, 0);
    html += `<div class="storage-row ${s.id === state.roomModal.selectedStorageId ? "selected" : ""}" data-id="${s.id}">
      <span class="emoji">${emoji[s.type] || "📦"}</span>
      <span class="name">${escapeHtml(s.name)}</span>
      <span class="basket-count">바구니 ${Object.keys(s.baskets).length} · 물건 ${itemCount}</span>
    </div>`;
  });
  html += "</div>";
  html += '<div id="storageDetailCard"></div>';
  col.innerHTML = html;

  col.querySelectorAll(".storage-row").forEach((row) => {
    row.addEventListener("click", () => {
      state.roomModal.selectedStorageId = row.dataset.id;
      renderRoomModal();
    });
  });

  const storage = storages.find((s) => s.id === state.roomModal.selectedStorageId);
  const card = $("#storageDetailCard");
  if (!storage) return;

  card.innerHTML = `
    <div class="detail-card">
      <h3>${emoji[storage.type] || "📦"}
        <input type="text" class="storage-name-input" value="${escapeHtml(storage.name)}" style="flex:1;padding:4px 6px;border:1px solid var(--line);border-radius:6px;">
        <button class="btn small danger" data-act="del-storage">삭제</button>
      </h3>
      <div id="basketList"></div>
      <div class="add-form">
        <input type="text" id="newBasketName" placeholder="새 바구니 이름 (예: 1번 칸, 파란 바구니)">
        <button class="btn small primary" id="addBasketBtn">바구니 추가</button>
      </div>
    </div>`;

  card.querySelector(".storage-name-input").addEventListener("change", async (e) => {
    await api("PUT", `/api/storages/${storage.id}`, fd({ name: e.target.value }));
    await loadHouse(state.house.id);
    reopenRoomModal();
  });
  card.querySelector('[data-act="del-storage"]').addEventListener("click", async () => {
    if (!confirm(`"${storage.name}" 가구를 삭제할까요? 안의 바구니/물건도 함께 삭제됩니다.`)) return;
    await api("DELETE", `/api/storages/${storage.id}`);
    state.roomModal.selectedStorageId = null;
    await loadHouse(state.house.id);
    reopenRoomModal();
  });
  card.querySelector("#addBasketBtn").addEventListener("click", async () => {
    const input = $("#newBasketName");
    const name = input.value.trim();
    if (!name) return;
    await api("POST", `/api/storages/${storage.id}/baskets`, fd({ name }));
    await loadHouse(state.house.id);
    reopenRoomModal();
  });

  renderBasketList(storage);
}

function renderBasketList(storage) {
  const wrap = $("#basketList");
  const baskets = Object.values(storage.baskets);
  wrap.innerHTML = "";
  baskets.forEach((basket) => {
    const open = state.roomModal.openBasketIds.has(basket.id);
    const block = document.createElement("div");
    block.className = "basket-block";
    block.innerHTML = `
      <div class="basket-head">
        <span class="name">🧺 ${escapeHtml(basket.name)}</span>
        <span class="hint">${Object.keys(basket.items).length}개</span>
        <button class="btn small ghost" data-act="rename">이름변경</button>
        <button class="btn small danger" data-act="del">삭제</button>
      </div>
      <div class="basket-body ${open ? "open" : ""}"></div>`;
    block.querySelector(".basket-head").addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      if (state.roomModal.openBasketIds.has(basket.id)) state.roomModal.openBasketIds.delete(basket.id);
      else state.roomModal.openBasketIds.add(basket.id);
      renderBasketList(storage);
    });
    block.querySelector('[data-act="rename"]').addEventListener("click", async () => {
      const name = prompt("바구니 이름", basket.name);
      if (name === null) return;
      await api("PUT", `/api/baskets/${basket.id}`, fd({ name }));
      await loadHouse(state.house.id);
      reopenRoomModal();
    });
    block.querySelector('[data-act="del"]').addEventListener("click", async () => {
      if (!confirm(`"${basket.name}" 바구니를 삭제할까요? 안의 물건 정보도 함께 삭제됩니다.`)) return;
      await api("DELETE", `/api/baskets/${basket.id}`);
      await loadHouse(state.house.id);
      reopenRoomModal();
    });
    wrap.appendChild(block);
    if (open) renderBasketBody(block.querySelector(".basket-body"), basket);
  });
}

function renderBasketBody(bodyEl, basket) {
  const items = Object.values(basket.items);
  let html = "";
  items.forEach((item) => {
    html += `<div class="item-row" data-id="${item.id}">
      <span class="name">${escapeHtml(item.name)}</span>
      <span class="qty">x${item.qty}</span>
      <span class="memo">${escapeHtml(item.memo || "")}</span>
      <span class="actions">
        <button class="btn small ghost" data-act="edit">수정</button>
        <button class="btn small danger" data-act="del">삭제</button>
      </span>
    </div>`;
  });
  html += `<div class="add-form">
      <input type="text" class="new-item-name" placeholder="물건 이름 (예: 여권)">
      <input type="number" class="new-item-qty" value="1" min="1">
      <input type="text" class="new-item-memo" placeholder="메모(선택)">
      <button class="btn small primary" data-act="add-item">추가</button>
    </div>`;
  bodyEl.innerHTML = html;

  bodyEl.querySelectorAll(".item-row").forEach((row) => {
    const item = items.find((i) => i.id === row.dataset.id);
    row.querySelector('[data-act="del"]').addEventListener("click", async () => {
      await api("DELETE", `/api/items/${item.id}`);
      await loadHouse(state.house.id);
      reopenRoomModal();
    });
    row.querySelector('[data-act="edit"]').addEventListener("click", () => {
      row.outerHTML = `<div class="item-edit-form" data-id="${item.id}">
        <input type="text" class="name-input" value="${escapeHtml(item.name)}">
        <input type="number" class="qty-input" value="${item.qty}" min="1">
        <input type="text" class="memo-input" value="${escapeHtml(item.memo || "")}" placeholder="메모">
        <button class="btn small primary" data-act="save">저장</button>
      </div>`;
      bodyEl.querySelector(`.item-edit-form[data-id="${item.id}"] [data-act="save"]`).addEventListener("click", async () => {
        const form = bodyEl.querySelector(`.item-edit-form[data-id="${item.id}"]`);
        await api("PUT", `/api/items/${item.id}`, fd({
          name: form.querySelector(".name-input").value,
          qty: form.querySelector(".qty-input").value,
          memo: form.querySelector(".memo-input").value,
        }));
        await loadHouse(state.house.id);
        reopenRoomModal();
      });
    });
  });

  bodyEl.querySelector('[data-act="add-item"]').addEventListener("click", async () => {
    const name = bodyEl.querySelector(".new-item-name").value.trim();
    if (!name) return;
    const qty = bodyEl.querySelector(".new-item-qty").value || 1;
    const memo = bodyEl.querySelector(".new-item-memo").value;
    await api("POST", `/api/baskets/${basket.id}/items`, fd({ name, qty, memo }));
    await loadHouse(state.house.id);
    reopenRoomModal();
  });
}

// =============================================================================
// 검색
// =============================================================================
async function runSearch(q) {
  if (!state.house) return;
  const { results } = await api("GET", `/api/houses/${state.house.id}/search?q=${encodeURIComponent(q)}`);
  const box = $("#searchResults");
  box.classList.remove("hidden");
  if (results.length === 0) {
    box.innerHTML = '<div class="result-empty">검색 결과가 없어요.</div>';
    return;
  }
  box.innerHTML = "";
  results.forEach((r) => {
    const div = document.createElement("div");
    div.className = "result-item";
    div.innerHTML = `
      <div class="result-name">${escapeHtml(r.item.name)} <span class="hint">x${r.item.qty}</span></div>
      <div class="result-path">${escapeHtml(r.room.name)} › ${escapeHtml(r.storage.name)} › ${escapeHtml(r.basket.name)}</div>`;
    div.addEventListener("click", () => {
      box.classList.add("hidden");
      $("#searchInput").value = "";
      switchTab("view3d");
      openRoomModal(r.room.id, r.storage.id);
      state.roomModal.openBasketIds.add(r.basket.id);
      renderRoomModal();
    });
    box.appendChild(div);
  });
}

init();
