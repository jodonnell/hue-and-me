import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, TorusGeometry } from 'three'
import type { StoreLayout } from '@/src/sim'
import { PALETTE, shade } from '../palette'
import { planWallClock } from '../storeDecor'
import { followClock, handTurns, type HandTurns } from '../wallClock'
import { Builder, removeObject, type Look } from './builder'
import type { Materials } from './materials'
import { rise } from './space'

/*
 * The wall clock (characters 1.6): a round station clock on a back wall, its hands going round with
 * the day (`wallClock.ts` says what time it is). Built with the store; only the hands turn.
 */

/** Its face's radius (tiles), and the height of its middle above the floor (world pixels). */
const RADIUS = 0.27
const MIDDLE_Z = 104

const RIM: Look = { color: PALETTE.lampShade, finish: 'satin' }
const FACE: Look = { color: PALETTE.cream, finish: 'satin' }
const INK: Look = { color: shade(PALETTE.lampShade, 0.2), finish: 'matte' }

export interface WallClock {
  group: Group
  /** Turns the hands towards `hours` (`followClock`), `deltaMs` since the last frame. */
  update(hours: number, deltaMs: number, still: boolean): void
  destroy(): void
}

/** A hand pointing up from the middle, `long` and `wide` (tiles), `out` in front of the face. */
function hand(long: number, wide: number, out: number): Builder {
  const b = new Builder()
  b.add(new BoxGeometry(wide, long, 0.012).translate(0, long / 2 - 0.03, out), INK)
  return b
}

/** The clock for `layout`, or `null` if no back wall has room for it. */
export function createWallClock(layout: StoreLayout, materials: Materials): WallClock | null {
  const plan = planWallClock(layout)
  if (!plan) return null
  // Built facing +z, then turned to face out from its wall.
  const b = new Builder()
  b.add(new CylinderGeometry(RADIUS + 0.02, RADIUS + 0.02, 0.05, 40).rotateX(Math.PI / 2), RIM)
  b.add(new TorusGeometry(RADIUS + 0.012, 0.018, 8, 40).translate(0, 0, 0.026), RIM)
  b.add(new CircleGeometry(RADIUS - 0.006, 40).translate(0, 0, 0.027), FACE)
  for (let i = 0; i < 12; i++) {
    const quarter = i % 3 === 0
    const [long, wide] = quarter ? [0.06, 0.024] : [0.032, 0.012]
    const turn = (i / 12) * Math.PI * 2
    b.add(
      new BoxGeometry(wide, long, 0.006)
        .translate(0, RADIUS - 0.03 - long / 2, 0.03)
        .rotateZ(-turn),
      INK
    )
  }
  b.add(new CylinderGeometry(0.022, 0.022, 0.012, 16).rotateX(Math.PI / 2).translate(0, 0, 0.05), {
    color: PALETTE.focusWarning,
    finish: 'gloss',
  })
  const group = new Group()
  const hours = hand(RADIUS * 0.56, 0.032, 0.036).build(materials)
  const minutes = hand(RADIUS * 0.84, 0.02, 0.044).build(materials)
  group.add(b.build(materials), hours, minutes)
  const up = rise(MIDDLE_Z)
  if (plan.face === 'south') group.position.set(plan.along + 0.5, up, 1)
  else {
    group.position.set(1, up, plan.along + 0.5)
    group.rotation.y = Math.PI / 2
  }
  let shown: number | null = null
  const turns: HandTurns = { hour: 0, minute: 0 }
  return {
    group,
    update(target, deltaMs, still) {
      shown =
        shown === null
          ? followClock(target, target, 0, true)
          : followClock(shown, target, deltaMs, still)
      handTurns(shown, turns)
      hours.rotation.z = -turns.hour
      minutes.rotation.z = -turns.minute
    },
    destroy() {
      removeObject(group)
    },
  }
}
