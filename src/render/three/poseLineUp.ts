import { isSolidTile, tileAt, type StoreLayout } from '@/src/sim'
import { FACES, POSE_NAMES, type Face, type PoseName } from './acting'

/*
 * Every pose, then picking up and putting down, then every other face, side by side on the store's
 * floor, for screenshots (`&poses` in the address). Whatever is added to `POSE_NAMES`, `REACHES` and
 * `FACES` turns up here by itself. Pure, no three.js.
 */

/** The hands following through from a spot (`gestures.ts`): with what was picked up, or without. */
export const REACHES = ['pickUp', 'putDown'] as const
export type ReachName = (typeof REACHES)[number]

export interface Poser {
  /** One of the staff, or a customer. */
  who: 'staff' | 'customer'
  /** Their place among their kind, from 0. */
  index: number
  pose: PoseName
  /** Picking up or putting down, over and over, or `null`. */
  reach: ReachName | null
  /** A face to wear whatever the pose, or `null` for the pose's own. */
  face: Face | null
  /** Tiles. */
  x: number
  y: number
}

const SHOWN: readonly Pick<Poser, 'pose' | 'reach' | 'face'>[] = [
  ...POSE_NAMES.map((pose) => ({ pose, reach: null, face: null })),
  ...REACHES.map((reach) => ({ pose: 'rest' as const, reach, face: null })),
  // (The first face is the one everyone in a pose wears.)
  ...FACES.slice(1).map((face) => ({ pose: 'rest' as const, reach: null, face })),
]

/**
 * Where everyone stands: the staff on their side of the desk and the customers on theirs (clear of
 * the queue), both in the order of `POSE_NAMES`, `REACHES` and then `FACES`, left to right. With a
 * tile between them if there's room, so nobody hides anybody; whoever there's no room for at all is
 * left out.
 */
export function planPoseLineUp(layout: StoreLayout): Poser[] {
  return (['staff', 'customer'] as const).flatMap((who) => {
    const apart = lineUp(layout, who, 2)
    return apart.length === SHOWN.length ? apart : lineUp(layout, who, 1)
  })
}

/** One kind of people, on every `step`th free tile of every `step`th row. */
function lineUp(layout: StoreLayout, who: Poser['who'], step: number): Poser[] {
  const posers: Poser[] = []
  let lastRow = -Infinity
  for (let y = 0; y < layout.height; y++) {
    if (y - lastRow < step) continue
    let last = -Infinity
    for (let x = 0; x < layout.width && posers.length < SHOWN.length; x++) {
      if (x - last < step || !isFree(layout, who, x, y)) continue
      last = x
      lastRow = y
      const index = posers.length
      posers.push({ who, index, ...SHOWN[index], x: x + 0.5, y: y + 0.5 })
    }
  }
  return posers
}

function isFree(layout: StoreLayout, who: Poser['who'], x: number, y: number): boolean {
  const tile = tileAt(layout, x, y)
  if (tile?.kind !== 'floor' || tile.area === 'queue' || isSolidTile(layout, x, y)) return false
  return tile.zone === (who === 'staff' ? 'employee' : 'customer')
}
