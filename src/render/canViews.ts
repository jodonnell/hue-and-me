import { Sprite, type Container } from 'pixi.js'
import type { Can, PlayerId, Station } from '@/src/sim'
import { canKey, type ArtKey } from './artKeys'
import { canGroupPlaces, groupOffset } from './deliveryViews'
import { slotCanDepth } from './depth'
import { worldToScreen } from './iso'
import type { StationOffset } from './machineGauges'
import { slotSpot, slotTier } from './scene'

/*
 * The cans in the store, one sprite each, drawn from sim state each frame: in a player's hands or
 * in a station's slot, ranked in depth right after whatever holds them.
 */

/** A station's sprites in the store (see `gameView.ts`). */
export interface StationView {
  station: Station
  sprite: Sprite
  /** Drawn over the station's cans (a storage shelf's top board and front posts), if any. */
  front: Sprite | null
  /** A tall shelf's upper board (between its lower and upper cans), if it has one. */
  middle: Sprite | null
  base: { x: number; y: number }
}

/** A player's body and where the can they carry goes, for the cans in their hands. */
export interface CanHolder {
  body: Container
  /** Where a carried can goes, and whether behind the body (facing away) or in front. */
  carryOffset: { dx: number; dy: number; behind: boolean }
}

export interface CanViews {
  /**
   * One sprite per can, drawn right after whatever holds it: depth ranks are whole numbers, so
   * +-0.25 (in hands) and +0.5 (in a slot) slot cans in without disturbing anything else.
   */
  update(
    list: readonly Can[],
    offsets: ReadonlyMap<string, StationOffset>,
    holders: {
      player(id: PlayerId): CanHolder | undefined
      station(id: string): StationView | undefined
    }
  ): void
  /** The can's sprite, if it's drawn. */
  sprite(id: string): Sprite | undefined
  destroy(): void
}

/** `setFrame` puts an art frame on a sprite (its texture and anchor). */
export function createCanViews(
  layer: Container,
  setFrame: (sprite: Sprite, key: ArtKey) => void
): CanViews {
  const cans = new Map<string, { sprite: Sprite; key: ArtKey }>()
  return {
    update(list, offsets, holders) {
      const seen = new Set<string>()
      const places = canGroupPlaces(list)
      for (const can of list) {
        const place = places.get(can.id) ?? { index: 0, count: 1 }
        seen.add(can.id)
        const key = canKey(can)
        let entry = cans.get(can.id)
        if (!entry) {
          entry = { sprite: new Sprite(), key }
          layer.addChild(entry.sprite)
          cans.set(can.id, entry)
          setFrame(entry.sprite, key)
        } else if (entry.key !== key) {
          entry.key = key
          setFrame(entry.sprite, key)
        }
        const { sprite } = entry
        sprite.scale.set(1) // a bounce (see effectViews) squashes it for a moment
        const loc = can.location
        if (loc.kind === 'player') {
          const holder = holders.player(loc.playerId)
          sprite.visible = holder?.body.visible ?? false
          if (!holder) continue
          const hold = holder.carryOffset
          const stack = groupOffset(place, true)
          sprite.position.set(
            holder.body.x + hold.dx + stack.dx,
            holder.body.y + hold.dy + stack.dy
          )
          sprite.zIndex = holder.body.zIndex + (hold.behind ? -0.25 : 0.25) + place.index * 0.001
        } else {
          const holder = holders.station(loc.stationId)
          sprite.visible = holder !== undefined
          if (!holder) continue
          const spot = slotSpot(holder.station, loc.slot)
          const p = worldToScreen(spot.x, spot.y, spot.z)
          const offset = offsets.get(loc.stationId)
          const spread = groupOffset(place, false)
          sprite.position.set(p.x + (offset?.dx ?? 0) + spread.dx, p.y + (offset?.dy ?? 0))
          sprite.zIndex = slotCanDepth(
            holder.sprite.zIndex,
            loc.slot,
            place.index,
            slotTier(holder.station, loc.slot)
          )
        }
      }
      for (const [id, entry] of cans) {
        if (seen.has(id)) continue
        entry.sprite.destroy()
        cans.delete(id)
      }
    },
    sprite(id) {
      return cans.get(id)?.sprite
    },
    destroy() {
      for (const entry of cans.values()) entry.sprite.destroy()
      cans.clear()
    },
  }
}
