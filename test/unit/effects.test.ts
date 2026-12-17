// @vitest-environment node
import {
  ART_HEIGHTS,
  EFFECTS_CONFIG,
  MIXER_CANISTER_TOP,
  bounceAt,
  createEffectTracker,
  effectDuration,
  effectEvents,
  hammerBlowTicks,
  mixerCanisterSpots,
  pourPoint,
  pourStreams,
  slotSpot,
  type EffectEvent,
} from '@/src/render'
import { CONFIG, canChange, shakeTicks, type Can, type Customer, type GameState } from '@/src/sim'
import { openGame, testCan } from './simHelpers'

const SCALE = CONFIG.positionScale
const FULL_WHITE = { white: 4, yellow: 0, blue: 0, red: 0, black: 0 }

function customer(id: string, patch: Partial<Customer> = {}): Customer {
  return {
    id,
    look: 0,
    x: 3 * SCALE,
    y: 9 * SCALE,
    tile: { x: 3, y: 9 },
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'waiting',
    patience: 900,
    patienceTotal: 900,
    ordering: null,
    orderNumber: 1,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

const later = (state: GameState, patch: Partial<GameState>, ticks = 1): GameState => ({
  ...state,
  ...patch,
  tick: state.tick + ticks,
})

const base = { ...openGame(1), tick: 100 }
const inHands = (id: string, patch: Partial<Can> = {}) =>
  testCan(id, { kind: 'player', playerId: 'p1' }, { sheen: 'matte', ...patch })
const inSlot = (id: string, stationId: string, patch: Partial<Can> = {}) =>
  testCan(id, { kind: 'slot', stationId, slot: 0 }, { sheen: 'matte', ...patch })
const station = (state: GameState, id: string) => {
  const found = state.layout.stations.find((s) => s.id === id)
  if (!found) throw new Error(id)
  return found
}
const kinds = (events: EffectEvent[]) => events.map((e) => e.kind)

describe('canChange (shared by sounds and effects)', () => {
  it('tells pickups, put-downs, lids, seals, pours and shakes apart', () => {
    const held = inHands('can-1', { ounces: FULL_WHITE, state: 'mixing' })
    const lidded = inSlot('can-1', 'lid-station-1', { ounces: FULL_WHITE, state: 'looseLid' })
    expect(canChange(held, lidded)).toMatchObject({ putDownBy: 'p1', lidded: true })
    expect(canChange(lidded, held)).toMatchObject({ pickedUpBy: 'p1', putDownBy: null })
    expect(canChange(undefined, held)).toMatchObject({ pickedUpBy: 'p1', lidded: false })
    const sealed = { ...lidded, state: 'sealed' as const }
    expect(canChange(lidded, sealed)).toMatchObject({ sealed: true, putDownBy: null })
    // 8.1: at the base station, water pours; a scoop of powder is a sheen going in.
    const empty = inSlot('can-2', 'base-station', { sheen: null })
    const watered = { ...empty, state: 'base' as const, water: 1 }
    expect(canChange(empty, watered)).toMatchObject({ poured: true, sheenAdded: false })
    const scooped = { ...watered, scoops: 1 }
    expect(canChange(watered, scooped)).toMatchObject({ poured: false, sheenAdded: true })
    const pigment = { ...scooped, state: 'mixing' as const, ounces: { ...FULL_WHITE, white: 1 } }
    expect(canChange(scooped, pigment)).toMatchObject({ poured: true, sheenAdded: false })
    const shaking = inSlot('can-3', 'shaker-1', { state: 'shaking', shakeTicks: 0 })
    const done = { ...shaking, shakeTicks: shakeTicks(CONFIG) }
    expect(canChange(shaking, done).shaken).toBe(true)
    expect(canChange(done, { ...done, shakeTicks: done.shakeTicks + 1 }).shaken).toBe(false)
  })
})

describe('effect events from state changes', () => {
  it('fires nothing without a previous state, for the same or an older state, or across days', () => {
    const next = later(base, { cans: [inSlot('can-1', 'front-counter')] })
    expect(effectEvents(null, next)).toEqual([])
    expect(effectEvents(next, next)).toEqual([])
    expect(effectEvents(next, base)).toEqual([])
    const before = { ...base, cans: [inHands('can-1')] }
    const nextDay = later(before, {
      cans: [inSlot('can-1', 'front-counter')],
      day: { ...base.day, number: base.day.number + 1 },
    })
    expect(effectEvents(before, nextDay)).toEqual([])
  })

  it('bounces a can put down into a slot, where it lands, but not one picked up', () => {
    const before = { ...base, cans: [inHands('can-1')] }
    const after = later(before, { cans: [inSlot('can-1', 'front-counter')] })
    const events = effectEvents(before, after)
    expect(events).toEqual([
      {
        kind: 'bounce',
        canId: 'can-1',
        spot: slotSpot(station(base, 'front-counter'), 0),
      },
    ])
    expect(effectEvents(after, later(after, { cans: [inHands('can-1')] }))).toEqual([])
  })

  it('throws sparks at each mallet blow, not between blows or at an auto-lid hammer', () => {
    const blow = hammerBlowTicks(CONFIG)
    const lid = (ticks: number) =>
      inSlot('can-1', 'lid-station-1', {
        ounces: FULL_WHITE,
        state: 'hammering',
        hammerTicks: ticks,
      })
    const before = { ...base, cans: [lid(blow - 1)] }
    const struck = later(before, { cans: [lid(blow)] })
    expect(kinds(effectEvents(before, struck))).toEqual(['sparks'])
    expect(effectEvents(struck, later(struck, { cans: [lid(blow + 1)] }))).toEqual([])
    const auto = {
      ...base.layout,
      stations: base.layout.stations.map((s) =>
        s.id === 'lid-station-1' ? { ...s, machine: 'autoLidHammer' as const } : s
      ),
    }
    const autoBefore = { ...before, layout: auto }
    expect(effectEvents(autoBefore, later(autoBefore, { cans: [lid(blow)] }))).toEqual([])
  })

  it('pops a checkmark once when a lid is hammered shut (and drops the lid) and when a can finishes shaking', () => {
    const hammering = inSlot('can-1', 'lid-station-1', {
      ounces: FULL_WHITE,
      state: 'hammering',
      hammerTicks: 1,
    })
    const before = { ...base, cans: [hammering] }
    const sealed = later(before, { cans: [{ ...hammering, state: 'sealed' }] })
    const events = effectEvents(before, sealed)
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ kind: 'check', key: 'sealed:can-1', canId: 'can-1' })
    // 4.1: the lid drops flush on the same blow, at the can's top.
    const lidAt = slotSpot(station(before, 'lid-station-1'), 0)
    expect(events[1]).toEqual({
      kind: 'shut',
      key: 'shut:can-1',
      canId: 'can-1',
      spot: { ...lidAt, z: lidAt.z + ART_HEIGHTS.can },
    })

    const total = shakeTicks(CONFIG)
    const shaking = (ticks: number) =>
      inSlot('can-2', 'shaker-1', { ounces: FULL_WHITE, state: 'shaking', shakeTicks: ticks })
    const running = { ...base, cans: [shaking(total - 1)] }
    const done = later(running, { cans: [shaking(total)] })
    expect(effectEvents(running, done)).toMatchObject([{ kind: 'check', key: 'shaken:can-2' }])
    expect(effectEvents(done, later(done, {}))).toEqual([])
  })

  it('pops a checkmark over a customer leaving with their paint, not one leaving angry', () => {
    const waiting = { ...base, customers: [customer('customer-1'), customer('customer-2')] }
    const leave = later(waiting, {
      customers: [
        customer('customer-1', { phase: 'leaving', exit: 'happy' }),
        customer('customer-2', { phase: 'leaving', exit: 'angry' }),
      ],
    })
    expect(effectEvents(waiting, leave)).toEqual([
      {
        kind: 'check',
        key: 'served:customer-1',
        spot: { x: 3, y: 9, z: EFFECTS_CONFIG.checkAboveCustomer },
      },
    ])
    // Walking on out is not a second one.
    expect(effectEvents(leave, later(leave, {}))).toEqual([])
  })
})

