// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { EFFECTS_CONFIG, createEffectTracker, moneyFloats } from '@/src/render'
import { TILE_HEIGHT, TILE_WIDTH } from '@/src/render/iso'
import { canPaintColor } from '@/src/render/baseLook'
import {
  BURST,
  COINS,
  GLINT,
  burstDrop,
  burstSides,
  burstTwinkle,
  coinAt,
  createBurstTracker,
  glintAt,
  lidShut,
  payRegister,
  perfectBursts,
  planCoins,
  sincePaidMs,
  tillSpot,
  type BurstDrop,
  type CoinPlace,
  type Glint,
  type LidPose,
  type PerfectBurst,
} from '@/src/render/three/payoffs'
import {
  CONFIG,
  collectionSpots,
  createGame,
  finishedCanContents,
  tick,
  type Can,
  type CanLocation,
  type Config,
  type Customer,
  type GameState,
  type MoneyEvent,
  type Order,
  type Station,
} from '@/src/sim'
import { openDay, openGame, testCan } from './simHelpers'

/* The payoff moments (4.1 to 4.3 of the characters plan): lids going on, perfect mixes, coins. */

const QUIET: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const AWAY = { x: 11500, y: 4500 }
const HELD: CanLocation = { kind: 'player', playerId: 'p1' }
const can = (id: string, location: CanLocation, color = 'BLU-02') =>
  testCan(id, location, finishedCanContents(color, 'matte'))
/** Half an ounce too much white: sells, but isn't perfect. */
const nearly = (id: string, location: CanLocation): Can => {
  const made = can(id, location)
  return { ...made, ounces: { ...made.ounces, white: made.ounces.white + 50 } }
}

function waitingCustomer(number: number, tile: { x: number; y: number }): Customer {
  return {
    id: `customer-${number}`,
    look: 0,
    x: tile.x * SCALE + SCALE / 2,
    y: tile.y * SCALE + SCALE / 2,
    tile,
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: number,
    waitSpot: tile,
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

const order = (number: number, colors = ['BLU-02']): Order => ({
  number,
  customerId: `customer-${number}`,
  items: colors.map((color) => ({ color, sheen: 'matte', amount: 800, status: 'toDo' })),
  placedTick: 0,
  status: 'open',
  claims: [],
  takenBy: null,
})

function shop(at: { x: number; y: number }, patch: Partial<GameState> = {}): GameState {
  const game = createGame(5, QUIET)
  return {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...at } : { ...p, ...AWAY })),
    nextCanId: 100,
    nextCustomerId: 10,
    nextOrderNumber: 10,
    day: openDay(),
    tick: 100,
    ...patch,
  }
}

const interact = (state: GameState) =>
  tick(state, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, QUIET)

/** p1 just north of a waiting customer, with `held` in hand. */
function walkedOut(held: Can[], wanted = order(1)): GameState {
  const customer = { ...waitingCustomer(1, { x: 4, y: 8 }), orderSize: wanted.items.length }
  return shop(
    { x: customer.x, y: customer.y - 400 },
    { cans: held, orders: [wanted], customers: [customer] }
  )
}

const colorOf = (c: Can) => canPaintColor(c, CONFIG)

