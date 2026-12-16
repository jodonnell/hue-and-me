import { OrthographicCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { CONFIG, createGame } from '@/src/sim'
import type { CustomerView } from '@/src/render/interpolate'
import { worldToScreen } from '@/src/render/iso'
import { AMBIENCE } from '@/src/render/lighting'
import { PALETTE } from '@/src/render/palette'
import { planFloorMarks, type FloorMarkInput } from '@/src/render/three/floorMarks'
import { QUALITY_STEPS, createQualityWatch } from '@/src/render/three/quality'
import {
  HOLD,
  TOWARDS_CAMERA,
  frustumFor,
  headingOf,
  holdOffset,
  rise,
  turnTowards,
} from '@/src/render/three/space'
import {
  daylightAt,
  moonlight,
  stepDaylight,
  sunAt,
  type Daylight,
  type DaylightTarget,
} from '@/src/render/three/sun'

/*
 * The 3D store's maths: that its camera puts every point exactly where the 2D projection does (the
 * labels PixiJS draws over it depend on that), and which rings go on the floor.
 */

describe('lining up with the 2D projection', () => {
  const view = { width: 1440, height: 900 }
  const eye = new OrthographicCamera(-1, 1, 1, -1, 1, 200)
  eye.position.set(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z).multiplyScalar(80)
  eye.lookAt(0, 0, 0)

  it.each([
    { scale: 1, offsetX: 0, offsetY: 0 },
    { scale: 0.79, offsetX: 683, offsetY: 251 },
    { scale: 1.6, offsetX: -320.5, offsetY: 77 },
  ])('puts points where worldToScreen does, camera %o', (camera) => {
    Object.assign(eye, frustumFor(camera, view))
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    for (const [x, y, z] of [
      [0, 0, 0],
      [3, 7.5, 0],
      [14, 2, 118],
      [0.25, 9, 36],
    ]) {
      const flat = worldToScreen(x, y, z)
      const solid = new Vector3(x, rise(z), y).project(eye)
      expect(((solid.x + 1) / 2) * view.width).toBeCloseTo(
        flat.x * camera.scale + camera.offsetX,
        3
      )
      expect(((1 - solid.y) / 2) * view.height).toBeCloseTo(
        flat.y * camera.scale + camera.offsetY,
        3
      )
    }
  })

  it('holds things in front of the character, whichever way they face', () => {
    for (const [x, y] of [
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const expected = worldToScreen(x * HOLD.forward, y * HOLD.forward, HOLD.height + 2)
      const held = holdOffset(headingOf(x, y), 2)
      expect(held.x).toBeCloseTo(expected.x)
      expect(held.y).toBeCloseTo(expected.y)
    }
  })
})

describe('turning', () => {
  it('goes the short way round, and gets there', () => {
    const from = headingOf(-1, -1) // North-west, -135 degrees.
    const to = headingOf(1, -1) // North-east, 135 degrees: 90 away through north.
    expect(turnTowards(from, to, 16, false)).toBeLessThan(from)
    let heading = from
    for (let i = 0; i < 60; i++) heading = turnTowards(heading, to, 16, false)
    expect(Math.cos(heading - to)).toBeCloseTo(1, 4)
  })

  it('is at once with reduced motion', () => {
    expect(turnTowards(0, 2, 1, true)).toBe(2)
  })
})

describe('floor marks', () => {
  const customer: CustomerView = {
    id: 'c1',
    look: 0,
    x: 4,
    y: 8,
    facingX: 0,
    facingY: -1,
    moving: false,
    mood: 'happy',
    patience: 1,
    orderNumber: 1,
    opacity: 0.5,
  }
  const input = (over: Partial<FloorMarkInput>): FloorMarkInput => ({
    state: createGame(1),
    customers: [customer],
    focus: null,
    ticket: null,
    pings: [],
    pingColor: () => 0x123456,
    localId: 'p1',
    nowMs: 0,
    still: true,
    config: CONFIG,
    ...over,
  })

  it('has none with nothing to point at', () => {
    expect(planFloorMarks(input({}))).toEqual([])
  })

  it('rings the station in focus, in the warning colour when binning needs confirming', () => {
    const station = createGame(1).layout.stations.find((s) => s.type === 'disposalBin')
    if (!station) throw new Error('no bin')
    const at = { stationId: station.id, slot: null }
    const [mark] = planFloorMarks(input({ focus: { ...at, action: 'dispose' } }))
    expect(mark).toMatchObject({ x: station.x + 0.5, y: station.y + 0.5, color: PALETTE.focus })
    const [warning] = planFloorMarks(input({ focus: { ...at, action: 'confirmDispose' } }))
    expect(warning.color).toBe(PALETTE.focusWarning)
  })

  it('rings customers where they are drawn, and follows a ping on one', () => {
    const ping = {
      id: 1,
      from: 'p2' as const,
      self: false,
      target: { kind: 'customer' as const, customerId: 'c1' },
      message: null,
      alpha: 0.7,
    }
    const marks = planFloorMarks(input({ ticket: customer, pings: [ping] }))
    expect(marks).toMatchObject([
      { x: 4, y: 8, alpha: 0.5, color: PALETTE.ticketHighlight },
      { x: 4, y: 8, alpha: 0.7, color: 0x123456, scale: 1 },
    ])
  })
})

describe('the sun', () => {
  it('sinks over the day, always shining in from the south-west', () => {
    const length = (progress: number) => Math.hypot(...Object.values(sunAt(progress).shift))
    expect(length(0.5)).toBeGreaterThan(length(0))
    expect(length(1)).toBeGreaterThan(length(0.5))
    for (const progress of [-1, 0, 0.5, 1, 2]) {
      const { shift } = sunAt(progress)
      expect(shift.x).toBeGreaterThan(0)
      expect(shift.z).toBeLessThan(0)
    }
    expect(sunAt(2)).toEqual(sunAt(1))
  })
})

describe('the quality watch', () => {
  const run = (
    watch: ReturnType<typeof createQualityWatch>,
    from: number,
    ms: number,
    n: number
  ) => {
    let step = 0
    for (let i = 1; i <= n; i++) step = watch.frame(from + i * ms)
    return { step, now: from + n * ms }
  }

  it('keeps everything on while frames are quick, or only slow at the start', () => {
    const watch = createQualityWatch()
    const { now } = run(watch, 0, 60, 100)
    expect(run(watch, now, 16.7, 2000).step).toBe(0)
  })

  it('gives effects up one by one while frames are slow, and stops at the plainest', () => {
    const watch = createQualityWatch()
    const first = run(watch, 0, 40, 181)
    expect(first.step).toBe(1)
    expect(run(watch, first.now, 40, 2000).step).toBe(QUALITY_STEPS.length - 1)
  })

  it('tries again once frames have been quick for a while', () => {
    const watch = createQualityWatch()
    const slow = run(watch, 0, 40, 181)
    expect(run(watch, slow.now, 16.7, 1000).step).toBe(0)
  })

  it('ignores hidden tabs', () => {
    expect(run(createQualityWatch(), 0, 5000, 1000).step).toBe(0)
  })
})

describe('daylight from one time of day to another', () => {
  const FRAME = 1000 / 60
  /** Every frame of the light following `target`, starting from `from`. */
  const follow = (from: Daylight, target: DaylightTarget, ms: number) => {
    const frames = [from]
    for (let t = 0; t < ms; t += FRAME) {
      frames.push(stepDaylight(frames[frames.length - 1], target, FRAME, false))
    }
    return frames
  }
  /** The sun only ever changes places in the dark, and nothing jumps. */
  const expectSmooth = (frames: readonly Daylight[]) => {
    frames.slice(1).forEach((now, i) => {
      const before = frames[i]
      if (Math.abs(now.progress - before.progress) > 0.03 || now.night !== before.night) {
        expect(now.fade).toBe(0)
        expect(before.fade).toBeLessThan(0.05)
      }
      expect(Math.abs(now.fade - before.fade)).toBeLessThan(0.05)
      expect(Math.abs(now.evening - before.evening)).toBeLessThan(0.05)
    })
  }

  it('follows the clock at full strength through the day', () => {
    let light = daylightAt({ progress: 0, night: false })
    for (let progress = 0; progress <= 1; progress += 1 / 4800) {
      light = stepDaylight(light, { progress, night: false }, 50, false)
      expect(light).toMatchObject({ progress, fade: 1 })
    }
  })

  it('fades from the evening sun to the morning one for a new day, never jumping', () => {
    const target = { progress: 0, night: false }
    const frames = follow(daylightAt({ progress: 1, night: false }), target, 8000)
    expectSmooth(frames)
    expect(frames[frames.length - 1]).toEqual(daylightAt(target))
  })

  it('fades from sun to moon and back, though the clock moves on meanwhile', () => {
    const evening = daylightAt({ progress: 1, night: false })
    const up = follow(evening, { progress: 1, night: true }, 2000)
    expectSmooth(up)
    expect(up[up.length - 1]).toEqual(daylightAt({ progress: 1, night: true }))
    const down = follow(up[up.length - 1], { progress: 0, night: false }, 8000)
    expectSmooth(down)
    expect(down[down.length - 1]).toEqual(daylightAt({ progress: 0, night: false }))
  })

  it('is at once with reduced motion', () => {
    const target = { progress: 0, night: false }
    const evening = daylightAt({ progress: 1, night: false })
    expect(stepDaylight(evening, target, 1, true)).toEqual(daylightAt(target))
  })

  it('is at once on coming back to a hidden tab, never blinking off', () => {
    const before = daylightAt({ progress: 0.2, night: false })
    const target = { progress: 0.5, night: false }
    expect(stepDaylight(before, target, 10_000, false)).toEqual(daylightAt(target))
  })

  it('has a moon only at lights out', () => {
    const { lightsOut, ...lit } = AMBIENCE
    expect(moonlight(lightsOut)).toBe(1)
    for (const ambience of Object.values(lit)) expect(moonlight(ambience)).toBe(0)
  })
})
