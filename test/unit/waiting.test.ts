import { describe, expect, it } from 'vitest'
import type { CustomerMood } from '@/src/sim'
import {
  BLEND_MS,
  POSES,
  WAIT,
  WAIT_POSES,
  atRest,
  createActor,
  footTap,
  handOf,
  headShake,
  lookAbout,
  moodOfPose,
  watchCheck,
  weightSide,
  type Stance,
} from '@/src/render/three/acting'
import { MOODS, MOOD_FACES, curve, type FacePoint } from '@/src/render/three/faces'
import { idOf, waitingMs } from '@/src/render/three/liveliness'

/* Customers with feelings (3.1 and 3.2 of the characters plan): faces by mood, and how they wait. */

const FRAME = 1000 / 60

function struck(mood: CustomerMood, ms: number): Stance {
  const stance = atRest()
  POSES[WAIT_POSES[mood]].strike(stance, ms, null)
  return stance
}

const hand = (stance: Stance, side: 'left' | 'right') =>
  handOf(stance[side], side, { x: 0, y: 0, z: 0 })

describe('faces', () => {
  const middle = (points: readonly FacePoint[]) => points[Math.floor(points.length / 2)]
  const ends = (points: readonly FacePoint[]) => [points[0], points[points.length - 1]]

  it('smiles, goes flat, wobbles and frowns, as the badges do', () => {
    const { happy, neutral, impatient, angry } = MOOD_FACES
    // (Up is up the face: a smile's corners are higher than its middle.)
    for (const end of ends(happy.mouth))
      expect(end[1]).toBeGreaterThan(middle(happy.mouth)[1] + 0.05)
    for (const end of ends(angry.mouth)) expect(end[1]).toBeLessThan(middle(angry.mouth)[1] - 0.05)
    for (const [, up] of neutral.mouth) expect(up).toBe(neutral.mouth[0][1])
    // A wobble, but a shallow one: deeper, seen three quarters on, it reads as a moustache.
    const level = impatient.mouth[0][1]
    const highest = Math.max(...impatient.mouth.map(([, up]) => up))
    const lowest = Math.min(...impatient.mouth.map(([, up]) => up))
    expect(highest).toBeGreaterThan(level + 0.02)
    expect(lowest).toBeLessThan(level - 0.02)
    expect(highest - lowest).toBeLessThan(0.06)
  })

  it('arches the brows when happy, levels them, worries them, and brings them down steeply when angry', () => {
    // How far the outer end is above the inner one, for each step out.
    const slope = (mood: CustomerMood) => {
      const [inner, outer] = ends(MOOD_FACES[mood].brow)
      return (outer[1] - inner[1]) / (outer[0] - inner[0])
    }
    const { happy } = MOOD_FACES
    expect(middle(happy.brow)[1]).toBeGreaterThan(
      Math.max(...ends(happy.brow).map(([, up]) => up)) + 0.04
    )
    expect(Math.abs(slope('neutral'))).toBeLessThan(0.01)
    expect(slope('impatient')).toBeLessThan(-0.1)
    // Only the angry ones come down to the middle, and steeply.
    expect(slope('angry')).toBeGreaterThan(0.4)
    for (const mood of MOODS) if (mood !== 'angry') expect(slope(mood)).toBeLessThan(0.05)
  })

  it('keeps everything on the face: brows over the eyes, the mouth under them, apart in the middle', () => {
    for (const mood of MOODS) {
      const { mouth, brow } = MOOD_FACES[mood]
      for (const [turn, up] of brow) {
        // (The eyes' tops are at about 0.1 up, the fringe from about 0.3.)
        expect(up).toBeGreaterThan(0.1)
        expect(up).toBeLessThan(0.32)
        expect(turn).toBeGreaterThan(0.1)
        expect(turn).toBeLessThan(0.5)
      }
      for (const [turn, up] of mouth) {
        expect(Math.abs(turn)).toBeLessThan(0.35)
        expect(up).toBeLessThan(-0.15)
        expect(up).toBeGreaterThan(-0.45)
      }
      // Corner to corner, left to right of the face, and the same each side.
      const [a, b] = ends(mouth)
      expect(a[0]).toBeCloseTo(-b[0])
      expect(a[1]).toBeCloseTo(b[1])
    }
  })

  it('draws a curve through its ends, pulled towards the middle point', () => {
    const points = curve([0, 0], [1, 2], [2, 0], 4)
    expect(points).toHaveLength(5)
    expect(points[0]).toEqual([0, 0])
    expect(points[4]).toEqual([2, 0])
    expect(points[2]).toEqual([1, 1])
  })
})

