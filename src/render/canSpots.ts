import type { Can, PlayerId, Station } from '@/src/sim'
import { canGroupPlaces, groupOffset } from './deliveryViews'
import { worldToScreen, type ScreenPoint } from './iso'
import type { StationOffset } from './machineGauges'
import { slotSpot } from './scene'

/**
 * Where each can stands on screen (the middle of its bottom, in world pixels), for the labels and
 * arrows over them: in a player's hands, or in a station's slot, moving with the station (`offsets`).
 * One whose player or station isn't there has no place.
 */
export function canSpots(
  cans: readonly Can[],
  offsets: ReadonlyMap<string, StationOffset>,
  hands: (id: PlayerId) => ScreenPoint | undefined,
  stations: ReadonlyMap<string, Station>
): Map<string, ScreenPoint> {
  const spots = new Map<string, ScreenPoint>()
  const places = canGroupPlaces(cans)
  for (const { id, location } of cans) {
    const place = places.get(id) ?? { index: 0, count: 1 }
    if (location.kind === 'player') {
      const at = hands(location.playerId)
      if (!at) continue
      const { dx, dy } = groupOffset(place, true)
      spots.set(id, { x: at.x + dx, y: at.y + dy })
      continue
    }
    const station = stations.get(location.stationId)
    if (!station) continue
    const spot = slotSpot(station, location.slot)
    const at = worldToScreen(spot.x, spot.y, spot.z)
    const moved = offsets.get(location.stationId)
    const { dx } = groupOffset(place, false)
    spots.set(id, { x: at.x + (moved?.dx ?? 0) + dx, y: at.y + (moved?.dy ?? 0) })
  }
  return spots
}
