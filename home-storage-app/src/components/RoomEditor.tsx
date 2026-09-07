import { useRef, useState } from 'react'
import { useHouseStore } from '../store'
import {
  ROOM_KIND_LABEL,
  STORAGE_TYPE_ICON,
  STORAGE_TYPE_LABEL,
  type Room,
  type StorageType,
  type StorageUnit,
} from '../types'
import { IsoCube } from './IsoCube'
import { getCabinetDesign } from '../cabinetDesigns'
import { CabinetGallery } from './CabinetGallery'
import { StorageDetail } from './StorageDetail'
import './RoomEditor.css'

const PALETTE: StorageType[] = ['bookshelf', 'drawer', 'wardrobe', 'shelf']
const TYPE_COLOR: Record<StorageType, string> = {
  bookshelf: '#c98a4b',
  drawer: '#7a8fa6',
  wardrobe: '#8a6bb0',
  shelf: '#5aa06a',
  kitchenCabinet: '#c9a06b',
}

interface RoomEditorProps {
  room: Room
  onClose: () => void
  focusUnitId?: string | null
}

export function RoomEditor({ room, onClose, focusUnitId }: RoomEditorProps) {
  const { addStorageUnit, moveStorageUnit, deleteStorageUnit, updateRoom } = useHouseStore()
  const floorRef = useRef<HTMLDivElement>(null)

  const [placingType, setPlacingType] = useState<StorageType | null>(null)
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(focusUnitId ?? null)
  const [showCabinetGallery, setShowCabinetGallery] = useState(false)
  const draggingRef = useRef<{ unitId: string } | null>(null)

  const selectedUnit = room.storageUnits.find((u) => u.id === selectedUnitId) ?? null

  function relativePos(clientX: number, clientY: number) {
    const rect = floorRef.current!.getBoundingClientRect()
    const x = ((clientX - rect.left) / rect.width) * 100
    const y = ((clientY - rect.top) / rect.height) * 100
    return { x: Math.max(2, Math.min(96, x)), y: Math.max(2, Math.min(90, y)) }
  }

  function handleFloorClick(e: React.MouseEvent) {
    if (!placingType) return
    const pos = relativePos(e.clientX, e.clientY)
    const count = room.storageUnits.filter((u) => u.type === placingType).length
    addStorageUnit(room.id, {
      type: placingType,
      name: `${STORAGE_TYPE_LABEL[placingType]}${count > 0 ? ` ${count + 1}` : ''}`,
      x: pos.x,
      y: pos.y,
    })
    setPlacingType(null)
  }

  function handleUnitPointerDown(e: React.PointerEvent, unitId: string) {
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    draggingRef.current = { unitId }
  }

  function handleFloorPointerMove(e: React.PointerEvent) {
    const dragging = draggingRef.current
    if (!dragging) return
    const pos = relativePos(e.clientX, e.clientY)
    moveStorageUnit(room.id, dragging.unitId, pos.x, pos.y)
  }

  function handleFloorPointerUp() {
    draggingRef.current = null
  }

  function handleUnitClick(e: React.MouseEvent, unitId: string) {
    e.stopPropagation()
    setSelectedUnitId(unitId)
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card room-editor-card" onClick={(e) => e.stopPropagation()}>
        <div className="room-editor-header">
          <div>
            <input
              className="room-title-input"
              value={room.name}
              onChange={(e) => updateRoom(room.id, { name: e.target.value })}
            />
            <span className="room-kind-badge">{ROOM_KIND_LABEL[room.kind]}</span>
          </div>
          <button className="btn" onClick={onClose}>
            닫기 ✕
          </button>
        </div>

        <div className="room-editor-body">
          <aside className="storage-palette">
            <h4>수납가구 배치하기</h4>
            <p className="hint">아이콘을 누른 뒤 바닥을 클릭하면 배치돼요.</p>
            {PALETTE.map((type) => (
              <button
                key={type}
                className={`palette-btn ${placingType === type ? 'active' : ''}`}
                onClick={() => setPlacingType((t) => (t === type ? null : type))}
              >
                <IsoCube color={TYPE_COLOR[type]} icon={STORAGE_TYPE_ICON[type]} width={36} height={38} />
                <span>{STORAGE_TYPE_LABEL[type]}</span>
              </button>
            ))}

            {room.kind === 'kitchen' && (
              <button className="btn btn-kitchen" onClick={() => setShowCabinetGallery(true)}>
                🍽️ 싱크대 디자인 고르기
              </button>
            )}

            {room.storageUnits.length > 0 && (
              <div className="unit-list">
                <h5>배치된 수납공간 ({room.storageUnits.length})</h5>
                {room.storageUnits.map((u) => (
                  <button key={u.id} className="unit-list-item" onClick={() => setSelectedUnitId(u.id)}>
                    <span>
                      {u.type === 'kitchenCabinet' ? '🍽️' : STORAGE_TYPE_ICON[u.type]} {u.name}
                    </span>
                    <span className="unit-list-count">{u.baskets.reduce((n, b) => n + b.items.length, 0)}개</span>
                  </button>
                ))}
              </div>
            )}
          </aside>

          <div
            className={`room-floor ${placingType ? 'placing' : ''}`}
            ref={floorRef}
            onClick={handleFloorClick}
            onPointerMove={handleFloorPointerMove}
            onPointerUp={handleFloorPointerUp}
            onPointerLeave={handleFloorPointerUp}
          >
            <div className="room-floor-grid" />
            {room.storageUnits.map((u) => (
              <UnitTile
                key={u.id}
                unit={u}
                onPointerDown={(e) => handleUnitPointerDown(e, u.id)}
                onClick={(e) => handleUnitClick(e, u.id)}
                selected={u.id === selectedUnitId}
              />
            ))}
            {placingType && <div className="placing-hint">바닥을 클릭해서 {STORAGE_TYPE_LABEL[placingType]} 배치</div>}
          </div>
        </div>
      </div>

      {showCabinetGallery && (
        <CabinetGallery
          onSelect={(designId) => {
            const count = room.storageUnits.filter((u) => u.type === 'kitchenCabinet').length
            addStorageUnit(room.id, {
              type: 'kitchenCabinet',
              name: `싱크대 ${count + 1}`,
              x: 15 + count * 18,
              y: 55,
              designId,
            })
            setShowCabinetGallery(false)
          }}
          onClose={() => setShowCabinetGallery(false)}
        />
      )}

      {selectedUnit && (
        <StorageDetail
          room={room}
          unit={selectedUnit}
          onClose={() => setSelectedUnitId(null)}
          onDelete={() => {
            deleteStorageUnit(room.id, selectedUnit.id)
            setSelectedUnitId(null)
          }}
        />
      )}
    </div>
  )
}

function UnitTile({
  unit,
  onPointerDown,
  onClick,
  selected,
}: {
  unit: StorageUnit
  onPointerDown: (e: React.PointerEvent) => void
  onClick: (e: React.MouseEvent) => void
  selected: boolean
}) {
  const itemCount = unit.baskets.reduce((n, b) => n + b.items.length, 0)
  const isKitchen = unit.type === 'kitchenCabinet'
  const design = isKitchen ? getCabinetDesign(unit.designId) : null

  return (
    <div
      className={`unit-tile ${selected ? 'selected' : ''}`}
      style={{ left: `${unit.x}%`, top: `${unit.y}%` }}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      <IsoCube
        color={design ? design.doorColor : TYPE_COLOR[unit.type]}
        icon={isKitchen ? '🍽️' : STORAGE_TYPE_ICON[unit.type]}
        width={44}
        height={48}
        hasTopBox={design?.hasUpper}
      />
      <span className="unit-tile-name">{unit.name}</span>
      {itemCount > 0 && <span className="unit-tile-count">{itemCount}</span>}
    </div>
  )
}