describe('waiting by mood', () => {
  it('has a pose for every mood, and knows each one’s mood', () => {
    for (const mood of MOODS) expect(moodOfPose(WAIT_POSES[mood])).toBe(mood)
    expect(moodOfPose('rest')).toBeNull()
    expect(moodOfPose('hammer')).toBeNull()
  })

  it('shows the mood in the body, from behind too, even held still', () => {
    // What shows from behind: the hands across and up, the hips, the lean, the feet.
    const outline = (mood: CustomerMood) => {
      const s = struck(mood, POSES[WAIT_POSES[mood]].stillMs)
      const [l, r] = [hand(s, 'left'), hand(s, 'right')]
      return [l.x, l.y, r.x, r.y, s.shift * 2, s.roll, s.lean, s.legs.right.forward / 2]
    }
    for (const a of MOODS) {
      for (const b of MOODS) {
        if (a === b) continue
        const gap = Math.hypot(...outline(a).map((v, i) => v - outline(b)[i]))
        expect(gap, `${a} and ${b}`).toBeGreaterThan(0.1)
      }
    }
  })

  it('happy: hands behind the back, looking one way and the other', () => {
    const s = struck('happy', 0)
    for (const side of ['left', 'right'] as const) expect(hand(s, side).z).toBeLessThan(-0.2)
    const turns = Array.from({ length: 900 }, (_, i) => lookAbout(i * 10))
    expect(Math.max(...turns)).toBe(1)
    expect(Math.min(...turns)).toBe(-1)
    // A good while looking ahead first.
    expect(turns.slice(0, WAIT.happy.aheadMs / 10).every((t) => t === 0)).toBe(true)
  })

  it('neutral: the weight on one leg, then the other, moving over smoothly', () => {
    const sides = Array.from({ length: 841 }, (_, i) => weightSide(i * 10))
    expect(sides[0]).toBe(1)
    expect(Math.min(...sides)).toBe(-1)
    for (let i = 1; i < sides.length; i++)
      expect(Math.abs(sides[i] - sides[i - 1])).toBeLessThan(0.05)
    expect(struck('neutral', 0).shift).toBeGreaterThan(0)
    expect(struck('neutral', WAIT.neutral.cycleMs / 2 + 100).shift).toBeLessThan(0)
  })

  it('impatient: a foot tapping, and now and then a look at the watch', () => {
    const taps = Array.from({ length: 400 }, (_, i) => footTap(i * 5))
    expect(Math.max(...taps)).toBeGreaterThan(0.99)
    expect(taps.filter((t) => t === 0).length).toBeGreaterThan(100)
    expect(footTap(0)).toBe(0)
    const s = struck('impatient', 0)
    expect(s.legs.right.forward).toBeGreaterThan(0.1)
    expect(s.legs.right.lift).toBe(0)
    expect(struck('impatient', WAIT.impatient.tapMs * 0.27).legs.right.lift).toBeGreaterThan(0.02)
    // The watch: up in front at the middle of a look, which isn't the still moment.
    expect(watchCheck(0)).toBe(0)
    const looking = WAIT.impatient.watchEveryMs - WAIT.impatient.watchMs / 2
    expect(watchCheck(looking)).toBe(1)
    const wrist = hand(struck('impatient', looking), 'left')
    expect(wrist.z).toBeGreaterThan(0.2)
    expect(wrist.y).toBeGreaterThan(hand(s, 'left').y + 0.15)
    expect(struck('impatient', looking).headNod).toBeGreaterThan(0.2)
  })

  it('angry: arms crossed in front, leaning in, with a shake of the head now and then', () => {
    const s = struck('angry', 0)
    expect(s.lean).toBeGreaterThan(0.1)
    // Each hand over the middle, in front of the chest.
    expect(hand(s, 'left').x).toBeLessThan(0)
    expect(hand(s, 'right').x).toBeGreaterThan(0)
    for (const side of ['left', 'right'] as const) expect(hand(s, side).z).toBeGreaterThan(0.2)
    expect(headShake(0)).toBe(0)
    const shakes = Array.from({ length: 470 }, (_, i) => headShake(i * 10))
    expect(Math.max(...shakes)).toBeGreaterThan(0.5)
    expect(Math.min(...shakes)).toBeLessThan(-0.5)
    expect(shakes.filter((v) => v === 0).length).toBeGreaterThan(300)
  })

  it('blends from one mood into the next, never snapping, and walking wins at once', () => {
    const actor = createActor()
    const act = (mood: CustomerMood, patch = {}) =>
      actor.act({
        pose: WAIT_POSES[mood],
        moving: false,
        deltaMs: FRAME,
        still: false,
        atMs: 0,
        ...patch,
      })
    for (let i = 0; i < 60; i++) act('happy')
    let last = structuredClone(act('angry'))
    const steps: number[] = []
    for (let ms = 0; ms < WAIT.blendMs + FRAME; ms += FRAME) {
      const now = structuredClone(act('angry'))
      steps.push(Math.abs(now.left.forward - last.left.forward), Math.abs(now.lean - last.lean))
      last = now
    }
    expect(Math.max(...steps)).toBeLessThan(0.12)
    expect(WAIT.blendMs).toBeGreaterThan(BLEND_MS * 3)
    expect(act('angry')).toEqual(struck('angry', 0))
    expect(act('angry', { moving: true })).toEqual(atRest())
  })
})

describe('each in their own time', () => {
  const ids = Array.from({ length: 24 }, (_, i) => idOf(`customer-${i + 1}`))

  it('is the same on every screen: from the id and the game’s time alone', () => {
    for (const who of ids) expect(waitingMs(who, 12_345)).toBe(waitingMs(who, 12_345))
    // Moving on with the time, never back.
    for (const who of ids) expect(waitingMs(who, 1000)).toBeGreaterThan(waitingMs(who, 900))
  })

  it('never has a queue move in step, nor fall into it', () => {
    for (const a of ids) {
      for (const b of ids) {
        if (a === b) continue
        const start = Math.abs(waitingMs(a, 0) - waitingMs(b, 0))
        const pace = waitingMs(a, 1000) - waitingMs(a, 0) - (waitingMs(b, 1000) - waitingMs(b, 0))
        // Apart now, and drifting apart (or together, but slowly, and never staying together).
        expect(start + Math.abs(pace) * 10).toBeGreaterThan(200)
        expect(Math.abs(pace)).toBeGreaterThan(0)
      }
    }
    // A full queue, all the same mood: never all looking the same way.
    for (let t = 0; t < 60_000; t += 250) {
      const looks = ids.map((who) => lookAbout(waitingMs(who, t)))
      expect(new Set(looks.map((l) => l.toFixed(2))).size).toBeGreaterThan(3)
    }
  })
})
