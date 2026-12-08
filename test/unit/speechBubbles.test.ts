import {
  SPEECH_CONFIG,
  SPEECH_MAX_CHARS,
  bubbleCovers,
  bubbleDuration,
  bubbleLook,
  placeBubble,
  speechBubbles,
  speechDay,
  speechLine,
  speechPicks,
  type SpokenItem,
} from '@/src/render/speechBubbles'
import { PERSONALITIES, PROJECTS, REASONS } from '@/src/render/speechPhrases'
import {
  CONFIG,
  createGame,
  secondsToTicks,
  spawnCustomer,
  tick,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type TickInputs,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const AT_REGISTER = { x: center(1), y: center(5) }
const ORDER_TICKS = secondsToTicks(CONFIG.customers.orderSeconds)
const TICK_MS = 1000 / CONFIG.tickRate

function run(
  state: GameState,
  ticks: number,
  config: Config = NO_ARRIVALS,
  inputs: TickInputs = {}
) {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, inputs, config)
  return s
}

/** A quiet open store with one customer standing at the register and p1 behind it. */
function customerAtRegister(config: Config = NO_ARRIVALS): GameState {
  const game = { ...createGame(1, config), day: openDay() }
  const placed = {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_REGISTER } : p)),
  }
  const spawned = spawnCustomer(placed, config)
  if (!spawned.ok) throw new Error(spawned.reason)
  let s = spawned.value
  for (let i = 0; i < 600 && !(i > 0 && s.customers.every((c) => !c.moving)); i++) {
    s = tick(s, {}, config)
  }
  return tick(s, {}, config)
}

