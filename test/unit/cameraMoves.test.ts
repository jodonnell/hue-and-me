// @vitest-environment node
import { OrthographicCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { applyCamera, chooseCamera, easeCamera, type Camera } from '@/src/render/camera'
import {
  CAMERA_MOVES,
  cameraPull,
  createLightsOutMemory,
  pullBackMs,
  pullCamera,
  pullCentre,
  type PullTimes,
} from '@/src/render/cameraMoves'
import { CLOSING, createClosingClock, lampsOutEnd, lampsOutTimes } from '@/src/render/closing'
import { worldToScreen } from '@/src/render/iso'
import { cameraTargets, playArea } from '@/src/render/playArea'
import { TOWARDS_CAMERA, frustumFor, rise } from '@/src/render/three/space'
import {
  CONFIG,
  createStoreLayout,
  expansionRows,
  secondsToTicks,
  type DayPhase,
  type DayState,
} from '@/src/sim'

/*
 * The camera's moments (characters 8.1 and 8.2): when it moves and how far, and that the labels
 * drawn through the moved camera stay on the 3D store at every point of both moves.
 */

const msPerTick = 1000 / CONFIG.tickRate
const countdown = secondsToTicks(CONFIG.days.countdownSeconds, CONFIG)
const pullMs = pullBackMs(
  lampsOutEnd(lampsOutTimes(createStoreLayout(CONFIG.store))),
  CLOSING.darkMs
)

const day = (phase: DayPhase, ticksLeft: number | null): Pick<DayState, 'phase' | 'ticksLeft'> => ({
  phase,
  ticksLeft,
})
const times = (over: Partial<PullTimes> = {}): PullTimes => ({
  gameMs: 0,
  lightsOutMs: null,
  pullMs,
  off: false,
  ...over,
})

/** The pull drawn at `tick` (whole) of a countdown that started at tick 100. */
function inCountdown(tick: number): number {
  const ticksLeft = countdown - (tick - 100)
  return cameraPull(
    day('beforeOpening', ticksLeft),
    tick,
    times({ gameMs: tick * msPerTick }),
    CONFIG
  )
}

/** The pull `sinceMs` after lights went out at 5 s, at `phase`. */
function afterLightsOut(sinceMs: number, phase: DayPhase = 'lightsOut'): number {
  return cameraPull(
    day(phase, phase === 'lightsOut' ? 60 : null),
    400,
    times({ gameMs: 5000 + sinceMs, lightsOutMs: 5000 }),
    CONFIG
  )
}

describe('when the camera moves (8.1, 8.2)', () => {
  it('never moves while the store is open or after hours', () => {
    for (const phase of ['open', 'afterHours'] as const) {
      for (const lightsOutMs of [null, 0]) {
        expect(cameraPull(day(phase, 50), 1000, times({ gameMs: 900, lightsOutMs }), CONFIG)).toBe(
          0
        )
      }
    }
  })

  it('stays in the play view with reduced motion, in high contrast and in the tutorial', () => {
    for (const phase of ['beforeOpening', 'lightsOut', 'results'] as const) {
      expect(cameraPull(day(phase, null), 0, times({ off: true }), CONFIG)).toBe(0)
      expect(cameraPull(day(phase, 10), 0, times({ off: true, lightsOutMs: 0 }), CONFIG)).toBe(0)
    }
  })

  it('pulls back slowly from lights out, as the lamps go out, and holds there', () => {
    expect(afterLightsOut(0)).toBe(0)
    let last = 0
    for (let ms = 50; ms <= pullMs + 500; ms += 50) {
      const pull = afterLightsOut(ms)
      expect(pull).toBeGreaterThanOrEqual(last)
      // Slowly: no more than a twentieth of the way in a 50 ms step.
      expect(pull - last).toBeLessThan(0.05)
      last = pull
    }
    expect(afterLightsOut(pullMs)).toBe(1)
    // Starting and ending gently.
    expect(afterLightsOut(100)).toBeLessThan(0.01)
    expect(1 - afterLightsOut(pullMs - 100)).toBeLessThan(0.01)
    // It lasts until the results' light comes up, the lamps all out before then.
    expect(pullMs).toBeGreaterThanOrEqual(CAMERA_MOVES.leastPullMs)
    expect(pullMs).toBeGreaterThan(lampsOutEnd(lampsOutTimes(createStoreLayout(CONFIG.store))))
  })

  it('carries on into the results without a jump, and is back already at results not seen come', () => {
    for (const ms of [0, 300, 1200, pullMs]) {
      expect(afterLightsOut(ms, 'results')).toBe(afterLightsOut(ms, 'lightsOut'))
    }
    expect(cameraPull(day('results', null), 400, times({ gameMs: 9e6 }), CONFIG)).toBe(1)
  })

  it('holds back through the morning, then pushes in during the countdown, settled by its end', () => {
    expect(cameraPull(day('beforeOpening', null), 50, times({ gameMs: 2500 }), CONFIG)).toBe(1)
    expect(inCountdown(100)).toBe(1)
    let last = 1
    for (let tick = 101; tick <= 100 + countdown; tick++) {
      const pull = inCountdown(tick)
      expect(pull).toBeLessThanOrEqual(last)
      last = pull
    }
    const settled = 100 + Math.ceil(countdown * CAMERA_MOVES.pushEnds)
    expect(inCountdown(settled)).toBe(0)
    expect(inCountdown(100 + countdown)).toBe(0)
    // Half way through the push, half way in.
    const half = 100 + (countdown * CAMERA_MOVES.pushEnds) / 2
    expect(inCountdown(half)).toBeCloseTo(0.5, 5)
  })

  it('goes by the countdown’s own timer, so a screen that joins part way sees that point', () => {
    // Drawn between ticks: the same pull at the same game time, whichever state it's drawn from.
    const at = 100 + 23.5
    const fromEarlier = cameraPull(
      day('beforeOpening', countdown - 23),
      123,
      times({ gameMs: at * msPerTick }),
      CONFIG
    )
    const fromLater = cameraPull(
      day('beforeOpening', countdown - 24),
      124,
      times({ gameMs: at * msPerTick }),
      CONFIG
    )
    expect(fromEarlier).toBeCloseTo(fromLater, 10)
    expect(fromEarlier).toBeGreaterThan(0)
    expect(fromEarlier).toBeLessThan(1)
  })
})

/** One step of a day as the game goes through it: a phase for so many ticks. */
interface Step {
  phase: DayPhase
  ticks: number
  number?: number
  /** The countdown (before opening) or the lights-out timer's ticks left at its start. */
  ticksLeft?: number
}

/**
 * The pull drawn each frame (60 a second) through `steps`, as the game view works it out: the
 * closing clock, the lights-out memory and `cameraPull`, from a screen that's seen it all along
 * (or joins at `joinAt`, a tick).
 */
function pullsThrough(
  steps: Step[],
  joinAt = 0
): { tick: number; phase: DayPhase; pull: number }[] {
  const states: { tick: number; day: DayState }[] = []
  let tick = 1000
  for (const { phase, ticks, number = 1, ticksLeft } of steps) {
    for (let i = 0; i < ticks; i++) {
      const left = ticksLeft === undefined ? null : Math.max(0, ticksLeft - i)
      states.push({
        tick: tick++,
        day: {
          ...({} as DayState),
          number,
          phase,
          ticksLeft: left,
          stats: {} as DayState['stats'],
        },
      })
    }
  }
  const clock = createClosingClock(CONFIG)
  const memory = createLightsOutMemory()
  const out = []
  for (let t = joinAt; t < states.length - 1; t += CONFIG.tickRate / 60) {
    const i = Math.floor(t)
    const state = states[i + 1]
    const gameMs = (states[i].tick + (t - i)) * msPerTick
    const closed = clock.update(state)
    const lightsOutMs = memory.update(state, closed.lightsOutMs, gameMs)
    const pull = cameraPull(state.day, state.tick, times({ gameMs, lightsOutMs }), CONFIG)
    out.push({ tick: state.tick, phase: state.day.phase, pull })
  }
  return out
}

/** The biggest change of pull from one frame to the next. */
function biggestStep(pulls: { pull: number }[]): number {
  let most = 0
  for (let i = 1; i < pulls.length; i++)
    most = Math.max(most, Math.abs(pulls[i].pull - pulls[i - 1].pull))
  return most
}

describe('moves cut short (8.1, 8.2)', () => {
  /** The most a full move changes in a frame: its steepest point, slow at both ends. */
  const normal = ((Math.PI / 2) * (1000 / 60)) / Math.min(pullMs, 3000 * CAMERA_MOVES.pushEnds)
  const lightsOut = secondsToTicks(CONFIG.days.lightsOutSeconds, CONFIG)
  const emptyStoreDay = (resultsTicks: number, morningTicks: number): Step[] => [
    { phase: 'open', ticks: 20, ticksLeft: 500 },
    { phase: 'afterHours', ticks: 20, ticksLeft: 100 },
    // An empty store: the results a tick after lights out.
    { phase: 'lightsOut', ticks: 1, ticksLeft: lightsOut },
    { phase: 'results', ticks: resultsTicks },
    { phase: 'beforeOpening', ticks: morningTicks, number: 2 },
    { phase: 'beforeOpening', ticks: countdown + 1, number: 2, ticksLeft: countdown },
    { phase: 'open', ticks: 20, number: 2, ticksLeft: 500 },
  ]

  it('carries the pull back on into the morning when the results go on half a second in', () => {
    const pulls = pullsThrough(emptyStoreDay(CONFIG.tickRate / 2, 3 * CONFIG.tickRate))
    expect(biggestStep(pulls)).toBeLessThanOrEqual(normal * 1.05)
    const morning = pulls.filter((p) => p.phase === 'beforeOpening')
    // Still pulling back as the morning starts, and all the way back before the countdown.
    expect(morning[0].pull).toBeLessThan(0.2)
    expect(Math.max(...morning.map((p) => p.pull))).toBe(1)
    expect(pulls.filter((p) => p.phase === 'open').every((p) => p.pull === 0)).toBe(true)
  })

  it('pushes in from where the pull got to when the store opens straight after', () => {
    const pulls = pullsThrough(emptyStoreDay(CONFIG.tickRate / 2, 2))
    expect(biggestStep(pulls)).toBeLessThanOrEqual(normal * 1.05)
    // Never all the way back, so the push in starts from where the pull got to.
    expect(Math.max(...pulls.map((p) => p.pull))).toBeLessThan(0.9)
    expect(pulls.filter((p) => p.phase === 'open').every((p) => p.pull === 0)).toBe(true)
  })

  it('sees the wide view on joining in the morning, and pushes in from there', () => {
    const steps = emptyStoreDay(CONFIG.tickRate / 2, 3 * CONFIG.tickRate)
    const morningAt = 20 + 20 + 1 + CONFIG.tickRate / 2 + 5
    const pulls = pullsThrough(steps, morningAt)
    expect(pulls[0].phase).toBe('beforeOpening')
    expect(pulls[0].pull).toBe(1)
    expect(biggestStep(pulls)).toBeLessThanOrEqual(normal * 1.05)
  })

  it('forgets the lights going out at a new game or another day', () => {
    const memory = createLightsOutMemory()
    const at = (number: number, phase: DayPhase) => ({ day: { number, phase } })
    expect(memory.update(at(3, 'lightsOut'), 9000, 9000)).toBe(9000)
    expect(memory.update(at(3, 'results'), null, 9500)).toBe(9000)
    expect(memory.update(at(4, 'beforeOpening'), null, 9900)).toBe(9000)
    // A new game: its time starts again.
    expect(memory.update(at(4, 'beforeOpening'), null, 100)).toBeNull()
    memory.update(at(3, 'lightsOut'), 9000, 9000)
    // A day further on (a save loaded), or the store open.
    expect(memory.update(at(6, 'beforeOpening'), null, 9900)).toBeNull()
    memory.update(at(3, 'lightsOut'), 9000, 9000)
    expect(memory.update(at(4, 'open'), null, 9900)).toBeNull()
    expect(memory.update(at(4, 'beforeOpening'), null, 9900)).toBeNull()
  })
})

describe('pulling the camera back', () => {
  const view = { width: 1440, height: 900 }
  const layout = createStoreLayout(CONFIG.store)
  const grown = createStoreLayout({ ...CONFIG.store, rows: expansionRows(4, CONFIG) })
  const insets = { top: 90, right: 0, bottom: 60, left: 0 }

  /** The play view the game has for `l` in `size`, following a player at `focus` if it grows. */
  function playView(l: typeof layout, size = view, zoomedOut = false) {
    const home = cameraTargets(layout)
    const map = cameraTargets(l)
    const focus = worldToScreen(6, 5, 50)
    const chosen = chooseCamera({
      map: map.bounds,
      mapPlay: map.play,
      mapArea: playArea(l).polygon,
      home: home.bounds,
      homePlay: home.play,
      homeArea: playArea(layout).polygon,
      view: size,
      margin: 24,
      insets,
      focus,
      zoomedOut,
    })
    return { ...chosen, play: map.play, focus }
  }

  it('changes nothing at 0, and draws the store a tenth smaller at 1', () => {
    const { camera, play } = playView(layout)
    const centre = pullCentre(camera, play, null, false)
    expect(pullCamera(camera, 0, centre)).toEqual(camera)
    expect(pullCamera(camera, 1, centre).scale).toBeCloseTo(camera.scale * (1 - CAMERA_MOVES.back))
  })

  it('keeps the whole store centred where it was, and off the HUD', () => {
    for (const size of [view, { width: 390, height: 844 }, { width: 2560, height: 1080 }]) {
      const { camera, play, following } = playView(layout, size)
      expect(following).toBe(false)
      const centre = pullCentre(camera, play, null, following)
      const middle = { x: play.x + play.width / 2, y: play.y + play.height / 2 }
      for (const pull of [0.3, 1]) {
        const back = pullCamera(camera, pull, centre)
        const seen = applyCamera(back, middle)
        expect(seen.x).toBeCloseTo(centre.x, 6)
        expect(seen.y).toBeCloseTo(centre.y, 6)
        // Smaller about its middle, so the play area stays inside where it was.
        const corner = applyCamera(back, { x: play.x, y: play.y })
        const far = applyCamera(back, { x: play.x + play.width, y: play.y + play.height })
        const was = applyCamera(camera, { x: play.x, y: play.y })
        const wasFar = applyCamera(camera, { x: play.x + play.width, y: play.y + play.height })
        expect(corner.x).toBeGreaterThan(was.x)
        expect(corner.y).toBeGreaterThan(was.y)
        expect(far.x).toBeLessThan(wasFar.x)
        expect(far.y).toBeLessThan(wasFar.y)
      }
    }
  })

  it('keeps a followed player where they are on screen, and respects the zoom key', () => {
    const { camera, play, following, focus } = playView(grown)
    expect(following).toBe(true)
    const centre = pullCentre(camera, play, focus, following)
    const before = applyCamera(camera, focus)
    const after = applyCamera(pullCamera(camera, 1, centre), focus)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
    // Zoomed out, the move is a tenth smaller than the whole store, not than the followed view.
    const whole = playView(grown, view, true)
    expect(whole.following).toBe(false)
    const back = pullCamera(whole.camera, 1, pullCentre(whole.camera, play, focus, false))
    expect(back.scale).toBeCloseTo(whole.camera.scale * (1 - CAMERA_MOVES.back))
  })

  it('makes nothing: it fills in the camera and centre it is given', () => {
    const { camera, play } = playView(layout)
    const centre = { x: 0, y: 0 }
    const out: Camera = { scale: 0, offsetX: 0, offsetY: 0 }
    expect(pullCentre(camera, play, null, false, centre)).toBe(centre)
    expect(pullCamera(camera, 0.5, centre, out)).toBe(out)
  })

  describe('lines the labels up with the 3D store at every point of both moves', () => {
    const eye = new OrthographicCamera(-1, 1, 1, -1, 1, 200)
    eye.position.set(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z).multiplyScalar(80)
    eye.lookAt(0, 0, 0)
    /** Points on the floor, on machines, and up at the badges and bubbles. */
    const points = [
      [0, 0, 0],
      [3, 7.5, 0],
      [14, 2, 118],
      [6.5, 5, 64],
      [0.25, 9, 36],
    ]

    it.each([
      { name: 'the starting store, 1440×900', l: layout, size: view, zoomedOut: false },
      { name: 'the starting store, 390×844', l: layout, size: { width: 390, height: 844 } },
      { name: 'a wide window', l: layout, size: { width: 2560, height: 1080 } },
      { name: 'an expanded store, followed', l: grown, size: view },
      { name: 'an expanded store, zoomed out', l: grown, size: view, zoomedOut: true },
    ])('$name', ({ l, size, zoomedOut = false }) => {
      const { camera: fitted, play, following, focus } = playView(l, size, zoomedOut)
      const centre = pullCentre(fitted, play, focus, following)
      // Through the countdown and the pull back, frame by frame (a tick is three 16.7 ms frames),
      // the camera easing as the game's.
      let shown: Camera | null = null
      const frames: number[] = []
      for (let tick = 100; tick <= 100 + countdown; tick += 1 / 3) frames.push(inCountdown(tick))
      const opening = frames.length
      for (let ms = 0; ms <= pullMs; ms += 1000 / 60) frames.push(afterLightsOut(ms))
      frames.forEach((pull, i) => {
        shown = easeCamera(shown, pullCamera(fitted, pull, centre), 1000 / 60)
        // Settled on the play view by the time the doors open.
        if (i === opening - 1) expect(shown).toEqual(fitted)
        // With a shake on top, as the label layer has it.
        const drawn = { ...shown, offsetX: shown.offsetX + 3.5, offsetY: shown.offsetY - 2 }
        Object.assign(eye, frustumFor(drawn, size))
        eye.updateProjectionMatrix()
        eye.updateMatrixWorld()
        for (const [x, y, z] of points) {
          const flat = applyCamera(drawn, worldToScreen(x, y, z))
          const solid = new Vector3(x, rise(z), y).project(eye)
          expect(((solid.x + 1) / 2) * size.width).toBeCloseTo(flat.x, 3)
          expect(((1 - solid.y) / 2) * size.height).toBeCloseTo(flat.y, 3)
        }
      })
    })
  })
})
