import type { Direction } from '@/src/sim'
import { ART_HEIGHTS, LID_CAN } from '../artHeights'
import { pourPoint, type PourStream } from '../effects'
import { TILE_HEIGHT, TILE_WIDTH } from '../iso'
import { registerLayout } from '../registerArt'
import type { WorldSpot } from '../scene'
import {
  BODY,
  POSES,
  atRest,
  handOf,
  hammerReaches,
  setRest,
  type Aim,
  type Place,
  type Side,
  type Stance,
} from './acting'
import { PITCH, RISE_PX, rise } from './space'

/*
 * Where a working player's work is, for their pose (`acting.ts`): which way they face, which arm
 * does it, and what it goes for, from where the sim has them and the store as drawn. Pure, no
 * three.js.
 *
 * They face their work: the sim's facing only says which way they last walked, which means nothing
 * while they stand at a machine. Nobody is moved.
 */

/** A hammer's head: how long it is (world pixels, top to face) and how thick (tiles). */
export const HAMMER_HEAD = { high: 17, r: 0.062 } as const

/** Where the top of a can's loose lid is struck, over the can's foot (world pixels). */
export const LID_TOP = ART_HEIGHTS.can + 4

/** How far a hammer is held raised with reduced motion: over the lid, ready to strike, and in view. */
export const STILL_RAISE = 0.4

/** A can's radius (tiles), as `cans.ts` draws it. */
const CAN_R = 0.14
/** By hand the hammer lands this far in from the lid's middle, towards whoever swings it. */
const ON_RIM = 0.07

/** Which of someone's arms is further from the camera (it looks from the south-east). */
export function farSide(heading: number): Side {
  // Their left points along (cos, -sin) of their heading, on the floor.
  return Math.cos(heading) - Math.sin(heading) > 0 ? 'right' : 'left'
}

/** `place` (x east, y south in tiles, z up in world pixels) in the space of someone facing `heading`. */
export function toOwn(
  from: { x: number; y: number },
  heading: number,
  place: WorldSpot,
  out: Place
): Place {
  const dx = place.x - from.x
  const dz = place.y - from.y
  out.x = dx * Math.cos(heading) - dz * Math.sin(heading)
  out.y = rise(place.z)
  out.z = dx * Math.sin(heading) + dz * Math.cos(heading)
  return out
}

/** The way from `from` to `to` as a heading (`headingOf`). */
const headingTo = (from: { x: number; y: number }, to: { x: number; y: number }) =>
  Math.atan2(to.x - from.x, to.y - from.y)

export interface WorkPlan {
  heading: number
  aim: Aim
}

/** A plan to fill in, kept from frame to frame. */
export function newPlan(): WorkPlan {
  const place = () => ({ x: 0, y: 0, z: 0 })
  return { heading: 0, aim: { side: 'right', at: place(), look: place(), amount: 0, reach: 1 } }
}

const strike = { x: 0, y: 0, z: 0 }
const lid = { x: 0, y: 0, z: 0 }

/**
 * Hammering the can on a lid station worked by hand, at the station's north corner `station`, with
 * the hammer raised `raise` (`hammerRaise`). They swing with the arm nearer the camera, so the blow
 * shows, turned so that arm's shoulder is in line with the lid. Returns `false` if they stand too far
 * off to reach it, and then the hammer stays where it was.
 */
export function planHammering(
  player: { x: number; y: number },
  station: { x: number; y: number },
  raise: number,
  plan: WorkPlan
): boolean {
  lid.x = station.x + LID_CAN.u
  lid.y = station.y + LID_CAN.v
  lid.z = ART_HEIGHTS.lidStack + LID_TOP
  const far = Math.hypot(lid.x - player.x, lid.y - player.y)
  if (far < 0.05) return false
  const toLid = headingTo(player, lid)
  const side: Side = farSide(toLid) === 'left' ? 'right' : 'left'
  // On the near side of the lid, where the hammer meets it.
  const rim = Math.min(ON_RIM, far)
  strike.x = lid.x + ((player.x - lid.x) / far) * rim
  strike.y = lid.y + ((player.y - lid.y) / far) * rim
  strike.z = lid.z + HAMMER_HEAD.high / 2
  const off = Math.hypot(strike.x - player.x, strike.y - player.y)
  const turn = Math.asin(Math.min(1, BODY.shoulder.x / Math.max(off, BODY.shoulder.x)))
  plan.heading = headingTo(player, strike) - (side === 'left' ? 1 : -1) * turn
  const { aim } = plan
  aim.side = side
  aim.amount = raise
  aim.reach = 1
  toOwn(player, plan.heading, strike, aim.at)
  toOwn(player, plan.heading, lid, aim.look)
  return hammerReaches(aim)
}