function customer(id: string, phase: Customer['phase'] = 'waiting'): Customer {
  return {
    id,
    look: 0,
    x: center(4),
    y: center(8),
    tile: { x: 4, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase,
    patience: 1500,
    patienceTotal: 1900,
    ordering: null,
    orderNumber: 1,
    waitSpot: { x: 4, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, placedTick: number, items: Order['items']): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick,
    status: 'open',
    claims: [],
  }
}

const SKY_MATTE = { color: 'BLU-02', sheen: 'matte' as const, status: 'toDo' as const }
const BUTTER_SATIN = { color: 'YLW-02', sheen: 'satin' as const, status: 'toDo' as const }
const WHITE_EGG = { color: 'WHT-01', sheen: 'eggshell' as const, status: 'toDo' as const }

/** A store at tick `now` with these orders, each customer still in the store. */
function withOrders(now: number, orders: Order[]): GameState {
  const game = createGame(1, NO_ARRIVALS)
  return {
    ...game,
    tick: now,
    day: openDay(),
    customers: orders.map((o) => ({ ...customer(o.customerId), orderNumber: o.number })),
    orders,
  }
}

describe('speech lines', () => {
  it('names the color, its code and the sheen of a one-can order', () => {
    const line = speechLine('customer-1', 1, [SKY_MATTE])
    expect(line).toMatch(/Sky Blue \(BLU-02\)(, | in )Matte/)
    expect(line.length).toBeLessThan(140)
  })

  it('lists each can of a multi-can order', () => {
    const two = speechLine('customer-4', 7, [SKY_MATTE, BUTTER_SATIN])
    expect(two).toContain('two cans: Sky Blue (BLU-02) Matte and Butter Up (YLW-02) Satin')
    const four = speechLine('customer-4', 7, [SKY_MATTE, BUTTER_SATIN, WHITE_EGG, SKY_MATTE])
    expect(four).toContain(
      'four cans: two Sky Blue (BLU-02) Matte, one Butter Up (YLW-02) Satin and one White (WHT-01) Eggshell'
    )
    const same = speechLine('customer-4', 7, [SKY_MATTE, SKY_MATTE, SKY_MATTE])
    expect(same).toContain('three cans of Sky Blue (BLU-02), Matte')
  })

  it('always says the same for the same customer and order, and varies between them', () => {
    expect(speechLine('customer-3', 2, [SKY_MATTE])).toBe(speechLine('customer-3', 2, [SKY_MATTE]))
    const lines = new Set<string>()
    for (let n = 1; n <= 200; n++) lines.add(speechLine(`customer-${n}`, n, [SKY_MATTE]))
    expect(lines.size).toBeGreaterThan(150)
    // Every line reads as a sentence: no template holes left, no doubled spaces.
    for (const line of lines) {
      expect(line).not.toMatch(/[{}]|\s\s|undefined/)
      expect(line).toMatch(/^[A-Z]/)
    }
  })
})

/** `count` made-up orders of 1 to 4 cans from the whole catalog, the same every run. */
function sampleOrders(count: number): SpokenItem[][] {
  let n = 7
  const next = (size: number) => {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0
    return (n >>> 8) % size
  }
  return Array.from({ length: count }, () =>
    Array.from({ length: 1 + next(4) }, () => ({
      color: CONFIG.colors[next(CONFIG.colors.length)].code,
      sheen: CONFIG.sheens[next(CONFIG.sheens.length)].id,
    }))
  )
}

describe('speech variety', () => {
  it('has big tables, with every greeting different', () => {
    const openers = PERSONALITIES.flatMap((p) => p.openers)
    expect(PERSONALITIES.length).toBeGreaterThanOrEqual(10)
    expect(new Set(openers).size).toBe(openers.length)
    expect(openers.length).toBeGreaterThanOrEqual(60)
    expect(new Set(PROJECTS).size).toBe(PROJECTS.length)
    expect(PROJECTS.length).toBeGreaterThanOrEqual(120)
    expect(REASONS.length).toBeGreaterThanOrEqual(40)
    for (const reason of REASONS) expect(reason).not.toMatch(/^for /)
  })

  it("never repeats a project or a greeting within a day's orders until the table runs out", () => {
    const openers = PERSONALITIES.flatMap((p) => p.openers).length
    for (const [seed, day, first] of [
      [1, 1, 1],
      [99, 4, 37],
      [123456789, 30, 512],
    ]) {
      const picks = Array.from({ length: openers }, (_, i) => speechPicks(first + i, { seed, day }))
      expect(new Set(picks.map((p) => p.opener)).size).toBe(openers)
      const projects = Array.from(
        { length: PROJECTS.length },
        (_, i) => speechPicks(first + i, { seed, day }).project
      )
      expect(new Set(projects).size).toBe(PROJECTS.length)
      // The line says them.
      const line = speechLine('customer-1', first, [{ color: 'BLU-02', sheen: 'matte' }], {
        seed,
        day,
      })
      expect(line.startsWith(picks[0].opener)).toBe(true)
    }
    // Another day deals them in another order.
    const today = [1, 2, 3, 4, 5].map((n) => speechPicks(n, { seed: 1, day: 1 }).project)
    const tomorrow = [1, 2, 3, 4, 5].map((n) => speechPicks(n, { seed: 1, day: 2 }).project)
    expect(tomorrow).not.toEqual(today)
  })

  it('keeps every line short enough to read and grammatical', () => {
    const orders = sampleOrders(4000)
    const lines = orders.map((items, i) =>
      speechLine(`customer-${i}`, i + 1, items, { seed: i % 13, day: 1 + (i % 30) })
    )
    expect(new Set(lines).size).toBeGreaterThan(3900)
    lines.forEach((line, i) => {
      const cans = orders[i].length
      expect(line.length).toBeLessThanOrEqual(
        cans === 1 ? SPEECH_MAX_CHARS.single : SPEECH_MAX_CHARS.multi
      )
      expect(line).not.toMatch(/[{}]|\s\s|undefined|^\s|\s$/)
      expect(line).toMatch(/^[A-Z]/)
      expect(line).toMatch(/[.!?…]$/)
      // No doubled punctuation, no sentence left in lower case.
      expect(line).not.toMatch(/[.!?,:;]\s*[.,!?:;]|\s[.,!?:;]/)
      expect(line).not.toMatch(/[.!?] [a-z]/)
      // "a" and "an".
      expect(line).not.toMatch(/\b[Aa] [aeiouAEIOU]/)
      expect(line).not.toMatch(/\b[Aa]n [^aeiouAEIOU]/)
      // Every can is in it.
      for (const item of orders[i]) expect(line).toContain(`(${item.color})`)
      if (cans > 1) expect(line).toMatch(/\b(two|three|four) cans(:| of)/i)
      const kinds = new Set(orders[i].map((item) => `${item.color}/${item.sheen}`)).size
      if (kinds > 1) expect(line).toMatch(/cans: [^.?!]+ and [^.?!]+\)/i)
    })
  })
})