describe('the lid goes on (4.1)', () => {
  const pose = (ms: number) => ({ ...lidShut(ms, { loose: -1, lift: -1 } as LidPose) })
  const { dropMs, settleMs, rebound, glintMs, durationMs } = EFFECTS_CONFIG.shut

  it('drops from loose to flush, faster and faster, and rebounds a hair', () => {
    expect(pose(-5)).toEqual({ loose: 1, lift: 0 })
    expect(pose(0)).toEqual({ loose: 1, lift: 0 })
    const quarter = pose(dropMs / 4).loose
    const half = pose(dropMs / 2).loose
    // Speeding up: less of the way in the first quarter than the second.
    expect(1 - quarter).toBeLessThan(quarter - half)
    expect(pose(dropMs)).toEqual({ loose: 0, lift: 0 })
    const up = pose(dropMs + settleMs / 2)
    expect(up.loose).toBe(0)
    expect(up.lift).toBeCloseTo(rebound)
    expect(rebound).toBeLessThan(1.5)
    expect(pose(dropMs + settleMs)).toEqual({ loose: 0, lift: 0 })
    expect(durationMs).toBe(dropMs + glintMs)
    expect(dropMs + settleMs).toBeLessThan(durationMs)
  })

  const glint = (ms: number, j = 0, still = false) => ({
    ...glintAt(ms, j, still, { angle: 0, brightness: 0, size: 0 } as Glint),
  })

  it('runs a glint once round the rim from when the lid lands, then it is gone', () => {
    expect(glint(dropMs - 1).brightness).toBe(0)
    expect(glint(dropMs).angle).toBeCloseTo(GLINT.from)
    // Round, clockwise as seen (the angle growing), by a whole turn.
    let last = glint(dropMs).angle
    for (let ms = dropMs + 20; ms < durationMs; ms += 20) {
      const { angle, brightness } = glint(ms)
      expect(angle).toBeGreaterThan(last)
      expect(brightness).toBeGreaterThan(0)
      expect(brightness).toBeLessThanOrEqual(GLINT.brightness)
      last = angle
    }
    expect(last - GLINT.from).toBeGreaterThan(Math.PI * 1.95)
    expect(last - GLINT.from).toBeLessThanOrEqual(Math.PI * 2)
    expect(glint(durationMs).brightness).toBe(0)
  })

  it('has a fading trail behind the head, only as far back as it has gone', () => {
    const mid = dropMs + glintMs / 2
    const head = glint(mid)
    const tail = glint(mid, 1)
    expect(tail.angle).toBeCloseTo(head.angle - GLINT.spacing)
    expect(tail.brightness).toBeLessThan(head.brightness)
    expect(tail.size).toBeLessThan(head.size)
    expect(glint(mid, GLINT.trail).brightness).toBe(0)
    // Just landed: no trail yet.
    expect(glint(dropMs + 1, 2).brightness).toBe(0)
  })

  it('with reduced motion, shines in one place and fades', () => {
    const early = glint(dropMs + 10, 0, true)
    const late = glint(dropMs + glintMs - 10, 0, true)
    expect(early.angle).toBe(GLINT.still)
    expect(late.angle).toBe(GLINT.still)
    expect(late.brightness).toBeLessThan(early.brightness)
    expect(glint(dropMs + 10, 1, true).brightness).toBe(0)
  })

  const base = { ...openGame(1), tick: 100 }
  const hammering = (ticks: number): Can =>
    testCan(
      'can-1',
      { kind: 'slot', stationId: 'lid-station-1', slot: 0 },
      { ...finishedCanContents('BLU-02', 'matte'), state: 'hammering', hammerTicks: ticks }
    )
  const sealedAfter = (state: GameState): GameState => ({
    ...state,
    tick: state.tick + 1,
    cans: [{ ...state.cans[0], state: 'sealed' }],
  })

  it('comes on the blow that seals it, by hand or by the auto-lid hammer, once', () => {
    for (const machine of [undefined, 'autoLidHammer' as const]) {
      const layout = {
        ...base.layout,
        stations: base.layout.stations.map((s) =>
          s.id === 'lid-station-1' && machine ? { ...s, machine } : s
        ),
      }
      const before = { ...base, layout, cans: [hammering(40)] }
      const sealed = sealedAfter(before)
      const tracker = createEffectTracker()
      tracker.update(before, 0)
      const shut = tracker.update(sealed, 10).filter((e) => e.event.kind === 'shut')
      expect(shut).toEqual([
        expect.objectContaining({
          startMs: 10,
          event: expect.objectContaining({ canId: 'can-1' }),
        }),
      ])
      // Not again for a re-sent state, and gone when it's over.
      const resent = { ...sealed, tick: sealed.tick + 1, cans: [...sealed.cans] }
      expect(tracker.update(before, 20).some((e) => e.event.kind === 'shut')).toBe(true)
      expect(tracker.update(resent, 30).filter((e) => e.event.kind === 'shut')).toHaveLength(1)
      expect(tracker.update(resent, 10 + durationMs).some((e) => e.event.kind === 'shut')).toBe(
        false
      )
    }
  })
})

