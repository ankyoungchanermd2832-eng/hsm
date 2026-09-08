import { useRef, useState } from 'react'
import { useHouseStore } from '../store'
import { ROOM_KIND_LABEL, type Room, type RoomKind } from '../types'
import { stylizeFloorPlanImage } from '../utils/floorPlanStyle'
import './FloorPlanBoard.css'

interface DrawRect {
  x: number
  y: number
  width: number
  height: number
}

const ROOM_KIND_COLOR: Record<RoomKind, string> = {
  living: '#ec9a3c',
  kitchen: '#3ca0ec',
  bedroom: '#a06bec',
  bathroom: '#3cc6ec',
  entrance: '#7a8a99',
  other: '#8f8f8f',
}

interface FloorPlanBoardProps {
  onOpenRoom: (roomId: string) => void
}

export function FloorPlanBoard({ onOpenRoom }: FloorPlanBoardProps) {
  const { house, setFloorPlanImage, addRoom, deleteRoom } = useHouseStore()
  const boardRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [drawMode, setDrawMode] = useState(false)
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [draftRect, setDraftRect] = useState<DrawRect | null>(null)
  const [pendingRect, setPendingRect] = useState<DrawRect | null>(null)
  const [newRoomName, setNewRoomName] = useState('')
  const [newRoomKind, setNewRoomKind] = useState<RoomKind>('living')
  const [processingImage, setProcessingImage] = useState(false)

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProcessingImage(true)
    try {
      const stylized = await stylizeFloorPlanImage(file)
      setFloorPlanImage(stylized)
    } catch (err) {
      console.error('도면 이미지를 다듬는 데 실패해서 원본 사진을 사용해요.', err)
      const reader = new FileReader()
      reader.onload = () => setFloorPlanImage(reader.result as string)
      reader.readAsDataURL(file)
    } finally {
      setProcessingImage(false)
    }
  }

  function relativePos(clientX: number, clientY: number) {
    const rect = boardRef.current!.getBoundingClientRect()
    const x = ((clientX - rect.left) / rect.width) * 100
    const y = ((clientY - rect.top) / rect.height) * 100
    return { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) }
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (!drawMode) return
    const pos = relativePos(e.clientX, e.clientY)
    setDragStart(pos)
    setDraftRect({ x: pos.x, y: pos.y, width: 0, height: 0 })
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!drawMode || !dragStart) return
    const pos = relativePos(e.clientX, e.clientY)
    const x = Math.min(dragStart.x, pos.x)
    const y = Math.min(dragStart.y, pos.y)
    const width = Math.abs(pos.x - dragStart.x)
    const height = Math.abs(pos.y - dragStart.y)
    setDraftRect({ x, y, width, height })
  }

  function handlePointerUp() {
    if (!drawMode || !draftRect) return
    setDragStart(null)
    if (draftRect.width > 3 && draftRect.height > 3) {
      setPendingRect(draftRect)
      setNewRoomName('')
      setNewRoomKind('living')
    }
    setDraftRect(null)
  }

  function confirmNewRoom() {
    if (!pendingRect || !newRoomName.trim()) return
    addRoom({ name: newRoomName.trim(), kind: newRoomKind, ...pendingRect })
    setPendingRect(null)
    setDrawMode(false)
  }

  return (
    <div className="floorplan-panel">
      <div className="floorplan-toolbar">
        <button className="btn" onClick={() => fileInputRef.current?.click()} disabled={processingImage}>
          {processingImage ? '✨ 도면을 다듬는 중…' : '🖼️ 도면 사진 업로드'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={handleFileChange}
        />
        <button
          className={`btn ${drawMode ? 'btn-active' : ''}`}
          onClick={() => setDrawMode((v) => !v)}
          disabled={!house.floorPlanImage || processingImage}
        >
          {drawMode ? '✏️ 방 그리는 중… (드래그해서 영역 지정)' : '➕ 방 추가하기'}
        </button>
      </div>

      {processingImage && (
        <div className="floorplan-empty">
          <p>✨ 도면 사진을 더 깔끔하게 다듬고 있어요…</p>
          <p className="hint">원래 벽 구조와 형태는 그대로 유지하면서 색과 잡음만 정리해요.</p>
        </div>
      )}

      {!processingImage && !house.floorPlanImage && (
        <div className="floorplan-empty">
          <p>먼저 우리집 도면 사진을 업로드해주세요.</p>
          <p className="hint">업로드하면 자동으로 깔끔한 청사진 스타일로 다듬어서 보여드려요.</p>
        </div>
      )}

      {!processingImage && house.floorPlanImage && (
        <div
          className={`floorplan-board ${drawMode ? 'drawing' : ''}`}
          ref={boardRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <img src={house.floorPlanImage} alt="집 도면" className="floorplan-image" draggable={false} />

          {house.rooms.map((room) => (
            <RoomBox key={room.id} room={room} onOpen={() => !drawMode && onOpenRoom(room.id)} onDelete={() => deleteRoom(room.id)} />
          ))}

          {draftRect && (
            <div
              className="room-draft"
              style={{
                left: `${draftRect.x}%`,
                top: `${draftRect.y}%`,
                width: `${draftRect.width}%`,
                height: `${draftRect.height}%`,
              }}
            />
          )}
        </div>
      )}

      {pendingRect && (
        <div className="modal-backdrop" onClick={() => setPendingRect(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>새 방 등록</h3>
            <label className="field">
              <span>방 이름</span>
              <input
                autoFocus
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="예: 안방, 주방, 거실"
                onKeyDown={(e) => e.key === 'Enter' && confirmNewRoom()}
              />
            </label>
            <label className="field">
              <span>방 종류</span>
              <select value={newRoomKind} onChange={(e) => setNewRoomKind(e.target.value as RoomKind)}>
                {Object.entries(ROOM_KIND_LABEL).map(([kind, label]) => (
                  <option key={kind} value={kind}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <button className="btn" onClick={() => setPendingRect(null)}>
                취소
              </button>
              <button className="btn btn-primary" onClick={confirmNewRoom} disabled={!newRoomName.trim()}>
                등록
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function RoomBox({ room, onOpen, onDelete }: { room: Room; onOpen: () => void; onDelete: () => void }) {
  return (
    <div
      className="room-box"
      style={{
        left: `${room.x}%`,
        top: `${room.y}%`,
        width: `${room.width}%`,
        height: `${room.height}%`,
        borderColor: ROOM_KIND_COLOR[room.kind],
      }}
      onClick={onOpen}
    >
      <span className="room-box-label" style={{ background: ROOM_KIND_COLOR[room.kind] }}>
        {room.name}
        <em>({room.storageUnits.length})</em>
      </span>
      <button
        className="room-box-delete"
        onClick={(e) => {
          e.stopPropagation()
          if (confirm(`'${room.name}' 방을 삭제할까요? 안의 수납공간 정보도 함께 삭제됩니다.`)) onDelete()
        }}
        title="방 삭제"
      >
        ✕
      </button>
    </div>
  )
}