describe('speech bubbles', () => {
  it('shows from the reveal for a few seconds, longer for more cans', () => {
    const one = order(1, 100, [SKY_MATTE])
    const two = order(2, 100, [SKY_MATTE, BUTTER_SATIN])
    const shown = (now: number) =>
      speechBubbles(withOrders(now, [one, two])).map((b) => b.orderNumber)
    expect(shown(99)).toEqual([])
    expect(shown(100)).toEqual([2, 1])
    const oneEnds = 100 + bubbleDuration(1) / TICK_MS
    expect(shown(oneEnds - 1)).toEqual([2, 1])
    expect(shown(oneEnds)).toEqual([2])
    expect(shown(100 + bubbleDuration(2) / TICK_MS)).toEqual([])
    expect(bubbleDuration(1)).toBe(SPEECH_CONFIG.durationMs)
    const [bubble] = speechBubbles(withOrders(110, [one]), 110.5)
    expect(bubble.ageMs).toBeCloseTo(10.5 * TICK_MS)
    expect(bubble.text).toBe(
      speechLine('customer-1', 1, [SKY_MATTE], speechDay(withOrders(110, [one])))
    )
    // Another game or day: other words for its first customer.
    expect(speechLine('customer-1', 1, [SKY_MATTE], { seed: 5, day: 2 })).not.toBe(bubble.text)
  })

  it('hides once the customer leaves, and shows at most the newest few', () => {
    const state = withOrders(
      10,
      [1, 2, 3, 4].map((n) => order(n, 10, [SKY_MATTE]))
    )
    expect(speechBubbles(state).map((b) => b.orderNumber)).toEqual([4, 3, 2])
    expect(SPEECH_CONFIG.maxShown).toBe(3)
    const leaving = {
      ...state,
      customers: state.customers.map((c) =>
        c.id === 'customer-4' ? { ...c, phase: 'leaving' as const } : c
      ),
    }
    expect(speechBubbles(leaving).map((b) => b.orderNumber)).toEqual([3, 2, 1])
  })

  it('appears on the tick the order is revealed (the "order taken" sound), and never touches input', () => {
    let s = customerAtRegister()
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    // Taking the order: nothing to say yet, and the player walks on.
    s = run(s, ORDER_TICKS - 2)
    expect(s.orders).toEqual([])
    expect(speechBubbles(s)).toEqual([])
    s = run(s, 1)
    expect(s.orders).toHaveLength(1)
    const [bubble] = speechBubbles(s)
    expect(bubble).toMatchObject({ orderNumber: 1, customerId: 'customer-1', ageMs: 0 })
    expect(bubble.text).toContain(`(${s.orders[0].items[0].color})`)

    // While it shows, the player moves exactly as without it, and reading it changes nothing.
    const frozen = JSON.stringify(s)
    const walk = { p1: { moveX: 1 as const, moveY: 0 as const } }
    const later = run(s, 20, NO_ARRIVALS, walk)
    expect(speechBubbles(later)).toHaveLength(1)
    expect(JSON.stringify(s)).toBe(frozen)
    const p1 = (state: GameState) => state.players.find((p) => p.id === 'p1')!
    expect(p1(later).x).toBeGreaterThan(p1(s).x)
    // It fades: gone after its duration.
    const gone = run(s, bubbleDuration(1) / TICK_MS)
    expect(speechBubbles(gone)).toEqual([])
  })
})