describe('a perfect mix (4.2)', () => {
  it('bursts in the colour of a perfect can carried out to the customer, where they paid', () => {
    const held = can('can-1', HELD)
    const start = walkedOut([held])
    const next = interact(start)
    expect(next.moneyEvents.some((e) => e.kind === 'perfect')).toBe(true)
    const perfect = next.moneyEvents.find((e) => e.kind === 'perfect')!
    expect(perfectBursts(start, next, QUIET)).toEqual([
      {
        key: `perfect:${perfect.id}`,
        tick: perfect.tick,
        x: start.customers[0].x / SCALE,
        y: start.customers[0].y / SCALE,
        colors: [colorOf(held)],
        sides: 'both',
      },
    ])
  })

  it('has none for paint that sells but is not perfect', () => {
    const start = walkedOut([nearly('can-1', HELD)])
    const next = interact(start)
    expect(next.moneyEvents.map((e) => e.kind)).toContain('sale')
    expect(next.moneyEvents.map((e) => e.kind)).not.toContain('perfect')
    expect(perfectBursts(start, next, QUIET)).toEqual([])
  })

  it('bursts for a bundle handed across the desk, only in the perfect cans’ colours', () => {
    const start = shop({ x: 2333, y: 5600 })
    const spot = collectionSpots(start.layout).find((s) => s.stationId === 'pickup-area')!
    const collecting = { ...waitingCustomer(1, spot.tile), collectSpot: spot.tile, orderSize: 2 }
    const inSlot: CanLocation = { kind: 'slot', stationId: 'pickup-area', slot: 0 }
    const good: Can = {
      ...can('can-1', inSlot, 'BLU-02'),
      state: 'ready',
      assignment: { order: 1, item: 0 },
    }
    const close: Can = {
      ...nearly('can-2', inSlot),
      state: 'ready',
      assignment: { order: 1, item: 1 },
    }
    const desk = {
      ...start,
      cans: [good, close],
      orders: [order(1, ['BLU-02', 'BLU-02'])],
      customers: [collecting],
    }
    const next = interact(desk)
    expect(next.cans).toEqual([])
    const bursts = perfectBursts(desk, next, QUIET)
    expect(bursts).toHaveLength(1)
    expect(bursts[0].colors).toEqual([colorOf(good)])
  })

  it('bursts for each part of an order handed over in parts', () => {
    const start = walkedOut([can('can-1', HELD)], order(1, ['BLU-02', 'BLU-02']))
    const first = interact(start)
    expect(first.customers[0].phase).toBe('waiting')
    expect(perfectBursts(start, first, QUIET)).toHaveLength(1)
    const again = { ...first, cans: [can('can-2', HELD)], tick: first.tick + 1 }
    const served = interact(again)
    expect(served.customers[0]).toMatchObject({ phase: 'leaving', exit: 'happy' })
    expect(perfectBursts(again, served, QUIET)).toHaveLength(1)
  })

  it('has none back in time, across days, for the same state or for paint thrown away', () => {
    const start = walkedOut([can('can-1', HELD)])
    const next = interact(start)
    expect(perfectBursts(next, start, QUIET)).toEqual([])
    expect(perfectBursts(next, next, QUIET)).toEqual([])
    const tomorrow = { ...next, day: { ...next.day, number: next.day.number + 1 } }
    expect(perfectBursts(start, tomorrow, QUIET)).toEqual([])
    const atBin = shop({ x: 12500, y: 2400 }, { cans: [can('can-1', HELD)] })
    const asked = interact(atBin)
    const gone = interact(asked)
    expect(gone.cans).toEqual([])
    expect(perfectBursts(asked, gone, QUIET)).toEqual([])
  })

  it('keeps each burst once, through re-sent and older states, until it is over', () => {
    const start = walkedOut([can('can-1', HELD)])
    const next = interact(start)
    const tracker = createBurstTracker(QUIET)
    expect(tracker.update(start)).toEqual([])
    expect(tracker.update(next)).toHaveLength(1)
    // A guest's re-sent state, and an older one, add nothing.
    expect(tracker.update({ ...next, tick: next.tick + 1 })).toHaveLength(1)
    expect(tracker.update(start)).toHaveLength(1)
    const over = Math.ceil((BURST.ms / 1000) * CONFIG.tickRate) + 2
    expect(tracker.update({ ...next, tick: next.tick + over })).toEqual([])
    // A screen that missed the hand-over (a long gap) shows none.
    const late = createBurstTracker(QUIET)
    late.update(start)
    expect(late.update({ ...next, tick: start.tick + EFFECTS_CONFIG.maxGapTicks + 5 })).toEqual([])
  })

  const at = { x: 4.5, y: 8.5, z: 0 }
  /** A can's feet beside `at`, `screenPx` to the right on screen, on a counter. */
  const beside = (screenPx: number) => {
    const tiles = screenPx / 90.5
    return { x: at.x + tiles * Math.SQRT1_2, y: at.y - tiles * Math.SQRT1_2, z: 46 }
  }

  it('throws the drops clear of cans beside the customer', () => {
    expect(burstSides(at, [])).toBe('both')
    expect(burstSides(at, [beside(200), beside(-200)])).toBe('both')
    expect(burstSides(at, [beside(25)])).toBe('left')
    expect(burstSides(at, [beside(-25)])).toBe('right')
    expect(burstSides(at, [beside(25), beside(-25)])).toBe('up')
    // Far above or below the drops on screen, a can is no matter.
    expect(burstSides(at, [{ ...beside(25), z: 200 }])).toBe('both')
  })

  const flight = (burst: Pick<PerfectBurst, 'x' | 'y' | 'sides'>, i: number, still = false) => {
    const drops: BurstDrop[] = []
    for (let ms = -20; ms <= BURST.ms + 20; ms += 10) {
      drops.push({ ...burstDrop(burst, i, ms, still, { x: 0, y: 0, z: 0, size: 0 }) })
    }
    return drops
  }
  /** How high a drop is over `b` on screen (world pixels). */
  const upOnScreen = (d: BurstDrop, b: { x: number; y: number }) =>
    d.z - ((d.x - b.x + (d.y - b.y)) * TILE_HEIGHT) / 2
  const across = (d: BurstDrop, b: { x: number; y: number }) =>
    ((d.x - b.x - (d.y - b.y)) * Math.SQRT1_2) / 1

  it('flies out and up, shrinks to nothing well above the floor, and never lands', () => {
    const burst = { x: 4.5, y: 8.5, sides: 'both' as const }
    for (let i = 0; i < BURST.drops; i++) {
      const drops = flight(burst, i)
      const shown = drops.filter((d) => d.size > 0)
      expect(shown.length).toBeGreaterThan(20)
      expect(drops[0].size).toBe(0)
      expect(drops.at(-1)!.size).toBe(0)
      for (const d of shown) {
        // Above the customer's feet on screen, by as much as it ever falls below the hands.
        expect(upOnScreen(d, burst)).toBeGreaterThan(BURST.z - BURST.fall - 0.01)
        // In front of them (and the desk), towards the camera.
        expect(d.x - burst.x + (d.y - burst.y)).toBeGreaterThan(0.2)
        expect(d.size).toBeLessThanOrEqual(BURST.size * 1.2 + 1e-9)
        expect(Math.abs(across(d, burst))).toBeLessThanOrEqual(BURST.from + BURST.reach + 1e-9)
        // Well under the head (132 pixels up), so never over a badge or a bubble above it.
        expect(upOnScreen(d, burst) + d.size * TILE_WIDTH).toBeLessThan(100)
      }
      expect(Math.max(...shown.map((d) => upOnScreen(d, burst)))).toBeGreaterThan(BURST.z + 8)
    }
    // Both ways, half each.
    const sides = Array.from({ length: BURST.drops }, (_, i) =>
      Math.sign(across(flight(burst, i)[40], burst))
    )
    expect(sides.filter((s) => s > 0)).toHaveLength(BURST.drops / 2)
  })

  it('keeps to the side that is clear, or goes straight up close in', () => {
    for (const [sides, sign] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const burst = { x: 4.5, y: 8.5, sides }
      for (let i = 0; i < BURST.drops; i++) {
        for (const d of flight(burst, i).filter((d) => d.size > 0)) {
          expect(Math.sign(across(d, burst))).toBe(sign)
        }
      }
    }
    const up = { x: 4.5, y: 8.5, sides: 'up' as const }
    for (let i = 0; i < BURST.drops; i++) {
      for (const d of flight(up, i).filter((d) => d.size > 0)) {
        expect(Math.abs(across(d, up))).toBeLessThan(0.15)
      }
    }
  })

  it('holds still with reduced motion, then goes, with no twinkles', () => {
    const burst = { x: 4.5, y: 8.5, sides: 'both' as const }
    const drops = flight(burst, 3, true).filter((d) => d.size > 0)
    expect(drops.length).toBeGreaterThan(10)
    expect(new Set(drops.map((d) => `${d.x},${d.y},${d.z},${d.size}`)).size).toBe(1)
    const twinkle = (still: boolean) =>
      burstTwinkle(
        burst,
        0,
        300,
        still,
        { x: 0, y: 0, z: 0, size: 0 },
        {
          angle: 0,
          brightness: 0,
          size: 0,
        }
      ).brightness
    expect(twinkle(true)).toBe(0)
    expect(twinkle(false)).toBeGreaterThan(0)
    expect(twinkle(false)).toBeLessThan(0.7)
  })
})

