import { OrthographicCamera, Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { CONFIG, createGame } from '@/src/sim'
import type { CustomerView } from '@/src/render/interpolate'
import { worldToScreen } from '@/src/render/iso'
import { AMBIENCE } from '@/src/render/lighting'
import { PALETTE } from '@/src/render/palette'
import { planFloorMarks, type FloorMarkInput } from '@/src/render/three/floorMarks'
import { createMirror, createReflections } from '@/src/render/three/reflections'
import {
  GRAPHICS_STEPS,
  QUALITY_STEPS,
  createQualityWatch,
  stretchesCrisply,
} from '@/src/render/three/quality'
import {
  HOLD,
  TOWARDS_CAMERA,
  frustumFor,
  headingOf,
  heldOffset,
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
      const ahead = { x: 0, y: rise(HOLD.height + 2), z: HOLD.forward }
      const held = heldOffset(headingOf(x, y), ahead)
      expect(held.x).toBeCloseTo(expected.x)
      expect(held.y).toBeCloseTo(expected.y)
      // And to their left: east when they face south.
      const left = heldOffset(headingOf(x, y), { x: 0.5, y: 0, z: 0 })
      const east = worldToScreen(y * 0.5, -x * 0.5, 0)
      expect(left.x).toBeCloseTo(east.x)
      expect(left.y).toBeCloseTo(east.y)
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
    stationRing: true,
    nowMs: 0,
    still: true,
    config: CONFIG,
    ...over,
  })

  it('has none with nothing to point at', () => {
    expect(planFloorMarks(input({}))).toEqual([])
  })

  it('leaves the station in focus to its glow, but in high contrast', () => {
    const station = createGame(1).layout.stations.find((s) => s.type === 'shelf')
    if (!station) throw new Error('no shelf')
    const focus = { stationId: station.id, slot: 0, action: 'pickUp' as const }
    expect(planFloorMarks(input({ focus, stationRing: false }))).toEqual([])
    const [ring] = planFloorMarks(input({ focus, stationRing: true }))
    expect(ring).toMatchObject({ width: station.width + 0.16, color: PALETTE.focus })
    // A customer in focus keeps their ring either way.
    const deliver = { stationId: 'c1', slot: null, action: 'deliver' as const }
    expect(planFloorMarks(input({ focus: deliver, stationRing: false }))).toMatchObject([
      { x: 4, y: 8, color: PALETTE.focus },
    ])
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
  /** A card that takes `base` ms a frame, and less with each step if `helps`. */
  const card =
    (base: number, helps = true) =>
    (step: number) =>
      helps ? base * (1 - 0.15 * step) : base
  const QUICK = () => 1000 / 60
  const PLAINEST = QUALITY_STEPS.length - 1

  /** Plays on for a while at a time; tells the step after each, and every change so far. */
  const game = () => {
    const watch = createQualityWatch()
    const changes: { step: number; resting: boolean }[] = []
    let [now, step] = [0, 0]
    const pass = (seconds: number, frameMs: (step: number) => number, resting = false) => {
      for (const end = now + seconds * 1000; now < end; now += frameMs(step)) {
        const next = watch.frame(now, resting)
        if (next !== step) changes.push({ step: next, resting })
        step = next
      }
      return step
    }
    return { pass, changes, skip: (ms: number) => (now += ms) }
  }

  it('keeps everything on while frames are quick, or only slow at the start', () => {
    const { pass, changes } = game()
    pass(1.5, card(60))
    pass(60, QUICK)
    expect(changes).toEqual([])
  })

  it('gives things up one by one on a card that stays too slow, and stops when it keeps up', () => {
    const slow = game()
    expect(slow.pass(60, card(70))).toBe(PLAINEST)
    expect(slow.changes.map((c) => c.step)).toEqual([1, 2, 3, 4])
    expect(game().pass(60, card(30))).toBe(2)
  })

  it('gives up sharpness when some frames come late, though most are in time', () => {
    const { pass, changes } = game()
    // Two in five frames miss their turn until less is drawn: 43 fps, but the middle frame is fine.
    let i = 0
    pass(60, (step) => (step < 2 && i++ % 5 < 2 ? 2000 / 60 : 1000 / 60))
    expect(changes.map((c) => c.step)).toEqual([1, 2])
  })

  it('keeps every effect at 50 fps', () => {
    expect(game().pass(120, () => 20)).toBe(2)
  })

  it('takes no notice of busy spells, however often they come', () => {
    const { pass, changes } = game()
    for (let i = 0; i < 20; i++) {
      pass(6, card(40, false))
      pass(8, QUICK)
    }
    expect(changes).toEqual([])
  })

  it('takes no notice of hitches or hidden tabs', () => {
    const { pass, skip, changes } = game()
    for (let i = 0; i < 100; i++) {
      pass(0.5, QUICK)
      skip(i % 10 === 0 ? 60_000 : 300)
    }
    expect(changes).toEqual([])
  })

  it('notices a card so slow that every frame is a hitch', () => {
    expect(game().pass(120, card(400))).toBe(PLAINEST)
  })

  it('brings everything back after a long busy spell, but only between days', () => {
    const { pass, changes } = game()
    expect(pass(60, card(60))).toBe(PLAINEST)
    expect(pass(180, QUICK)).toBe(PLAINEST)
    expect(pass(20, QUICK, true)).toBe(0)
    expect(pass(240, QUICK)).toBe(0)
    expect(changes.filter((c) => c.step === 0)).toEqual([{ step: 0, resting: true }])
  })

  it('tries a slow card again ever less often, going straight back to what it could do', () => {
    const { pass, changes } = game()
    const tries: number[] = []
    for (let day = 1; day <= 16; day++) {
      const before = changes.length
      pass(20, QUICK, true)
      if (changes.length > before) tries.push(day)
      expect(pass(240, card(30))).toBe(2)
    }
    expect(tries).toEqual([2, 4, 7, 12])
    // One step down and one more on the first day, then one change back per try.
    expect(changes.slice(2).map((c) => c.step)).toEqual(tries.flatMap(() => [0, 2]))
  })

  it('puts everything back for good if having less never helped', () => {
    const { pass, changes } = game()
    const capped = card(1000 / 30, false)
    expect(pass(120, capped)).toBe(PLAINEST)
    expect(pass(20, capped, true)).toBe(0)
    changes.length = 0
    for (let day = 0; day < 5; day++) {
      pass(240, capped)
      pass(20, capped, true)
    }
    expect(changes).toEqual([])
  })

  it('never takes a busier store for effects that make no difference', () => {
    const { pass } = game()
    const weak = (ms: readonly number[]) => (step: number) => ms[step]
    const [quiet, busy] = [weak([50, 45, 40, 36, 30]), weak([78, 70, 62, 55, 46])]
    for (let day = 0; day < 6; day++) {
      pass(20, quiet, true)
      pass(90, quiet)
      expect(pass(90, busy)).toBe(PLAINEST)
    }
  })

  it('passes over steps that change nothing on a plain screen', () => {
    const watch = createQualityWatch()
    const seen = new Set<number>()
    for (let ms = 0; ms < 60_000; ms += 40) seen.add(watch.frame(ms, false, 1))
    expect([...seen]).toEqual([0, 3, 4])
  })

  it('carries on where it was after a fixed choice, which it is not asked during', () => {
    const { pass, changes, skip } = game()
    pass(30, () => 1000 / 60)
    skip(10 * 60_000)
    pass(30, () => 1000 / 60)
    expect(changes).toEqual([])
  })

  it('finds that out before the store opens, if it can', () => {
    expect(game().pass(25, card(1000 / 30, false), true)).toBe(0)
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

describe('the graphics setting and the stretch to the screen', () => {
  it('has a step for each choice but automatic, plainer each time', () => {
    const { auto, high, medium, low } = GRAPHICS_STEPS
    expect(auto).toBeNull()
    expect(high).toBe(0)
    expect(medium).toBeGreaterThan(high)
    expect(low).toBe(QUALITY_STEPS.length - 1)
  })

  it('takes care over a big stretch only, and never at the plainest', () => {
    const { high, medium, low } = GRAPHICS_STEPS
    expect(stretchesCrisply(medium, 2)).toBe(true)
    expect(stretchesCrisply(medium, 1)).toBe(false)
    for (const screen of [1, 2, 3]) expect(stretchesCrisply(high, screen)).toBe(false)
    expect(stretchesCrisply(low, 2)).toBe(false)
  })
})

describe('reflections drawn a frame ago', () => {
  it('still line up after the camera has moved and zoomed', () => {
    const view = { width: 1440, height: 900 }
    const eyeFor = (camera: { scale: number; offsetX: number; offsetY: number }) =>
      Object.assign(new OrthographicCamera(), frustumFor(camera, view))
    const mirror = createMirror()
    const nothing = () => {}
    const renderer = {
      getClearAlpha: () => 1,
      setClearAlpha: nothing,
      setRenderTarget: nothing,
      clear: nothing,
      render: (_: Scene, camera: OrthographicCamera) => {
        drawn = camera.clone()
      },
    }
    let drawn = new OrthographicCamera()
    const reflections = createReflections(renderer as never, mirror)
    const before = eyeFor({ scale: 0.8, offsetX: 600, offsetY: 100 })
    const after = eyeFor({ scale: 0.9, offsetX: 560, offsetY: 140 })
    reflections.setSize(view.width, view.height)
    // Where a spot in front of the camera is in its mirror view: upside down.
    const seen = (eye: OrthographicCamera, x: number, y: number) => [
      (x - eye.left) / (eye.right - eye.left),
      (eye.top - y) / (eye.top - eye.bottom),
    ]
    reflections.render(new Scene(), before, [])
    for (const eye of [before, after]) {
      reflections.fit(eye)
      const [sx, sy, dx, dy] = mirror.uMirrorFit.value.toArray()
      for (const [x, y] of [
        [0, 0],
        [5, -3],
        [-4, 6],
      ]) {
        const [u, v] = seen(eye, x, y)
        expect(u * sx + dx).toBeCloseTo((x - drawn.left) / (drawn.right - drawn.left))
        expect(v * sy + dy).toBeCloseTo((-y - drawn.bottom) / (drawn.top - drawn.bottom))
      }
    }
  })

  it('keep their pixels in place on the floor as the camera moves, and cover all it sees', () => {
    const view = { width: 1440, height: 900 }
    const drawn: OrthographicCamera[] = []
    const nothing = () => {}
    let size = { width: 0, height: 0 }
    const renderer = {
      getClearAlpha: () => 1,
      setClearAlpha: nothing,
      setRenderTarget: (target: typeof size | null) => (size = target ?? size),
      clear: nothing,
      render: (_: Scene, camera: OrthographicCamera) => drawn.push(camera.clone()),
    }
    const reflections = createReflections(renderer as never, createMirror())
    reflections.setSize(view.width, view.height)
    for (const offsetX of [600, 600.4, 613.7, 688.1]) {
      const eye = Object.assign(
        new OrthographicCamera(),
        frustumFor({ scale: 0.8, offsetX, offsetY: offsetX / 3 }, view)
      )
      reflections.render(new Scene(), eye, [])
      const { left, right, top, bottom } = drawn.at(-1)!
      expect(left).toBeLessThanOrEqual(eye.left)
      expect(right).toBeGreaterThanOrEqual(eye.right)
      expect(bottom).toBeLessThanOrEqual(-eye.top)
      expect(top).toBeGreaterThanOrEqual(-eye.bottom)
      // Moved by whole blocks of eight of its pixels, or not at all.
      const block = ((right - left) / size.width) * 8
      const moved = (left - drawn[0].left) / block
      expect(moved).toBeCloseTo(Math.round(moved), 6)
      const tall = ((top - bottom) / size.height) * 8
      const rose = (bottom - drawn[0].bottom) / tall
      expect(rose).toBeCloseTo(Math.round(rose), 6)
    }
  })
})