describe('effect tracker', () => {
  const before = { ...base, cans: [inHands('can-1')] }
  const placed = later(before, { cans: [inSlot('can-1', 'front-counter')] })

  it('starts effects from the second state on, and drops them when they end', () => {
    const tracker = createEffectTracker()
    expect(tracker.update(before, 0)).toEqual([])
    const active = tracker.update(placed, 10)
    expect(active.map((a) => [a.event.kind, a.startMs])).toEqual([['bounce', 10]])
    expect(tracker.update(placed, 10 + effectDuration('bounce') - 1)).toHaveLength(1)
    expect(tracker.update(placed, 10 + effectDuration('bounce'))).toHaveLength(0)
  })

  it('never replays a once-only event, and takes a long gap in silently', () => {
    const tracker = createEffectTracker()
    const hammering = inSlot('can-2', 'lid-station-1', {
      ounces: FULL_WHITE,
      state: 'hammering',
      hammerTicks: 1,
    })
    const a = { ...base, cans: [hammering] }
    const sealed = later(a, { cans: [{ ...hammering, state: 'sealed' }] })
    tracker.update(a, 0)
    expect(tracker.update(sealed, 1).map((e) => e.event.kind)).toEqual(['check', 'shut'])
    // The same change again (a guest's snapshots arriving twice over) shows nothing new.
    tracker.update(later(a, {}, 2), 2)
    expect(tracker.update(later(sealed, {}, 2), 3)).toHaveLength(2)

    const fresh = createEffectTracker()
    fresh.update(before, 0)
    const far = later(before, { cans: [inSlot('can-1', 'front-counter')] }, 41)
    expect(fresh.update(far, 1)).toEqual([])
  })

  it('keeps one bounce per can and at most maxActive effects', () => {
    const tracker = createEffectTracker()
    let state: GameState = before
    tracker.update(state, 0)
    for (let i = 0; i < 3; i++) {
      state = later(state, { cans: [inSlot('can-1', 'front-counter')] })
      tracker.update(state, i)
      state = later(state, { cans: [inHands('can-1')] })
      tracker.update(state, i)
    }
    expect(tracker.update(state, 3)).toHaveLength(1)

    const many = createEffectTracker()
    const count = EFFECTS_CONFIG.maxActive + 5
    const held = Array.from({ length: count }, (_, i) => inHands(`can-${i}`))
    const down = held.map((c) => inSlot(c.id, 'front-counter'))
    many.update({ ...base, cans: held }, 0)
    expect(many.update(later(base, { cans: down }), 1)).toHaveLength(EFFECTS_CONFIG.maxActive)
  })
})