describe('served: coins to the register (4.3)', () => {
  const layout = createGame(5, QUIET).layout
  const register = layout.stations.find((s) => s.type === 'register')!
  const till = tillSpot(register)
  const paid = (
    kind: MoneyEvent['kind'],
    id: number,
    at = { x: 4500, y: 8500 },
    when = 200
  ): MoneyEvent => ({ id, tick: when, amount: 5, kind, x: at.x, y: at.y })
  const near = { x: (register.x + 0.5) * SCALE, y: (register.y + 1.5) * SCALE }

  it('gives a sale two coins and each tip or bonus one, in the order paid, one after another', () => {
    const events = [
      paid('sale', 1, near),
      paid('perfect', 2, near),
      paid('tip', 3, near),
      paid('walkOut', 4, near),
    ]
    const hops = planCoins(events, layout, QUIET)
    expect(hops.map((h) => h.index)).toEqual([0, 1, 2, 3, 4])
    expect(hops.map((h) => h.delayMs)).toEqual([0, 1, 2, 3, 4].map((i) => i * COINS.gapMs))
    for (const hop of hops) {
      expect(hop.to).toEqual(till)
      expect(hop.register).toBe(true)
      expect(hop.tick).toBe(200)
    }
  })

  it('keeps a big order to a short stream, and other payments apart', () => {
    const events: MoneyEvent[] = []
    for (let i = 0; i < 4; i++)
      events.push(paid('sale', 2 * i + 1, near), paid('perfect', 2 * i + 2, near))
    events.push(paid('tip', 9, near), paid('sale', 10, near, 230))
    const hops = planCoins(events, layout, QUIET)
    expect(hops.filter((h) => h.tick === 200)).toHaveLength(COINS.most)
    expect(hops.filter((h) => h.tick === 230).map((h) => h.delayMs)).toEqual([0, COINS.gapMs])
    // All of them done before the floating amounts go.
    const last = Math.max(...hops.map((h) => h.delayMs + h.flightMs))
    expect(last).toBeLessThan(CONFIG.delivery.moneyFloatSeconds * 1000)
  })

  it('goes to the nearest register, or hops up and is gone with none in reach', () => {
    const second: Station = { ...register, id: 'register-2', x: register.x + 4 }
    const two = { stations: [...layout.stations, second] }
    const by = (x: number) => payRegister(two, x, register.y + 1.5)
    expect(by(register.x + 0.5)).toEqual(till)
    expect(by(second.x + 0.5)).toEqual(tillSpot(second))
    expect(payRegister({ stations: [] }, 3, 3)).toBeNull()
    expect(payRegister(layout, register.x + 30, register.y + 30)).toBeNull()
    const [far] = planCoins([paid('tip', 1, { x: 90_000, y: 90_000 })], layout, QUIET)
    expect(far.register).toBe(false)
    expect(far.to).toMatchObject({ x: 90, y: 90 })
    expect(far.to.z).toBeGreaterThan(far.from.z)
    expect(far.to.z).toBeLessThan(116)
  })

  const place = (): CoinPlace => ({ x: 0, y: 0, z: 0, size: 0, spin: 0 })

  it('hops from the hands to the till in an arc, and shrinks into it', () => {
    const [hop] = planCoins([paid('sale', 1, near)], layout, QUIET)
    expect(hop.from.z).toBe(COINS.fromZ)
    expect(coinAt(hop, -1, false, place()).size).toBe(0)
    const start = coinAt(hop, 0, false, place())
    expect(start).toMatchObject({ x: hop.from.x, y: hop.from.y, z: hop.from.z })
    const middle = coinAt(hop, hop.flightMs / 2, false, place())
    expect(middle.z).toBeGreaterThan(Math.max(hop.from.z, hop.to.z) + 10)
    expect(middle.size).toBeCloseTo(COINS.size)
    const landing = coinAt(hop, hop.flightMs * 0.97, false, place())
    expect(landing.size).toBeLessThan(COINS.size * 0.25)
    expect(Math.hypot(landing.x - till.x, landing.y - till.y)).toBeLessThan(0.05)
    expect(coinAt(hop, hop.flightMs, false, place()).size).toBe(0)
  })

  it('has none with reduced motion', () => {
    for (const hop of planCoins([paid('sale', 1, near)], layout, QUIET)) {
      for (const ms of [0, 100, 300]) expect(coinAt(hop, ms, true, place()).size).toBe(0)
    }
  })

  it('times a payment as its floating amount goes', () => {
    const state = { tick: 230, moneyEvents: [paid('sale', 1, near, 220)] }
    const [float] = moneyFloats(state, 0.25, CONFIG)
    const since = sincePaidMs(state, 220, 0.25, CONFIG)
    expect(since / (CONFIG.delivery.moneyFloatSeconds * 1000)).toBeCloseTo(float.progress)
    expect(sincePaidMs(state, 220, Number.NaN, CONFIG)).toBe(sincePaidMs(state, 220, 0, CONFIG))
  })
})
