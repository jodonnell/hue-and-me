import { describe, expect, it } from 'vitest'
import {
  CARRY,
  FLINCH,
  GAITS,
  HOP,
  ORDERING,
  POSES,
  STAMP,
  atRest,
  cansInHands,
  createActor,
  flinchShare,
  glanceAt,
  handOf,
  holdByHandles,
  hopAt,
  stampAt,
  stepGait,
  type Aim,
  type GaitLook,
  type HopMoment,
  type StampMoment,
} from '@/src/render/three/acting'
import { rise } from '@/src/render/three/space'
import {
  FLASH_EVERY_MS,
  STILL_GAME_MS,
  THUNDER,
  createLightning,
  flashStart,
  flinchAt,
  lightning,
  type Lightning,
} from '@/src/render/three/weather'

/* Customers ordering, served and giving up, and flinching at thunder (3.3 to 3.6). */

const FRAME = 1000 / 60
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n)

describe('the hop of a customer served', () => {
  const hop: HopMoment = { lift: 0, squash: 0, stride: 1, arm: 0 }
  const at = (t: number) => ({ ...hopAt(t, hop) })

  it('crouches, leaves the floor with an arm up, lands with a bend, and is over', () => {
    expect(at(HOP.crouchEnd / 2).squash).toBeGreaterThan(0.05)
    expect(at(HOP.crouchEnd / 2).lift).toBe(0)
    const top = at((HOP.crouchEnd + HOP.airEnd) / 2)
    expect(top.lift).toBeCloseTo(1)
    expect(top.stride).toBeLessThan(0.05)
    expect(top.arm).toBe(1)
    expect(at((HOP.airEnd + HOP.landEnd) / 2).squash).toBeGreaterThan(0.05)
    for (const t of [0, 1, 1.5, -1])
      expect(at(t)).toEqual({ lift: 0, squash: 0, stride: 1, arm: 0 })
    // Back to walking by the end, the arm coming down last.
    expect(at(0.8).stride).toBeCloseTo(1)
    expect(at(0.8).arm).toBeGreaterThan(0)
  })

  it('never jumps from one frame to the next', () => {
    let last = at(0)
    for (const t of steps(HOP.ms / FRAME)) {
      const now = at(t)
      expect(Math.abs(now.lift - last.lift)).toBeLessThan(0.25)
      expect(Math.abs(now.arm - last.arm)).toBeLessThan(0.25)
      last = now
    }
  })

  it('raises the arm it is asked to, as high as it goes', () => {
    const stance = atRest()
    const aim: Aim = {
      side: 'left',
      at: { x: 0, y: 0, z: 0 },
      look: { x: 0, y: 0, z: 0 },
      amount: 0,
      reach: 1,
    }
    POSES.hop.strike(stance, HOP.ms * 0.3, aim)
    const hand = handOf(stance.left, 'left', { x: 0, y: 0, z: 0 })
    // (Arms are short beside the big heads: up beside the head, a whole arm over the shoulder.)
    expect(hand.y).toBeGreaterThan(rise(80))
    expect(stance.right).toEqual(atRest().right)
    expect(stance.rise).toBeGreaterThan(rise(HOP.height) * 0.7)
  })
})

describe('the stamp of one who gave up', () => {
  const stamp: StampMoment = { foot: 0, jolt: 0, stride: 1, body: 0 }
  const at = (t: number) => ({ ...stampAt(t, stamp) })

  it('lifts a foot, brings it down hard with a jolt, then walks on', () => {
    expect(at(STAMP.upEnd).foot).toBeCloseTo(1)
    expect(at(STAMP.upEnd).stride).toBe(0)
    expect(at(STAMP.downEnd).foot).toBe(0)
    expect(at(STAMP.downEnd + 0.01).jolt).toBeGreaterThan(0.8)
    expect(at(STAMP.settleEnd).jolt).toBe(0)
    expect(at(STAMP.settleEnd).stride).toBeCloseTo(1)
    for (const t of [0, 1]) expect(at(t)).toEqual({ foot: 0, jolt: 0, stride: 1, body: 0 })
  })

  it('drops the head and holds the fists down at the jolt', () => {
    const stance = atRest()
    POSES.stamp.strike(stance, STAMP.ms * (STAMP.downEnd + 0.02), null)
    expect(stance.headNod).toBeGreaterThan(STAMP.nod * 0.8)
    expect(stance.squash).toBeGreaterThan(0)
    expect(stance.left.forward).toBeLessThan(0)
    expect(stance.right.forward).toBeLessThan(0)
  })
})

