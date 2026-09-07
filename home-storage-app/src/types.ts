// 수납공간 종류
export type StorageType =
  | 'bookshelf' // 책장
  | 'drawer' // 서랍장
  | 'wardrobe' // 장롱
  | 'shelf' // 선반
  | 'kitchenCabinet' // 싱크대(부엌 수납장)

export const STORAGE_TYPE_LABEL: Record<StorageType, string> = {
  bookshelf: '책장',
  drawer: '서랍장',
  wardrobe: '장롱',
  shelf: '선반',
  kitchenCabinet: '싱크대',
}

export const STORAGE_TYPE_ICON: Record<StorageType, string> = {
  bookshelf: '📚',
  drawer: '🗄️',
  wardrobe: '🚪',
  shelf: '🗃️',
  kitchenCabinet: '🍽️',
}

export type RoomKind =
  | 'living' // 거실
  | 'kitchen' // 주방
  | 'bedroom' // 침실
  | 'bathroom' // 욕실
  | 'entrance' // 현관
  | 'other' // 기타

export const ROOM_KIND_LABEL: Record<RoomKind, string> = {
  living: '거실',
  kitchen: '주방',
  bedroom: '침실',
  bathroom: '욕실',
  entrance: '현관',
  other: '기타',
}

// 바구니 안에 든 물건
export interface Item {
  id: string
  name: string
  icon: string // 이모지 아이콘
  memo?: string
  quantity?: number
}

// 수납공간 안에 진열된 바구니
export interface Basket {
  id: string
  name: string
  items: Item[]
}

// 싱크대(주방 수납장) 디자인 프리셋 참조
export interface CabinetDesign {
  id: string
  name: string
  doorColor: string
  frameColor: string
  handleColor: string
  hasUpper: boolean
  countertopColor: string
}

// 방 안에 배치된 하나의 수납가구
export interface StorageUnit {
  id: string
  type: StorageType
  name: string
  // 방(캔버스) 내부 상대 좌표 (0~100 %)
  x: number
  y: number
  width: number
  designId?: string // kitchenCabinet 인 경우 CabinetDesign 참조
  baskets: Basket[]
}

// 도면 위에 그려진 방 영역
export interface Room {
  id: string
  name: string
  kind: RoomKind
  // 도면 이미지 위 상대 좌표 (0~100 %)
  x: number
  y: number
  width: number
  height: number
  storageUnits: StorageUnit[]
}

export interface House {
  floorPlanImage: string | null
  rooms: Room[]
}

export interface SearchResult {
  item: Item
  basket: Basket
  storageUnit: StorageUnit
  room: Room
}