describe('bubble looks', () => {
  const d = SPEECH_CONFIG.durationMs

  it('pops in and fades out, or with reduced motion simply appears and disappears', () => {
    const start = bubbleLook(0, d, false, false)
    expect(start.alpha).toBe(0)
    expect(start.scale).toBeCloseTo(SPEECH_CONFIG.popFrom)
    const middle = bubbleLook(d / 2, d, false, false)
    expect(middle).toMatchObject({ alpha: 1 })
    expect(middle.scale).toBeCloseTo(1)
    expect(bubbleLook(d - SPEECH_CONFIG.fadeMs / 2, d, false, false).alpha).toBeCloseTo(0.5)

    for (const age of [0, 1, d / 2, d - 1]) {
      expect(bubbleLook(age, d, true, false)).toMatchObject({ alpha: 1, scale: 1 })
    }
    expect(bubbleLook(d, d, true, false).alpha).toBe(0)
  })

  it('lets the store show through, but is solid with outlined words in high contrast', () => {
    const normal = bubbleLook(d / 2, d, false, false)
    expect(normal.fillAlpha).toBe(SPEECH_CONFIG.fillAlpha)
    expect(normal.fillAlpha).toBeGreaterThanOrEqual(0.75)
    expect(normal.fillAlpha).toBeLessThan(1)
    expect(normal.textStroke).toBe(0)
    const contrast = bubbleLook(d / 2, d, false, true)
    expect(contrast).toMatchObject({ fill: 0xffffff, fillAlpha: 1, border: 0, text: 0 })
    expect(contrast.borderWidth).toBeGreaterThan(normal.borderWidth)
    expect(contrast.textStroke).toBeGreaterThan(0)
  })
})

describe('placing bubbles', () => {
  const view = { width: 1280, height: 800 }
  const none = { top: 0, right: 0, bottom: 0, left: 0 }
  const { gap, tailHeight, edgeMargin } = SPEECH_CONFIG

  it('goes under the customer, its tail pointing up at their feet', () => {
    const place = placeBubble({ x: 600, y: 300 }, { x: 600, y: 120 }, 300, 80, view, none)!
    expect(place.below).toBe(true)
    expect(place.box).toEqual({ x: 450, y: 300 + gap + tailHeight, width: 300, height: 80 })
    expect(place.tip).toEqual({ x: 600, y: 300 + gap })
    expect(place.baseX).toBe(600)
  })

  it('goes over the customer without room below, and stays inside the view and the HUD', () => {
    const low = placeBubble({ x: 600, y: 760 }, { x: 600, y: 580 }, 300, 80, view, none)!
    expect(low.below).toBe(false)
    expect(low.box.y + low.box.height).toBeLessThanOrEqual(580 - gap - tailHeight)
    // A HUD box in the way below also sends it up.
    const hudBox = { x: 400, y: 330, width: 400, height: 100 }
    const blocked = placeBubble({ x: 600, y: 300 }, { x: 600, y: 120 }, 300, 80, view, none, [
      hudBox,
    ])!
    expect(blocked.below).toBe(false)
    // Near the left edge (and under a side band of the HUD) it slides right; the tail still
    // points at the customer, inside the box.
    const side = placeBubble({ x: 40, y: 300 }, { x: 40, y: 120 }, 300, 80, view, {
      ...none,
      left: 20,
    })!
    expect(side.box.x).toBe(20 + edgeMargin)
    expect(side.baseX).toBeGreaterThan(side.box.x)
    expect(side.baseX).toBeLessThan(side.box.x + 300)
  })

  it('takes the side that fits better when neither fits, without a tail into the box', () => {
    const short = { width: 1280, height: 300 }
    // A tall bubble in a short view: under them it would stick out further than over them.
    const place = placeBubble({ x: 600, y: 200 }, { x: 600, y: 120 }, 300, 200, short, none)!
    expect(place.below).toBe(false)
    expect(place.box.y).toBe(edgeMargin)
    // Pushed back over the customer: the tail's tip would be inside the box, so it's hidden.
    expect(place.tail).toBe(false)
    const roomy = placeBubble({ x: 600, y: 300 }, { x: 600, y: 120 }, 300, 80, view, none)!
    expect(roomy.tail).toBe(true)
  })

  it('knows when it covers this player (it turns see-through then)', () => {
    const place = placeBubble({ x: 600, y: 300 }, { x: 600, y: 120 }, 300, 80, view, none)!
    expect(bubbleCovers(place, { x: 580, y: 330, width: 40, height: 90 })).toBe(true)
    expect(bubbleCovers(place, { x: 580, y: 180, width: 40, height: 90 })).toBe(false)
    expect(SPEECH_CONFIG.overlapAlpha).toBeLessThan(0.5)
  })

  it("isn't drawn for a customer off screen", () => {
    expect(placeBubble({ x: -10, y: 300 }, { x: -10, y: 120 }, 300, 80, view, none)).toBeNull()
    expect(placeBubble({ x: 600, y: 1000 }, { x: 600, y: 900 }, 300, 80, view, none)).toBeNull()
  })
})