describe('the walk out', () => {
  it('plays a hop or a stamp over walking, where any other pose is dropped', () => {
    for (const pose of ['hop', 'stamp'] as const) {
      const actor = createActor()
      const length = POSES[pose].lengthMs ?? 0
      const shown = actor.act({
        pose,
        moving: true,
        deltaMs: FRAME,
        still: false,
        atMs: length * 0.3,
      })
      expect(shown).not.toEqual(atRest())
    }
    const actor = createActor()
    for (let i = 0; i < 20; i++)
      actor.act({ pose: 'flinch', moving: false, deltaMs: FRAME, still: false, atMs: 200 })
    expect(actor.act({ pose: 'flinch', moving: true, deltaMs: FRAME, still: false })).toEqual(
      atRest()
    )
  })

  it('eases from one way of walking to another, and at once with reduced motion', () => {
    const gait: GaitLook = { ...GAITS.stroll }
    stepGait(gait, GAITS.stomp, FRAME, false)
    expect(gait.nod).toBeGreaterThan(0)
    expect(gait.nod).toBeLessThan(GAITS.stomp.nod / 4)
    for (let i = 0; i < 120; i++) stepGait(gait, GAITS.stomp, FRAME, false)
    expect(gait.nod).toBeCloseTo(GAITS.stomp.nod, 3)
    expect(stepGait({ ...GAITS.stroll }, GAITS.bouncy, 0, true)).toEqual(GAITS.bouncy)
  })

  it('walks a served customer with a bounce, and one who gave up quicker, heavier and head down', () => {
    const { stroll, bouncy, stomp } = GAITS
    expect(bouncy.bob).toBeGreaterThan(stroll.bob * 2)
    expect(bouncy.nod).toBeLessThan(0)
    expect(stomp.strideMs).toBeLessThan(stroll.strideMs * 0.8)
    expect(stomp.heavy).toBeGreaterThan(stroll.heavy * 2)
    expect(stomp.nod).toBeGreaterThan(0.2)
    expect(stomp.lean).toBeGreaterThan(0.1)
  })
})

describe('carrying paint out', () => {
  it('puts the first can in the first hand, then one in each, then two in each', () => {
    expect(cansInHands(0, 'right')).toEqual({ left: 0, right: 0 })
    expect(cansInHands(1, 'right')).toEqual({ left: 0, right: 1 })
    expect(cansInHands(2, 'left')).toEqual({ left: 1, right: 1 })
    expect(cansInHands(3, 'left')).toEqual({ left: 2, right: 1 })
    expect(cansInHands(4, 'right')).toEqual({ left: 2, right: 2 })
    expect(cansInHands(9, 'right')).toEqual({ left: 2, right: 2 })
  })

  it('holds the cans out from the sides, and a raised arm raised, a little wider to clear the head', () => {
    const stance = atRest()
    stance.left.forward = 2.9
    holdByHandles(stance, { left: 1, right: 1 })
    expect(stance.right.out).toBe(CARRY.out)
    expect(stance.left.forward).toBe(2.9)
    expect(stance.left.out).toBeCloseTo(atRest().left.out - CARRY.upOut * Math.cos(2.9), 9)
  })
})

describe('ordering', () => {
  const aim: Aim = {
    side: 'right',
    at: { x: -0.5, y: rise(78), z: 3.4 },
    look: { x: 0, y: rise(90), z: 1.2 },
    amount: 0,
    reach: 1,
  }

  it('points the arm at the paint, and looks there, then at the player', () => {
    const stance = atRest()
    POSES.order.strike(stance, 0, aim)
    const hand = handOf(stance.right, 'right', { x: 0, y: 0, z: 0 })
    // Out ahead, at shoulder height and up, to the right.
    expect(hand.z).toBeGreaterThan(0.3)
    expect(hand.x).toBeLessThan(-0.2)
    expect(stance.headTurn).toBeLessThan(-0.05)
    const later = atRest()
    POSES.order.strike(later, ORDERING.lookMs + ORDERING.turnMs, aim)
    expect(Math.abs(later.headTurn)).toBeLessThan(0.01)
  })
})