describe('poured paint and bounces', () => {
  it('arcs paint from the pouring ingredient’s canister into the can while a mixer pours', () => {
    // A player at the mixer's panel holding Blue's canister.
    const lock = {
      stationId: 'mixer-1',
      slot: 0,
      canId: 'can-1',
      pouring: 'blue' as const,
      flow: { ingredient: 'blue' as const, level: 1000 },
    }
    const pouring = {
      ...base,
      players: base.players.map((p, i) => (i === 0 ? { ...p, mixerLock: lock } : p)),
    }
    const mixer = station(base, 'mixer-1')
    // Blue's canister among the unlocked ones, in order, on the two-tile mixer.
    const shown = CONFIG.ingredients.filter((i) => pouring.unlocks.ingredients.includes(i.id))
    const blueIndex = shown.findIndex((i) => i.id === 'blue')
    const canister = mixerCanisterSpots(shown.length, mixer.width, mixer.height)[blueIndex]
    const can = slotSpot(mixer, 0)
    const [stream] = pourStreams(pouring)
    expect(pourStreams(pouring)).toHaveLength(1)
    expect(stream).toEqual({
      stationId: 'mixer-1',
      from: {
        x: mixer.x + canister.u,
        y: mixer.y + canister.v,
        z: MIXER_CANISTER_TOP,
      },
      to: { ...can, z: can.z + ART_HEIGHTS.can },
      ingredient: 'blue',
      color: CONFIG.ingredients[blueIndex].swatch,
      flow: 1,
    })
    // 5.11: the stream follows the eased flow (thinner while it speeds up or trails off).
    const slowing = {
      ...pouring,
      players: pouring.players.map((p, i) =>
        i === 0
          ? { ...p, mixerLock: { ...lock, flow: { ingredient: 'blue' as const, level: 250 } } }
          : p
      ),
    }
    expect(pourStreams(slowing)[0].flow).toBe(0.25)
    // The arc starts at the canister, ends in the can and rises over both on the way.
    const at = (k: number) => pourPoint(stream, k, { x: 0, y: 0, z: 0 })
    expect(at(0)).toEqual(stream.from)
    expect(at(1)).toEqual(stream.to)
    expect(at(0.5).z).toBeGreaterThan(Math.max(stream.from.z, stream.to.z))
    // Outside working hours, and with no canister held, nothing pours.
    expect(pourStreams({ ...pouring, day: { ...base.day, phase: 'results' } })).toEqual([])
    expect(pourStreams(base)).toEqual([])
  })

  it('lands squashed, hops, and comes to rest', () => {
    const out = { dy: 0, scaleX: 1, scaleY: 1 }
    const { durationMs, height } = EFFECTS_CONFIG.bounce
    expect(bounceAt(0, out).scaleY).toBeLessThan(1)
    expect(bounceAt(0, out).dy).toBeCloseTo(0)
    expect(bounceAt(durationMs * 0.45, out).dy).toBeCloseTo(-height)
    expect(bounceAt(durationMs, out)).toEqual({ dy: 0, scaleX: 1, scaleY: 1 })
    expect(bounceAt(-1, out)).toEqual({ dy: 0, scaleX: 1, scaleY: 1 })
  })
})