describe('speech bubbles online', () => {
  it('shows host and guest the same words at the same time', async () => {
    const start = customerAtRegister()
    // The guest stands at the register instead of the host and takes the order.
    const initialState: GameState = {
      ...start,
      players: start.players.map((p) =>
        p.id === 'p2'
          ? { ...p, ...AT_REGISTER }
          : p.id === 'p1'
            ? { ...p, x: center(9), y: center(3) }
            : p
      ),
    }
    const pair = await netGamePair({ initialState, config: NO_ARRIVALS })
    await pair.run(300)
    pair.guestKeys.press('interact')
    // Animation frames on the guest's screen: the bubble starts from its beginning there too
    // (it's timed with the snapshots the customers and orders are drawn from).
    let firstAge: number | null = null
    await pair.run(ORDER_TICKS * TICK_MS + 600, 16, () => {
      const frame = pair.guest.getFrame()
      expect(frame.ordersTick).toBeDefined()
      const [drawn] = speechBubbles(frame.current, frame.ordersTick, NO_ARRIVALS)
      if (drawn && firstAge === null) firstAge = drawn.ageMs
    })
    expect(firstAge).not.toBeNull()
    expect(firstAge!).toBeLessThan(SPEECH_CONFIG.popMs / 2)
    const host = speechBubbles(pair.host.latestState(), undefined, NO_ARRIVALS)
    const guest = speechBubbles(pair.guest.latestState(), undefined, NO_ARRIVALS)
    expect(host).toHaveLength(1)
    expect(guest.map((b) => b.text)).toEqual(host.map((b) => b.text))
    expect(Math.abs(guest[0].ageMs - host[0].ageMs)).toBeLessThan(500)
    // The guest keeps walking while it shows.
    const before = pair.guest.latestState().players.find((p) => p.id === 'p2')!
    pair.guestKeys.walk(1, 0)
    await pair.run(500)
    const after = pair.guest.latestState().players.find((p) => p.id === 'p2')!
    expect(after.x).toBeGreaterThan(before.x)
    expect(speechBubbles(pair.guest.latestState(), undefined, NO_ARRIVALS)).toHaveLength(1)
    // Both lose it together.
    await pair.run(SPEECH_CONFIG.durationMs)
    expect(speechBubbles(pair.host.latestState(), undefined, NO_ARRIVALS)).toEqual([])
    expect(speechBubbles(pair.guest.latestState(), undefined, NO_ARRIVALS)).toEqual([])
  })
})