describe('flinching at thunder', () => {
  it('comes on fast and goes slowly', () => {
    expect(flinchShare(FLINCH.inEnd)).toBe(1)
    expect(flinchShare(FLINCH.inEnd / 2)).toBeGreaterThan(0.3)
    expect(flinchShare(0.7)).toBeGreaterThan(0.2)
    for (const t of [0, 1]) expect(flinchShare(t)).toBe(0)
    const stance = atRest()
    POSES.flinch.strike(stance, FLINCH.ms * 0.2, null)
    expect(stance.face).toBe('eyesShut')
    expect(stance.headNod).toBeGreaterThan(0.2)
    const after = atRest()
    POSES.flinch.strike(after, FLINCH.ms * 0.6, null)
    expect(after.face).toBe('smile')
  })

  it('only after close flashes, just after them, the same on every screen', () => {
    const people = [3, 1234, 777, 90001]
    let flashes = 0
    let claps = 0
    for (let stretch = 0; stretch < 200; stretch++) {
      const start = flashStart(stretch)
      if (start === null) continue
      flashes++
      // Bright at the flash, as before.
      expect(lightning(start + 100)).toBeGreaterThan(0.5)
      let jumped = 0
      for (const who of people) {
        const times: number[] = []
        for (let ms = stretch * FLASH_EVERY_MS; ms < (stretch + 1) * FLASH_EVERY_MS; ms += 20) {
          const into = flinchAt(who, ms, FLINCH.ms)
          if (into !== null) times.push(ms - into)
        }
        if (times.length === 0) continue
        jumped++
        // One flinch, beginning after the flash, within a moment of it.
        expect(new Set(times.map((t) => Math.round(t))).size).toBe(1)
        expect(times[0] - start).toBeGreaterThanOrEqual(THUNDER.afterMs)
        expect(times[0] - start).toBeLessThanOrEqual(THUNDER.afterMs + THUNDER.spreadMs)
        expect(flinchAt(who, times[0] + 1, FLINCH.ms)).toBeCloseTo(1)
      }
      if (jumped > 0) claps++
      // Not everyone.
      expect(jumped).toBeLessThanOrEqual(people.length)
    }
    // Rare: some flashes make people jump, most don't.
    expect(claps).toBeGreaterThan(flashes * 0.2)
    expect(claps).toBeLessThan(flashes * 0.6)
  })
})

describe('turning to look', () => {
  it('turns the head part of the way, then all the way, within what a neck turns', () => {
    const stance = atRest()
    glanceAt(stance, { x: 1, y: rise(90), z: 1 }, 0.5)
    expect(stance.headTurn).toBeCloseTo(Math.PI / 8, 2)
    const full = atRest()
    glanceAt(full, { x: 1, y: rise(90), z: 1 }, 1)
    expect(full.headTurn).toBeCloseTo(Math.PI / 4, 2)
    const behind = atRest()
    glanceAt(behind, { x: 0.1, y: rise(90), z: -2 }, 1)
    expect(behind.headTurn).toBeLessThanOrEqual(1.05)
    const none = atRest()
    glanceAt(none, { x: 1, y: 0, z: 1 }, 0)
    expect(none).toEqual(atRest())
  })
})

describe('lightning while the game is paused', () => {
  const FRAME_MS = 1000 / 60
  /** The first flash after the start of time, and when it's brightest. */
  const first = (() => {
    for (let stretch = 0; ; stretch++) {
      const start = flashStart(stretch)
      if (start !== null) return { start, stretch }
    }
  })()

  /** Plays the game's time from `fromMs` for `forMs` of page time, at `speed` (0 paused). */
  function play(sky: Lightning, fromMs: number, forMs: number, speed: number, seen: number[] = []) {
    let gameMs = fromMs
    for (let ms = 0; ms < forMs; ms += FRAME_MS) {
      gameMs += FRAME_MS * speed
      seen.push(sky.step(gameMs, FRAME_MS))
    }
    return { gameMs, seen }
  }

  it('fades a flash out instead of holding the store lit, and starts none', () => {
    const sky = createLightning()
    const { gameMs, seen } = play(sky, first.start, 100, 1)
    expect(seen.at(-1)).toBeGreaterThan(0.5)
    expect(sky.quiet()).toBe(false)
    const paused = play(sky, gameMs, 2000, 0).seen
    expect(paused.at(-1)).toBeLessThan(0.01)
    expect(sky.quiet()).toBe(true)
    // Fading, never a jump.
    for (let i = 1; i < paused.length; i++) {
      expect(paused[i]).toBeLessThanOrEqual(paused[i - 1] + 1e-9)
      expect(paused[i - 1] - paused[i]).toBeLessThan(0.15)
    }
    // Back in play, the rest of that flash (and its thunder) is over; the next comes as ever.
    const after = play(sky, gameMs, 400, 1).seen
    expect(Math.max(...after)).toBe(0)
    expect(sky.quiet()).toBe(true)
    const next = flashStart(first.stretch + 1) ?? flashStart(first.stretch + 2)!
    const later = createLightning()
    play(later, gameMs, 10, 1)
    expect(later.step(next + 100, FRAME_MS)).toBeCloseTo(lightning(next + 100))
  })

  it('takes a guest’s short wait for a snapshot in its stride', () => {
    const sky = createLightning()
    const { gameMs } = play(sky, first.start, 60, 1)
    const held = play(sky, gameMs, STILL_GAME_MS - 2 * FRAME_MS, 0).seen
    expect(held.every((b) => b === held[0])).toBe(true)
    expect(sky.quiet()).toBe(false)
  })

  it('goes the same on two screens that pause together', () => {
    const host = createLightning()
    const guest = createLightning()
    const a = play(host, first.start - 500, 700, 1)
    const b = play(guest, first.start - 500, 700, 1)
    play(host, a.gameMs, 1000, 0)
    play(guest, b.gameMs, 1000, 0)
    expect(play(host, a.gameMs, 3000, 1).seen).toEqual(play(guest, b.gameMs, 3000, 1).seen)
  })
})
