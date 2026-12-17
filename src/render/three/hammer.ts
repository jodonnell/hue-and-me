import { Group, MathUtils, Quaternion, Vector3 } from 'three'
import { isAutoLid, type Station } from '@/src/sim'
import { ART_HEIGHTS, LID_CAN } from '../artHeights'
import { hammerRaise } from '../machineIcons'
import type { LidReading } from '../machineReadings'
import { PALETTE } from '../palette'
import { Builder } from './builder'
import type { Materials } from './materials'
import { rise } from './space'

/*
 * The hammer that shuts lids: by hand it lies on the bench and swings over the can, and on an
 * auto-lid hammer it swings from the machine's own column. Its swing comes from the ticks of
 * hammering done (`hammerRaise`), so it lands with the sparks and the sound of each blow.
 */

/** The head: how long it is (world pixels, top to face) and how thick (tiles). */
const HEAD = { high: 17, r: 0.062 } as const

/** A hammer swung by hand: from the grip to the middle of its head, in tiles. */
export const HAND_REACH = 0.36

/** Where the top of a can's loose lid is struck, over the can's foot (world pixels). */
const LID_TOP = ART_HEIGHTS.can + 4

/** The way from the can to where the hammer is held: straight to the right as seen, by hand. */
const TO_GRIP = { u: Math.SQRT1_2, v: -Math.SQRT1_2 } as const

/** Where an auto-lid hammer's handle turns on its column, from the station's north corner. */
export const AUTO_HAMMER = (() => {
  const [u, v] = [0.76, 0.24]
  const [du, dv] = [u - LID_CAN.u, v - LID_CAN.v]
  const reach = Math.hypot(du, dv)
  return {
    u,
    v,
    z: ART_HEIGHTS.lidStack + LID_TOP + HEAD.high / 2,
    reach,
    /** Across the handle, along its axle. */
    across: { u: -dv / reach, v: du / reach },
  } as const
})()

/** How far a hammer is raised at the top of its swing (radians). */
const RAISED = 0.95
/** How high an auto-lid hammer waits, as a share of that: clear of a can being put under it. */
const WAITING = 0.6
/** How long it takes to pick up or put down, about (ms). */
const PICK_UP_MS = 55

/**
 * A hammer held at (0, 0, 0), its handle along x to a head `reach` tiles away, which strikes down
 * the y axis. For any hand, or arm, that swings one.
 */
export function createHammer(
  materials: Materials,
  { reach = HAND_REACH, arm = false }: { reach?: number; arm?: boolean } = {}
): Group {
  const b = new Builder()
  const steel = { color: PALETTE.metal, finish: 'metal' } as const
  const faces = { color: PALETTE.metalDark, finish: 'metal' } as const
  if (arm) {
    // A machine's: a stout red arm from its axle.
    b.rod([0, 0, 0], [reach, 0, 0], 0.04, { color: PALETTE.shakerBody, finish: 'gloss' })
  } else {
    b.rod([-0.05, 0, 0], [reach, 0, 0], 0.024, { color: PALETTE.wood, finish: 'wood' })
    b.rod([-0.05, 0, 0], [0.09, 0, 0], 0.031, { color: PALETTE.shakerBody, finish: 'satin' })
  }
  const { high, r } = HEAD
  b.tube({ u: reach, v: 0, r: r * 0.86, z0: -high / 2 + 4, h: high - 8 }, steel)
  for (const z0 of [-high / 2, high / 2 - 5]) b.tube({ u: reach, v: 0, r, z0, h: 5 }, faces)
  return b.build(materials)
}

const part = new Quaternion()
const UP = new Vector3(0, 1, 0)
const ALONG = new Vector3(1, 0, 0)
const ACROSS = new Vector3(0, 0, 1)

/**
 * Turns a hammer whose handle points along (du, dv) on the floor: `angle` is how far its head is
 * raised (radians), `roll` how far it's turned over on its side.
 */
function turnHammer(out: Quaternion, du: number, dv: number, angle: number, roll = 0): Quaternion {
  out.setFromAxisAngle(UP, Math.atan2(-dv, du))
  out.multiply(part.setFromAxisAngle(ACROSS, angle))
  return roll === 0 ? out : out.multiply(part.setFromAxisAngle(ALONG, roll))
}

export interface StationHammer {
  group: Group
  /** Swings it as far as `reading` says, or puts it down. */
  update(reading: LidReading | undefined, deltaMs: number, still: boolean): void
}

/** The hammer of a lid station, at its place from the station's north corner. */
export function createStationHammer(
  station: Readonly<Station>,
  materials: Materials
): StationHammer {
  return isAutoLid(station) ? machineHammer(materials) : benchHammer(materials)
}

/** One that lies on the bench until somebody hammers. */
function benchHammer(materials: Materials): StationHammer {
  const group = createHammer(materials)
  const lying = {
    at: new Vector3(0.5, rise(40) + HEAD.r, 0.79),
    turn: turnHammer(new Quaternion(), 0.92, -0.4, 0, Math.PI / 2),
  }
  const held = new Vector3()
  const swung = new Quaternion()
  let lifted = 0
  const place = () => {
    group.position.lerpVectors(lying.at, held, lifted)
    group.quaternion.slerpQuaternions(lying.turn, swung, lifted)
  }
  place()
  return {
    group,
    update(reading, deltaMs, still) {
      // With reduced motion it stays down: the bulbs count the blows.
      const busy = reading !== undefined && reading.hammering && !still
      if (!busy && lifted === 0) return
      const target = busy ? 1 : 0
      lifted = still ? 0 : MathUtils.damp(lifted, target, 1 / PICK_UP_MS, deltaMs)
      if (Math.abs(lifted - target) < 0.01) lifted = target
      if (busy) {
        const raise = hammerRaise(reading.ticks, reading.blows)
        const up = LID_TOP + HEAD.high / 2 + raise * 8
        held.set(
          LID_CAN.u + TO_GRIP.u * HAND_REACH,
          rise(ART_HEIGHTS.lidStack + up),
          LID_CAN.v + TO_GRIP.v * HAND_REACH
        )
        turnHammer(swung, -TO_GRIP.u, -TO_GRIP.v, raise * RAISED)
      }
      place()
    },
  }
}

/** One on a column that swings by itself. */
function machineHammer(materials: Materials): StationHammer {
  const { u, v, z, reach } = AUTO_HAMMER
  const group = createHammer(materials, { reach, arm: true })
  group.position.set(u, rise(z), v)
  let raise: number = WAITING
  const turn = () => turnHammer(group.quaternion, LID_CAN.u - u, LID_CAN.v - v, raise * RAISED)
  turn()
  return {
    group,
    update(reading, deltaMs, still) {
      const busy = reading !== undefined && reading.hammering && !still
      if (!busy && raise === WAITING) return
      if (busy) raise = hammerRaise(reading.ticks, reading.blows, WAITING)
      else {
        raise = still ? WAITING : MathUtils.damp(raise, WAITING, 1 / PICK_UP_MS, deltaMs)
        if (Math.abs(raise - WAITING) < 0.01) raise = WAITING
      }
      turn()
    },
  }
}