/** Screen pixels a hand and sleeve cover either side of the arm's line. */
const ARM_HALF = 0.07 * (TILE_WIDTH / Math.SQRT2)
/** And a stream of paint either side of its middle. */
const STREAM_HALF = 4
/** Points along an arm, and along a stream, that are checked. */
const ARM_POINTS = 6
const STREAM_POINTS = 8
/** How far in a reach is cut back at a time, when no arm stays clear. */
const REACH_STEPS = [1, 0.7, 0.45, 0.2, 0] as const

/** A point of the store on screen (world pixels), and how near the camera it is (tiles). */
interface Seen {
  x: number
  y: number
  near: number
}

function see(x: number, y: number, zPx: number, out: Seen): Seen {
  out.x = (x - y) * (TILE_WIDTH / 2)
  out.y = (x + y) * (TILE_HEIGHT / 2) - zPx
  out.near = ((x + y) * Math.cos(PITCH)) / Math.SQRT2 + (zPx / RISE_PX) * Math.sin(PITCH)
  return out
}

const tried = atRest()
const shoulder = { x: 0, y: 0, z: 0 }
const hand = { x: 0, y: 0, z: 0 }
const point: Seen = { x: 0, y: 0, near: 0 }
const canSeen: Seen = { x: 0, y: 0, near: 0 }
const along = Array.from({ length: STREAM_POINTS + 1 }, () => ({ x: 0, y: 0, near: 0 }))
const spot = { x: 0, y: 0, z: 0 }
const onArm = { x: 0, y: 0, z: 0 }
const FLOWS = [0, 1] as const

/** A place in someone's body (leant by `lean`) at `player`, facing `heading`, as a store spot. */
function toStore(
  player: { x: number; y: number },
  heading: number,
  lean: number,
  body: Place,
  out: WorldSpot
): WorldSpot {
  const c = Math.cos(lean)
  const s = Math.sin(lean)
  const up = body.y * c - body.z * s
  const ahead = body.y * s + body.z * c
  out.x = player.x + body.x * Math.cos(heading) + ahead * Math.sin(heading)
  out.y = player.y - body.x * Math.sin(heading) + ahead * Math.cos(heading)
  out.z = up * RISE_PX
  return out
}

/** Whether the arm in `stance` comes in front of the can at `can` or the stream poured into it. */
function covers(
  stance: Readonly<Stance>,
  side: Side,
  player: { x: number; y: number },
  heading: number,
  stream: PourStream
): boolean {
  shoulder.x = (side === 'left' ? 1 : -1) * BODY.shoulder.x
  shoulder.y = rise(BODY.shoulder.z)
  shoulder.z = 0
  handOf(stance[side], side, hand)
  // The can as a box on screen, from below its foot to above its rim.
  const { to } = stream
  see(to.x, to.y, to.z - ART_HEIGHTS.can / 2, canSeen)
  const halfWide = CAN_R * (TILE_WIDTH / Math.SQRT2) + ARM_HALF
  const halfHigh = ART_HEIGHTS.can / 2 + CAN_R * (TILE_HEIGHT / Math.SQRT2) + ARM_HALF
  for (let i = 0; i <= STREAM_POINTS; i++) {
    pourPoint(stream, i / STREAM_POINTS, spot)
    see(spot.x, spot.y, spot.z, along[i])
  }
  for (let i = 1; i <= ARM_POINTS; i++) {
    const k = i / ARM_POINTS
    onArm.x = shoulder.x + (hand.x - shoulder.x) * k
    onArm.y = shoulder.y + (hand.y - shoulder.y) * k
    onArm.z = shoulder.z + (hand.z - shoulder.z) * k
    toStore(player, heading, stance.lean, onArm, spot)
    see(spot.x, spot.y, spot.z, point)
    const onCan =
      Math.abs(point.x - canSeen.x) < halfWide && Math.abs(point.y - canSeen.y) < halfHigh
    if (onCan && point.near > canSeen.near) return true
    for (let j = 0; j < STREAM_POINTS; j++) {
      const a = along[j]
      const b = along[j + 1]
      if (point.near > (a.near + b.near) / 2 && nearLine(point, a, b) < ARM_HALF + STREAM_HALF) {
        return true
      }
    }
  }
  return false
}

