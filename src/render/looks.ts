import {
  hasUpperTier,
  type MachineKind,
  type Station,
  type StationType,
  type TileArea,
  type TileZone,
} from '@/src/sim'
import { PALETTE } from './palette'

/*
 * What things in the store look like, by name: the kinds of floor and decoration, what a station is
 * drawn as, and the players' and customers' colours and hair.
 */

/**
 * What a station is drawn as: its machine (an express shaker looks different), else its type; a
 * shelf upgraded to 4 slots is a taller one with a second tier (`tallShelf`, playtest).
 */
export type StationLook = StationType | MachineKind | 'tallShelf'

/** What a station is drawn as (see `StationLook`). */
export function stationLook(
  station: Readonly<Pick<Station, 'type' | 'machine' | 'slots'>>
): StationLook {
  if (station.type === 'shelf' && hasUpperTier({ type: 'shelf', slots: station.slots })) {
    return 'tallShelf'
  }
  return station.machine ?? station.type
}

export type FloorKind =
  'employee' | 'customer' | 'queue' | 'equipment' | 'opening' | 'doorway' | 'entrance'

export function floorKind(zone: TileZone, area: TileArea, entrance: boolean): FloorKind {
  if (entrance) return 'entrance'
  if (area === 'queue') return 'queue'
  if (area === 'equipment') return 'equipment'
  if (area === 'employeeOpening') return 'opening'
  if (area === 'doorway') return 'doorway'
  return zone === 'customer' ? 'customer' : 'employee'
}

/** What hangs on a back wall (see `storeDecor.ts`). */
export type DecorKind =
  | 'storeSign'
  | 'swatchPoster'
  | 'brandPoster'
  | 'primerPoster'
  | 'exteriorPoster'
  | 'hangingPlant'
  | 'lamp'
  | 'window'

/** Which way a wall decoration faces: south (on the north wall) or east (on the west wall). */
export type DecorFace = 'south' | 'east'

/** Whether the front door's sign says open or closed. */
export type DoorSign = 'open' | 'closed'

/** Apron colours; the lobby (1.5) lets each player pick one. */
export type CharacterLook = 'teal' | 'orange'

/** The players, by their apron. */
export const LOOKS: Record<
  CharacterLook,
  { apron: number; skin: number; hair: number; bun: boolean }
> = {
  teal: { apron: PALETTE.teal, skin: 0xf1c6a1, hair: 0x3b2a20, bun: false },
  orange: { apron: PALETTE.orange, skin: 0xc68a63, hair: 0x6b2f1c, bun: true },
}

/**
 * Customer looks: shirt, trousers, skin, hair, and a hair style. Customers wear no apron, so they
 * never pass for staff.
 */
export const CUSTOMER_LOOKS: {
  shirt: number
  trousers: number
  skin: number
  hair: number
  style: 'short' | 'cap' | 'bun' | 'bald'
}[] = [
  { shirt: 0x7c5cbf, trousers: 0x3e3a52, skin: 0xf1c6a1, hair: 0x2b1d14, style: 'short' },
  { shirt: 0xd8504d, trousers: 0x55606e, skin: 0x8d5a3b, hair: 0x1d1612, style: 'cap' },
  { shirt: 0x4f9d5d, trousers: 0x6b4f35, skin: 0xe5b48f, hair: 0xc9892f, style: 'bun' },
  { shirt: 0xe9b949, trousers: 0x2f4a6b, skin: 0xb27a55, hair: 0x3a2a20, style: 'bald' },
  { shirt: 0x4b86c8, trousers: 0x4a4038, skin: 0xf6d2b5, hair: 0x9b4a2a, style: 'short' },
  { shirt: 0xe07fae, trousers: 0x3b4a3f, skin: 0x6f4630, hair: 0x15110e, style: 'bun' },
]
