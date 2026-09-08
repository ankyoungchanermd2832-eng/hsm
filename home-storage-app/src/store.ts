import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Basket, House, Item, Room, RoomKind, SearchResult, StorageType, StorageUnit } from './types'
import { UNIT_SIZE_DEFAULT, UNIT_SIZE_MAX, UNIT_SIZE_MIN } from './types'
import { makeId } from './utils/id'

function clampSize(width: number, height: number) {
  return {
    width: Math.max(UNIT_SIZE_MIN.width, Math.min(UNIT_SIZE_MAX.width, width)),
    height: Math.max(UNIT_SIZE_MIN.height, Math.min(UNIT_SIZE_MAX.height, height)),
  }
}

interface HouseState {
  house: House
  setFloorPlanImage: (dataUrl: string | null) => void

  addRoom: (room: Omit<Room, 'id' | 'storageUnits'>) => string
  updateRoom: (roomId: string, patch: Partial<Omit<Room, 'id' | 'storageUnits'>>) => void
  deleteRoom: (roomId: string) => void

  addStorageUnit: (
    roomId: string,
    unit: { type: StorageType; name: string; x: number; y: number; designId?: string },
  ) => string
  moveStorageUnit: (roomId: string, unitId: string, x: number, y: number) => void
  resizeStorageUnit: (roomId: string, unitId: string, width: number, height: number) => void
  renameStorageUnit: (roomId: string, unitId: string, name: string) => void
  deleteStorageUnit: (roomId: string, unitId: string) => void

  addBasket: (roomId: string, unitId: string, name: string) => string
  renameBasket: (roomId: string, unitId: string, basketId: string, name: string) => void
  deleteBasket: (roomId: string, unitId: string, basketId: string) => void

  addItem: (
    roomId: string,
    unitId: string,
    basketId: string,
    item: { name: string; icon: string; memo?: string; quantity?: number },
  ) => string
  updateItem: (
    roomId: string,
    unitId: string,
    basketId: string,
    itemId: string,
    patch: Partial<Omit<Item, 'id'>>,
  ) => void
  deleteItem: (roomId: string, unitId: string, basketId: string, itemId: string) => void

  search: (query: string) => SearchResult[]
  resetHouse: () => void
}

const emptyHouse: House = {
  floorPlanImage: null,
  rooms: [],
}

export const useHouseStore = create<HouseState>()(
  persist(
    (set, get) => ({
      house: emptyHouse,

      setFloorPlanImage: (dataUrl) =>
        set((s) => ({ house: { ...s.house, floorPlanImage: dataUrl } })),

      addRoom: (room) => {
        const id = makeId()
        set((s) => ({
          house: {
            ...s.house,
            rooms: [...s.house.rooms, { ...room, id, storageUnits: [] }],
          },
        }))
        return id
      },

      updateRoom: (roomId, patch) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
          },
        })),

      deleteRoom: (roomId) =>
        set((s) => ({
          house: { ...s.house, rooms: s.house.rooms.filter((r) => r.id !== roomId) },
        })),

      addStorageUnit: (roomId, unit) => {
        const id = makeId()
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: [
                      ...r.storageUnits,
                      { ...UNIT_SIZE_DEFAULT, ...unit, id, baskets: [] } as StorageUnit,
                    ],
                  }
                : r,
            ),
          },
        }))
        return id
      },

      moveStorageUnit: (roomId, unitId, x, y) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId ? { ...u, x, y } : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      resizeStorageUnit: (roomId, unitId, width, height) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId ? { ...u, ...clampSize(width, height) } : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      renameStorageUnit: (roomId, unitId, name) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId ? { ...u, name } : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      deleteStorageUnit: (roomId, unitId) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? { ...r, storageUnits: r.storageUnits.filter((u) => u.id !== unitId) }
                : r,
            ),
          },
        })),

      addBasket: (roomId, unitId, name) => {
        const id = makeId()
        const basket: Basket = { id, name, items: [] }
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId ? { ...u, baskets: [...u.baskets, basket] } : u,
                    ),
                  }
                : r,
            ),
          },
        }))
        return id
      },

      renameBasket: (roomId, unitId, basketId, name) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId
                        ? {
                            ...u,
                            baskets: u.baskets.map((b) =>
                              b.id === basketId ? { ...b, name } : b,
                            ),
                          }
                        : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      deleteBasket: (roomId, unitId, basketId) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId
                        ? { ...u, baskets: u.baskets.filter((b) => b.id !== basketId) }
                        : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      addItem: (roomId, unitId, basketId, item) => {
        const id = makeId()
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId
                        ? {
                            ...u,
                            baskets: u.baskets.map((b) =>
                              b.id === basketId
                                ? { ...b, items: [...b.items, { ...item, id }] }
                                : b,
                            ),
                          }
                        : u,
                    ),
                  }
                : r,
            ),
          },
        }))
        return id
      },

      updateItem: (roomId, unitId, basketId, itemId, patch) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId
                        ? {
                            ...u,
                            baskets: u.baskets.map((b) =>
                              b.id === basketId
                                ? {
                                    ...b,
                                    items: b.items.map((it) =>
                                      it.id === itemId ? { ...it, ...patch } : it,
                                    ),
                                  }
                                : b,
                            ),
                          }
                        : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      deleteItem: (roomId, unitId, basketId, itemId) =>
        set((s) => ({
          house: {
            ...s.house,
            rooms: s.house.rooms.map((r) =>
              r.id === roomId
                ? {
                    ...r,
                    storageUnits: r.storageUnits.map((u) =>
                      u.id === unitId
                        ? {
                            ...u,
                            baskets: u.baskets.map((b) =>
                              b.id === basketId
                                ? { ...b, items: b.items.filter((it) => it.id !== itemId) }
                                : b,
                            ),
                          }
                        : u,
                    ),
                  }
                : r,
            ),
          },
        })),

      search: (query) => {
        const q = query.trim().toLowerCase()
        if (!q) return []
        const results: SearchResult[] = []
        for (const room of get().house.rooms) {
          for (const unit of room.storageUnits) {
            for (const basket of unit.baskets) {
              for (const item of basket.items) {
                if (item.name.toLowerCase().includes(q)) {
                  results.push({ item, basket, storageUnit: unit, room })
                }
              }
            }
          }
        }
        return results
      },

      resetHouse: () => set({ house: emptyHouse }),
    }),
    { name: 'home-storage-app' },
  ),
)

export const DEFAULT_ROOM_KIND_ORDER: RoomKind[] = [
  'living',
  'kitchen',
  'bedroom',
  'bathroom',
  'entrance',
  'other',
]