/** How far `p` is from the line from `a` to `b`, on screen. */
function nearLine(p: Seen, a: Seen, b: Seen): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const long = dx * dx + dy * dy
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long))
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t))
}

/** The middle of the canister (world pixels below its top) that a pouring hand reaches for. */
const CANISTER_MIDDLE = 40
/** How far beside the canister (tiles) the hand goes for, away from the can. */
const BESIDE = 0.25

/** The reaches tried, in turn, for the arm on the canister's side and then the other one. */
const TRIES: readonly { other: boolean; reach: number }[] = [
  { other: false, reach: 1 },
  { other: false, reach: 0.75 },
  ...REACH_STEPS.map((reach) => ({ other: true, reach })),
]

/**
 * Pouring `stream` from a canister: they face the can, reach for the canister with the arm on its
 * side and look at the can. If that arm would come in front of the can, the paint in it or the
 * stream, at a trickle or the full flow, even reaching a little less far, the arm further from the
 * camera reaches instead, and if that one would too, it reaches less far until it's clear.
 */
export function planPouring(
  player: { x: number; y: number },
  stream: PourStream,
  plan: WorkPlan
): void {
  plan.heading = headingTo(player, stream.to)
  const { aim } = plan
  // Beside the canister, on the side away from the can: clear of the paint, and the reach shows.
  const apart = Math.hypot(stream.from.x - stream.to.x, stream.from.y - stream.to.y) || 1
  spot.x = stream.from.x + ((stream.from.x - stream.to.x) / apart) * BESIDE
  spot.y = stream.from.y + ((stream.from.y - stream.to.y) / apart) * BESIDE
  spot.z = stream.from.z - CANISTER_MIDDLE
  toOwn(player, plan.heading, spot, aim.at)
  toOwn(player, plan.heading, stream.to, aim.look)
  const near: Side = aim.at.x > 0 ? 'left' : 'right'
  const far = farSide(plan.heading)
  for (const { other, reach } of TRIES) {
    // (With the canister on the far arm's side, it's tried already.)
    if (other && near === far && reach === 1) continue
    aim.side = other ? far : near
    aim.reach = reach
    if (!pourArmCovers(aim, player, plan.heading, stream)) break
  }
  aim.amount = stream.flow
}

/**
 * Whether the arm of `aim` (pouring `stream`, by someone at `player` facing `heading`) comes in front
 * of the can, the paint in it or the stream, at a trickle or the full flow.
 */
export function pourArmCovers(
  aim: Aim,
  player: { x: number; y: number },
  heading: number,
  stream: PourStream
): boolean {
  const amount = aim.amount
  let found = false
  for (const flow of FLOWS) {
    aim.amount = flow
    POSES.pour.strike(setRest(tried), 0, aim)
    if (covers(tried, aim.side, player, heading, stream)) found = true
  }
  aim.amount = amount
  return found
}

/** Where a hand taps the register's keys: the middle of a hand on the top of a key (world pixels). */
export const KEY_TAP = ART_HEIGHTS.counter + 22

const key = { x: 0, y: 0, z: 0 }
const face = { x: 0, y: 0, z: 0 }

/**
 * Taking an order at `register` from a customer at `customer` (or nobody to be seen): they face the
 * customer and tap at the keys with the hand on the keys' side, or the one nearer the camera, and
 * look at the customer's face.
 */
export function planTakingOrder(
  player: { x: number; y: number },
  register: { x: number; y: number; width: number; height: number; facing: Direction },
  customer: { x: number; y: number } | null,
  plan: WorkPlan
): void {
  // The middle key of the front row.
  const { keys } = registerLayout(register.facing)
  key.x = register.x + keys[1].u * register.width
  key.y = register.y + keys[1].v * register.height
  key.z = KEY_TAP
  face.x = customer?.x ?? key.x
  face.y = customer?.y ?? key.y
  face.z = customer ? BODY.headZ : KEY_TAP
  plan.heading =
    Math.hypot(face.x - player.x, face.y - player.y) > 0.05 ? headingTo(player, face) : 0
  const { aim } = plan
  toOwn(player, plan.heading, key, aim.at)
  toOwn(player, plan.heading, face, aim.look)
  const near: Side = farSide(plan.heading) === 'left' ? 'right' : 'left'
  aim.side = Math.abs(aim.at.x) > 0.08 ? (aim.at.x > 0 ? 'left' : 'right') : near
  aim.amount = 0
  aim.reach = 1
}
