import { isSolidTile, tileAt, type StoreLayout } from '@/src/sim'
import {
  FACES,
  POSE_NAMES,
  customersOnly,
  moodOfPose,
  type Face,
  type Gait,
  type PoseName,
} from './acting'

/*
 * Every pose, then picking up and putting down, then every other face, side by side on the store's
 * floor, for screenshots (`&poses` in the address): the staff's poses on their side of the desk, and
 * the customers' waiting, by mood (each showing its face), on theirs, from the front and then from
 * behind, then their ordering, hop, stamp and flinch, and the ways they walk out (on the spot). Whatever
 * is added to `POSE_NAMES`, `REACHES` and `FACES` turns up here by itself. Pure, no three.js.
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
  /** Turned away from the camera, to see how it reads from behind. */
  away: boolean
  /** Walking on the spot, this way, or `null` standing. */
  walk: Gait | null
  /** How many cans of paint they carry out by the handles. */
  cans: number
  /** Tiles. */
  x: number
  y: number
}

type Shown = Pick<Poser, 'pose' | 'reach' | 'face' | 'away' | 'walk' | 'cans'>

const STANDING = { reach: null, face: null, away: false, walk: null, cans: 0 } as const
const posed = (pose: PoseName, away = false): Shown => ({ ...STANDING, pose, away })
const walking = (pose: PoseName, walk: Gait, cans = 0): Shown => ({ ...STANDING, pose, walk, cans })
// (The first face is the one everyone in a pose wears.)
const faces = FACES.slice(1).map((face): Shown => ({ ...STANDING, pose: 'rest', face }))
const waiting = POSE_NAMES.filter((pose) => moodOfPose(pose) !== null)
/** The customers' own others: ordering, hopping and stamping (over their walk out). */
const customers = POSE_NAMES.filter((pose) => customersOnly(pose) && moodOfPose(pose) === null)
const asCustomer = (pose: PoseName): Shown =>
  pose === 'hop'
    ? walking(pose, 'bouncy', 1)
    : pose === 'stamp'
      ? walking(pose, 'stomp')
      : posed(pose)

/** What each kind shows, in order. */
export const SHOWN: Readonly<Record<Poser['who'], readonly Shown[]>> = {
  staff: [
    ...POSE_NAMES.filter((pose) => !customersOnly(pose)).map((pose) => posed(pose)),
    ...REACHES.map((reach): Shown => ({ ...STANDING, pose: 'rest', reach })),
    ...faces,
  ],
  customer: [
    posed('rest'),
    ...waiting.map((pose) => posed(pose)),
    ...waiting.map((pose) => posed(pose, true)),
    ...customers.map(asCustomer),
    posed('flinch'),
    walking('rest', 'bouncy', 4),
    walking('rest', 'stomp'),
    ...faces,
  ],
}

/**
 * Where everyone stands: the staff on their side of the desk and the customers on theirs (clear of
 * the queue), each in the order of `SHOWN`, left to right. With a
 * tile between them if there's room, so nobody hides anybody; whoever there's no room for at all is
 * left out.
 */
export function planPoseLineUp(layout: StoreLayout): Poser[] {
  return (['staff', 'customer'] as const).flatMap((who) => {
    const apart = lineUp(layout, who, 2)
    return apart.length === SHOWN[who].length ? apart : lineUp(layout, who, 1)
  })
}

/** One kind of people, on every `step`th free tile of every `step`th row. */
function lineUp(layout: StoreLayout, who: Poser['who'], step: number): Poser[] {
  const posers: Poser[] = []
  const shown = SHOWN[who]
  let lastRow = -Infinity
  for (let y = 0; y < layout.height; y++) {
    if (y - lastRow < step) continue
    let last = -Infinity
    for (let x = 0; x < layout.width && posers.length < shown.length; x++) {
      if (x - last < step || !isFree(layout, who, x, y)) continue
      last = x
      lastRow = y
      const index = posers.length
      posers.push({ who, index, ...shown[index], x: x + 0.5, y: y + 0.5 })
    }
  }
  return posers
}

function isFree(layout: StoreLayout, who: Poser['who'], x: number, y: number): boolean {
  const tile = tileAt(layout, x, y)
  if (tile?.kind !== 'floor' || tile.area === 'queue' || isSolidTile(layout, x, y)) return false
  return tile.zone === (who === 'staff' ? 'employee' : 'customer')
}
