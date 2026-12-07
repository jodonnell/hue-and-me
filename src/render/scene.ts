import { tileAt, type StoreLayout } from '@/src/sim'
import {
  floorKind,
  playerKey,
  stationKey,
  type ArtKey,
  type CharacterLook,
  type CharacterView,
} from './artKeys'
import type { Footprint } from './depth'

/*
 * Pure scene planning: which image goes where for a store layout. The Pixi side (`gameView.ts`)
 * only turns these plans into sprites, so what gets drawn can be unit-tested without WebGL.
 */

/** A floor tile image, drawn under everything else. `x`, `y` is the tile. */
export interface FloorPlan {
  key: ArtKey
  x: number
  y: number
}

/**
 * A solid, depth-sorted object (wall tile, door, station). Its image is anchored at the
 * footprint's north corner (`footprint.minX`, `footprint.minY`).
 */
export interface ObjectPlan {
  id: string
  key: ArtKey
  footprint: Footprint
}

/** Back walls (north row, west column) are drawn tall; the rest are low so the store shows. */
export function isBackWall(x: number, y: number): boolean {
  return x === 0 || y === 0
}

export function planFloor(layout: StoreLayout): FloorPlan[] {
  const result: FloorPlan[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (!tile || (tile.kind !== 'floor' && tile.kind !== 'entrance')) continue
      result.push({
        key: `floor/${floorKind(tile.zone, tile.area, tile.kind === 'entrance')}`,
        x,
        y,
      })
    }
  }
  return result
}

/** Walls, the warehouse door and every station, in no particular order. */
export function planObjects(layout: StoreLayout): ObjectPlan[] {
  const result: ObjectPlan[] = []
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      const footprint = { minX: x, minY: y, maxX: x + 1, maxY: y + 1 }
      if (tile?.kind === 'wall') {
        const key = isBackWall(x, y) ? 'wall/back' : 'wall/front'
        result.push({ id: `wall-${x}-${y}`, key, footprint })
      } else if (tile?.kind === 'warehouseDoor') {
        result.push({ id: `door-${x}-${y}`, key: 'door/warehouse', footprint })
      }
    }
  }
  for (const station of layout.stations) {
    result.push({
      id: `station-${station.id}`,
      key: stationKey(station),
      footprint: {
        minX: station.x,
        minY: station.y,
        maxX: station.x + station.width,
        maxY: station.y + station.height,
      },
    })
  }
  return result
}

/**
 * How to show a character facing world direction (`facingX`, `facingY`): its back when it walks
 * up the screen, and mirrored when it walks left. The art faces down and to the right.
 */
export function playerPose(
  look: CharacterLook,
  facingX: number,
  facingY: number
): { key: ArtKey; view: CharacterView; flip: boolean } {
  const screenX = facingX - facingY
  const screenY = facingX + facingY
  const view: CharacterView = screenY < 0 ? 'back' : 'front'
  return { key: playerKey(look, view), view, flip: screenX < 0 }
}

/** A player's depth footprint, in tiles, from its centre and the collision half size. */
export function playerFootprint(x: number, y: number, halfSizeTiles: number): Footprint {
  return {
    minX: x - halfSizeTiles,
    minY: y - halfSizeTiles,
    maxX: x + halfSizeTiles,
    maxY: y + halfSizeTiles,
  }
}
