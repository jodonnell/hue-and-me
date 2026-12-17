import {
  BUBBLE_CONFIG,
  bubbleContentKey,
  bubbleLook,
  bubbleParts,
  cellAlpha,
  cellWidth,
  highlightPulse,
  inkOn,
  layoutBubbles,
  orderBubbles,
  patienceColor,
  placeBubble,
  ringPath,
  ringStep,
  sheenColor,
  type BubbleRequest,
} from '@/src/render/orderBubbles'
import { MOOD_COLORS, PALETTE } from '@/src/render/palette'
import {
  CONFIG,
  colorByCode,
  createGame,
  planDelivery,
  recipeOunces,
  secondsToTicks,
  spawnCustomer,
  swatchColor,
  tick,
  type Can,
  type Config,
  type Customer,
  type GameState,
  type Order,
  type PlayerId,
  type TickInputs,
  finishedCanContents,
  normalizeCanProgress,
  type SheenId,
  waitSpots,
} from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openDay } from './simHelpers'

/*
 * 6.6: glanceable order bubbles. From the reveal until the customer is served or leaves, a
 * small bubble over their head shows a swatch per kind of can (code, sheen, count), their mood
 * and order number, and their patience as a ring round the outline; it lights up when what this
 * player holds would be taken by that customer.
 */

const NO_ARRIVALS: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
const SCALE = CONFIG.positionScale
const center = (t: number) => t * SCALE + SCALE / 2
const AT_REGISTER = { x: center(1), y: center(5) }
const ORDER_TICKS = secondsToTicks(CONFIG.customers.orderSeconds)
const TICK_MS = 1000 / CONFIG.tickRate

function run(state: GameState, ticks: number, inputs: TickInputs = {}) {
  let s = state
  for (let i = 0; i < ticks; i++) s = tick(s, inputs, NO_ARRIVALS)
  return s
}

/** A quiet open store with one customer standing at the register and p1 behind it. */
function customerAtRegister(): GameState {
  const game = { ...createGame(1, NO_ARRIVALS), day: openDay() }
  const placed = {
    ...game,
    players: game.players.map((p) => (p.id === 'p1' ? { ...p, ...AT_REGISTER } : p)),
  }
  const spawned = spawnCustomer(placed, NO_ARRIVALS)
  if (!spawned.ok) throw new Error(spawned.reason)
  let s = spawned.value
  for (let i = 0; i < 600 && !(i > 0 && s.customers.every((c) => !c.moving)); i++) {
    s = tick(s, {}, NO_ARRIVALS)
  }
  return tick(s, {}, NO_ARRIVALS)
}

function customer(id: string, orderNumber: number): Customer {
  return {
    id,
    look: 0,
    x: center(4),
    y: center(8),
    tile: { x: 4, y: 8 },
    facingX: 0,
    facingY: 1,
    moving: false,
    phase: 'waiting',
    patience: 1500,
    patienceTotal: 2000,
    ordering: null,
    orderNumber,
    waitSpot: { x: 4, y: 8 },
    collectSpot: null,
    exit: null,
    orderSize: 1,
  }
}

function order(number: number, items: Order['items'], placedTick = 10): Order {
  return {
    number,
    customerId: `customer-${number}`,
    items,
    placedTick,
    status: 'open',
    claims: [],
    takenBy: null,
  }
}

const SKY_MATTE = { color: 'BLU-02', sheen: 'matte' as const, amount: 800, status: 'toDo' as const }
const BUTTER_SATIN = {
  color: 'YLW-02',
  sheen: 'satin' as const,
  amount: 800,
  status: 'toDo' as const,
}
const WHITE_EGG = {
  color: 'WHT-01',
  sheen: 'eggshell' as const,
  amount: 800,
  status: 'toDo' as const,
}

/** A store at tick `now` with these orders, each customer waiting in the store. */
function withOrders(orders: Order[], now = 100): GameState {
  const game = createGame(1, NO_ARRIVALS)
  return {
    ...game,
    tick: now,
    day: openDay(),
    customers: orders.map((o) => customer(o.customerId, o.number)),
    orders,
  }
}

/** A full can of `code` in `sheen` (exactly the recipe, on its base) in `playerId`'s hands. */
function heldCan(
  code: string,
  sheen: SheenId,
  playerId: PlayerId = 'p1',
  state: Can['state'] = 'finished'
): Can {
  // Progress and cost as the sim would have them (snapshots check them).
  return normalizeCanProgress({
    ...finishedCanContents(code, sheen),
    id: `can-${code}-${sheen}-${playerId}`,
    location: { kind: 'player', playerId },
    assignment: null,
    state,
    hammerTicks: 0,
    shakeTicks: 0,
  })
}

describe('order bubbles: what they show', () => {
  it('shows a one-can order as one swatch with its name and sheen, the mood and the number', () => {
    const [bubble] = orderBubbles(withOrders([order(3, [SKY_MATTE])]), 'p1')
    expect(bubble).toMatchObject({
      orderNumber: 3,
      customerId: 'customer-3',
      mood: 'happy',
      patience: 0.75,
      match: false,
    })
    expect(bubble.cells).toEqual([
      {
        code: 'BLU-02',
        name: '8 oz Sky Blue',
        amount: 800,
        swatch: swatchColor(recipeOunces(colorByCode('BLU-02')!)),
        sheen: 'matte',
        sheenShort: 'M',
        count: 1,
        ready: false,
        match: false,
      },
    ])
  })

  it('shows each kind of can of a multi-can order once, with a count for repeats', () => {
    const items = [SKY_MATTE, BUTTER_SATIN, SKY_MATTE, WHITE_EGG]
    const [bubble] = orderBubbles(withOrders([order(1, items)]), null)
    expect(bubble.cells.map((c) => [c.code, c.sheenShort, c.count])).toEqual([
      ['BLU-02', 'M', 2],
      ['YLW-02', 'S', 1],
      ['WHT-01', 'E', 1],
    ])
    // Same color, other sheen: another kind of can.
    const [mixed] = orderBubbles(
      withOrders([order(1, [SKY_MATTE, { ...SKY_MATTE, sheen: 'highGloss' }])]),
      null
    )
    expect(mixed.cells.map((c) => `${c.code} ${c.sheenShort}`)).toEqual(['BLU-02 M', 'BLU-02 HG'])
  })

  it('drops delivered cans, fades cans set aside in the pickup area, and goes when all are in', () => {
    const items: Order['items'] = [
      { ...SKY_MATTE, status: 'delivered' },
      { ...BUTTER_SATIN, status: 'ready' },
      WHITE_EGG,
    ]
    const [bubble] = orderBubbles(withOrders([order(1, items)]), null)
    expect(bubble.cells.map((c) => [c.code, c.ready])).toEqual([
      ['YLW-02', true],
      ['WHT-01', false],
    ])
    const done = items.map((i) => ({ ...i, status: 'delivered' as const }))
    expect(orderBubbles(withOrders([order(1, done)]), null)).toEqual([])
  })

  it('shows every open order (no cap), by number, and none for a customer leaving or gone', () => {
    const orders = [5, 2, 9, 1, 7, 3].map((n) => order(n, [SKY_MATTE]))
    const state = withOrders(orders)
    expect(orderBubbles(state, null).map((b) => b.orderNumber)).toEqual([1, 2, 3, 5, 7, 9])
    const leaving = {
      ...state,
      customers: state.customers
        .filter((c) => c.id !== 'customer-2')
        .map((c) => (c.id === 'customer-9' ? { ...c, phase: 'leaving' as const } : c)),
    }
    expect(orderBubbles(leaving, null).map((b) => b.orderNumber)).toEqual([1, 3, 5, 7])
  })

  it('appears on the tick the order is revealed, stays while they wait, and goes when served', () => {
    let s = customerAtRegister()
    s = tick(s, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    s = run(s, ORDER_TICKS - 2)
    expect(s.orders).toEqual([])
    expect(orderBubbles(s, 'p1')).toEqual([])
    s = run(s, 1)
    const [bubble] = orderBubbles(s, 'p1')
    expect(bubble).toMatchObject({ orderNumber: 1, customerId: 'customer-1', ageMs: 0 })
    expect(bubble.cells.map((c) => c.code)).toEqual(s.orders[0].items.map((i) => i.color))
    // No time limit: still there a minute later, with less patience; reading it changes nothing.
    const frozen = JSON.stringify(s)
    const later = run(s, secondsToTicks(60))
    expect(JSON.stringify(s)).toBe(frozen)
    const [still] = orderBubbles(later, 'p1')
    expect(still.patience).toBeLessThan(bubble.patience)
    expect(still.ageMs).toBeCloseTo(secondsToTicks(60) * TICK_MS)
    // Ages with the drawn moment (fractional ticks).
    expect(orderBubbles(s, 'p1', s.tick + 0.5)[0].ageMs).toBeCloseTo(0.5 * TICK_MS)
    // Served: the order closes and the customer leaves; the bubble goes with it.
    const item = later.orders[0].items[0]
    const customerAt = later.customers[0]
    const served: GameState = {
      ...later,
      players: later.players.map((p) =>
        p.id === 'p1' ? { ...p, x: customerAt.x - SCALE, y: customerAt.y } : p
      ),
      cans: [...later.cans, heldCan(item.color, item.sheen)],
    }
    expect(planDelivery(served, 'p1', served.customers[0]).ok).toBe(true)
    const handed = tick(served, { p1: { moveX: 0, moveY: 0, action: 'interact' } }, NO_ARRIVALS)
    expect(later.orders[0].items).toHaveLength(1)
    expect(handed.orders).toEqual([])
    expect(orderBubbles(handed, 'p1')).toEqual([])
  })

  it('keys its contents so they are redrawn only when the cans change', () => {
    const a = orderBubbles(withOrders([order(1, [SKY_MATTE, BUTTER_SATIN])]), null)[0]
    const b = orderBubbles(withOrders([order(1, [SKY_MATTE, BUTTER_SATIN])], 500), null)[0]
    expect(bubbleContentKey(b)).toBe(bubbleContentKey(a))
    const fewer = orderBubbles(
      withOrders([order(1, [SKY_MATTE, { ...BUTTER_SATIN, status: 'delivered' }])]),
      null
    )[0]
    expect(bubbleContentKey(fewer)).not.toBe(bubbleContentKey(a))
  })
})

describe('order bubbles: patience', () => {
  const at = (patience: number) => {
    const state = withOrders([order(1, [SKY_MATTE])])
    return orderBubbles(
      { ...state, customers: state.customers.map((c) => ({ ...c, patience })) },
      null
    )[0]
  }

  it('follows the customer: share left and mood, green when happy to red when angry', () => {
    expect(at(2000)).toMatchObject({ patience: 1, mood: 'happy' })
    expect(at(1000)).toMatchObject({ patience: 0.5, mood: 'neutral' })
    expect(at(600)).toMatchObject({ mood: 'impatient' })
    expect(at(100)).toMatchObject({ patience: 0.05, mood: 'angry' })
    expect(patienceColor('happy')).toBe(MOOD_COLORS.happy)
    expect(patienceColor('angry')).toBe(MOOD_COLORS.angry)
    // Green to red.
    const green = (c: number) => (c >> 8) & 0xff
    const red = (c: number) => c >> 16
    expect(green(patienceColor('happy'))).toBeGreaterThan(red(patienceColor('happy')))
    expect(red(patienceColor('angry'))).toBeGreaterThan(green(patienceColor('angry')) * 2)
  })

  it('is a ring along the outline from twelve o’clock, clockwise, emptying back to it', () => {
    const w = 120
    const h = 48
    const r = 10
    expect(ringPath(w, h, r, 0)).toEqual([])
    const full = ringPath(w, h, r, 1)
    // Starts and ends at the top's middle (closed).
    expect(full.slice(0, 2)).toEqual([w / 2, 0])
    expect(full.slice(-2)).toEqual([w / 2, 0])
    // Every point on the outline.
    for (let i = 0; i < full.length; i += 2) {
      const [x, y] = [full[i], full[i + 1]]
      expect(x).toBeGreaterThanOrEqual(-1e-9)
      expect(x).toBeLessThanOrEqual(w + 1e-9)
      expect(y).toBeGreaterThanOrEqual(-1e-9)
      expect(y).toBeLessThanOrEqual(h + 1e-9)
      const onEdge = x < 1e-6 || y < 1e-6 || x > w - 1e-6 || y > h - 1e-6
      const inCorner = (x < r || x > w - r) && (y < r || y > h - r)
      expect(onEdge || inCorner).toBe(true)
    }
    // Half way round: the bottom's middle; a quarter: down the right side.
    const half = ringPath(w, h, r, 0.5)
    expect(half[half.length - 2]).toBeCloseTo(w / 2)
    expect(half[half.length - 1]).toBeCloseTo(h)
    const quarter = ringPath(w, h, r, 0.25)
    expect(quarter[quarter.length - 2]).toBeGreaterThan(w / 2)
    // Clockwise: goes right first.
    expect(quarter[2]).toBeGreaterThan(quarter[0])
    // Less patience, a shorter ring.
    const length = (p: number[]) => {
      let sum = 0
      for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])
      return sum
    }
    expect(length(half)).toBeCloseTo(length(full) / 2)
    expect(length(ringPath(w, h, r, 0.1))).toBeLessThan(length(quarter))
  })

  it('redraws the ring only in steps', () => {
    const { steps } = BUBBLE_CONFIG.ring
    expect(ringStep(1)).toBe(steps)
    expect(ringStep(0)).toBe(0)
    expect(ringStep(0.5)).toBe(steps / 2)
    expect(ringStep(0.5 + 0.2 / steps)).toBe(ringStep(0.5))
    expect(ringStep(2)).toBe(steps)
  })
})

describe('order bubbles: a matching can in hand', () => {
  const state = withOrders([
    order(1, [SKY_MATTE]),
    order(2, [BUTTER_SATIN, SKY_MATTE]),
    order(3, [WHITE_EGG]),
  ])
  const holding = (...cans: Can[]) => ({ ...state, cans: [...state.cans, ...cans] })
  const matches = (s: GameState, holder: PlayerId | null = 'p1') =>
    orderBubbles(s, holder)
      .filter((b) => b.match)
      .map((b) => b.orderNumber)

  it('lights up every customer the can would go to, and the swatches it would fill', () => {
    const s = holding(heldCan('BLU-02', 'matte'))
    expect(matches(s)).toEqual([1, 2])
    const two = orderBubbles(s, 'p1').find((b) => b.orderNumber === 2)!
    expect(two.cells.map((c) => [c.code, c.match])).toEqual([
      ['YLW-02', false],
      ['BLU-02', true],
    ])
    // The same rule as handing it over.
    for (const c of s.customers) {
      const bubble = orderBubbles(s, 'p1').find((b) => b.customerId === c.id)!
      expect(bubble.match).toBe(planDelivery(s, 'p1', c).ok)
    }
  })

  it('stays off for the wrong sheen, unfinished paint, empty hands and the partner’s can', () => {
    expect(matches(holding(heldCan('BLU-02', 'satin')))).toEqual([])
    expect(matches(holding(heldCan('WHT-01', 'eggshell', 'p1', 'sealed')))).toEqual([])
    expect(matches(holding(heldCan('BLU-02', 'matte', 'p1', 'shaking')))).toEqual([])
    expect(matches(state)).toEqual([])
    // Each screen lights up for its own player's hands only.
    const partners = holding(heldCan('WHT-01', 'eggshell', 'p2'))
    expect(matches(partners, 'p1')).toEqual([])
    expect(matches(partners, 'p2')).toEqual([3])
    expect(matches(partners, null)).toEqual([])
  })

  it('lights a carried bundle’s customer, its set-aside swatches not faded', () => {
    const bundled = {
      ...state,
      orders: state.orders.map((o) =>
        o.number === 2
          ? { ...o, items: o.items.map((i) => ({ ...i, status: 'ready' as const })) }
          : o
      ),
      cans: [
        ...state.cans,
        {
          ...heldCan('YLW-02', 'satin'),
          state: 'ready' as const,
          assignment: { order: 2, item: 0 },
        },
        {
          ...heldCan('BLU-02', 'matte'),
          state: 'ready' as const,
          assignment: { order: 2, item: 1 },
        },
      ],
    }
    // The bundle goes to its own customer only, though order 1 wants Sky Blue Matte too.
    expect(matches(bundled)).toEqual([2])
    const two = orderBubbles(bundled, 'p1').find((b) => b.orderNumber === 2)!
    expect(two.cells.map((c) => [c.code, c.ready, c.match])).toEqual([
      ['YLW-02', true, true],
      ['BLU-02', true, true],
    ])
    for (const cell of two.cells) expect(cellAlpha(cell)).toBe(1)
    // Without the bundle in hand (set out in the pickup area), the same swatches are faded.
    const [set] = orderBubbles(bundled, null).filter((b) => b.orderNumber === 2)
    for (const cell of set.cells) expect(cellAlpha(cell)).toBe(BUBBLE_CONFIG.readyAlpha)
  })

  it('stays off for a customer whose paint is already set aside', () => {
    const s = holding(heldCan('WHT-01', 'eggshell'))
    const setAside = {
      ...s,
      orders: s.orders.map((o) =>
        o.number === 3 ? { ...o, items: [{ ...WHITE_EGG, status: 'ready' as const }] } : o
      ),
      cans: [
        ...s.cans,
        {
          ...heldCan('WHT-01', 'eggshell'),
          id: 'set-aside',
          state: 'ready' as const,
          location: { kind: 'slot' as const, stationId: 'pickup-1', slot: 0 },
          assignment: { order: 3, item: 0 },
        },
      ],
    }
    expect(matches(setAside)).toEqual([])
  })

  it('looks pale yellow with a glow that pulses (steady with reduced motion)', () => {
    expect(bubbleLook(1000, false, false, true).fill).toBe(BUBBLE_CONFIG.highlight.fill)
    expect(bubbleLook(1000, false, false, false).fill).toBe(0xffffff)
    expect(bubbleLook(1000, false, true, true).fill).toBe(BUBBLE_CONFIG.highlight.fill)
    expect(BUBBLE_CONFIG.highlight.color).toBe(PALETTE.focus)
    expect(highlightPulse(0, true)).toBe(1)
    expect(highlightPulse(5000, true)).toBe(1)
    const pulses = [0, 200, 400, 600, 800].map((t) => highlightPulse(t, false))
    expect(new Set(pulses.map((p) => p.toFixed(3))).size).toBeGreaterThan(1)
    for (const p of pulses) {
      expect(p).toBeGreaterThanOrEqual(0.7)
      expect(p).toBeLessThanOrEqual(1)
    }
  })
})

describe('order bubbles: looks', () => {
  it('pops in from the reveal, or (reduced motion) is simply there', () => {
    const start = bubbleLook(0, false, false)
    expect(start.alpha).toBe(0)
    expect(start.scale).toBeCloseTo(BUBBLE_CONFIG.popFrom)
    expect(bubbleLook(BUBBLE_CONFIG.popMs, false, false)).toMatchObject({ alpha: 1, scale: 1 })
    expect(bubbleLook(60_000, false, false)).toMatchObject({ alpha: 1, scale: 1 })
    for (const age of [0, 50, BUBBLE_CONFIG.popMs, 60_000]) {
      expect(bubbleLook(age, true, false)).toMatchObject({ alpha: 1, scale: 1 })
    }
  })

  it('in high contrast is solid white with black words, border and track, and a wider ring', () => {
    const normal = bubbleLook(1000, false, false)
    const contrast = bubbleLook(1000, false, true)
    expect(normal.fillAlpha).toBe(BUBBLE_CONFIG.fillAlpha)
    expect(contrast).toMatchObject({
      fill: 0xffffff,
      fillAlpha: 1,
      border: 0x000000,
      text: 0x000000,
      track: 0x000000,
    })
    expect(contrast.ringWidth).toBeGreaterThan(normal.ringWidth)
    expect(contrast.borderWidth).toBeGreaterThan(normal.borderWidth)
  })

  it('puts readable letters on each sheen pill', () => {
    for (const sheen of CONFIG.sheens) {
      const band = sheenColor(sheen.id)
      const ink = inkOn(band)
      const lum = (c: number) => 0.299 * (c >> 16) + 0.587 * ((c >> 8) & 0xff) + 0.114 * (c & 0xff)
      expect(Math.abs(lum(ink) - lum(band))).toBeGreaterThan(70)
    }
  })

  it('grows a cell per kind of can, wider with a count, and stays small', () => {
    const one = bubbleParts([{ count: 1 }])
    const three = bubbleParts([{ count: 1 }, { count: 1 }, { count: 1 }])
    const counted = bubbleParts([{ count: 2 }])
    expect(three.width - one.width).toBe(2 * (BUBBLE_CONFIG.cell.width + BUBBLE_CONFIG.cellGap))
    expect(counted.width).toBeGreaterThan(one.width)
    expect(three.height).toBe(one.height)
    expect(one.width).toBeLessThan(110)
    expect(bubbleParts([1, 1, 1, 1].map((count) => ({ count }))).width).toBeLessThan(260)
    // A long name widens its cell enough for the name; a short one doesn't change it.
    expect(cellWidth({ count: 1, name: 'Tan' })).toBe(cellWidth({ count: 1 }))
    expect(cellWidth({ count: 1, name: 'Mint Condition' })).toBeGreaterThan(
      14 * BUBBLE_CONFIG.cell.nameCharWidth
    )
    expect(one.height).toBeLessThan(56)
    // Cells side by side, after the face column, inside the box.
    expect(three.cells[1].x).toBe(three.cells[0].x + three.cells[0].width + BUBBLE_CONFIG.cellGap)
    expect(three.cells[0].x).toBeGreaterThan(one.face.x + BUBBLE_CONFIG.face.radius)
    expect(three.cells[2].x + three.cells[2].width).toBeLessThan(three.width)
  })
})

describe('order bubbles: placement', () => {
  const view = { width: 1280, height: 800 }
  const none = { top: 0, right: 0, bottom: 0, left: 0 }
  const { gap, tailHeight, stack } = BUBBLE_CONFIG
  const request = (id: string, x: number, y: number, priority = 0): BubbleRequest => ({
    id,
    feet: { x, y },
    head: { x, y: y - 60 },
    width: 120,
    height: 48,
    priority,
  })
  const overlap = (a: { box: Rect }, b: { box: Rect }) =>
    a.box.x < b.box.x + b.box.width &&
    b.box.x < a.box.x + a.box.width &&
    a.box.y < b.box.y + b.box.height &&
    b.box.y < a.box.y + a.box.height
  type Rect = { x: number; y: number; width: number; height: number }

  it("goes over the customer's head, under them only without room over them, none off screen", () => {
    const place = placeBubble({ x: 600, y: 300 }, { x: 600, y: 240 }, 120, 48, view, none)!
    expect(place.below).toBe(false)
    expect(place.tip).toEqual({ x: 600, y: 240 - gap })
    expect(place.box.y + place.box.height).toBe(240 - gap - tailHeight)
    expect(place.box.x).toBe(600 - 60)
    const high = placeBubble({ x: 600, y: 90 }, { x: 600, y: 30 }, 120, 48, view, none)!
    expect(high.below).toBe(true)
    // Kept off the HUD's top band.
    const band = placeBubble({ x: 600, y: 300 }, { x: 600, y: 240 }, 120, 48, view, {
      ...none,
      top: 200,
    })!
    expect(band.below).toBe(true)
    expect(placeBubble({ x: -10, y: 300 }, { x: -10, y: 240 }, 120, 48, view, none)).toBeNull()
  })

  it('stacks bubbles of customers close together so none covers another', () => {
    // Five customers a few pixels apart, as in a busy waiting area.
    const requests = [0, 1, 2, 3, 4].map((i) => request(`c${i}`, 500 + i * 30, 400 + i * 15))
    const layout = layoutBubbles(requests, view, none)
    const placed = [...layout.values()]
    expect(placed).toHaveLength(5)
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) expect(overlap(placed[i], placed[j])).toBe(false)
    }
    // The nearest customer (lowest on screen) keeps its spot; the others move, not too far.
    const nearest = layout.get('c4')!
    const own = placeBubble(requests[4].feet, requests[4].head, 120, 48, view, none)!
    expect(nearest.box).toEqual(own.box)
    for (const r of requests) {
      const spot = layout.get(r.id)!
      const base = placeBubble(r.feet, r.head, 120, 48, view, none)!
      expect(Math.abs(spot.box.x - base.box.x)).toBeLessThanOrEqual(120 * stack.maxSide)
      expect(base.box.y - spot.box.y).toBeLessThanOrEqual(48 * stack.maxUp)
      // Each still points at its own customer.
      expect(spot.tip).toEqual(base.tip)
    }
    // Drawn nearest last (on top).
    expect([...layout.keys()].at(-1)).toBe('c4')
  })

  it('places a highlighted bubble first and on top', () => {
    const layout = layoutBubbles(
      [request('near', 600, 420), request('match', 610, 400, 2)],
      view,
      none
    )
    const match = layout.get('match')!
    expect(match.box).toEqual(
      placeBubble({ x: 610, y: 400 }, { x: 610, y: 340 }, 120, 48, view, none)!.box
    )
    expect([...layout.keys()].at(-1)).toBe('match')
  })

  it('keeps last frame’s spot while it stays free, so walking bubbles don’t jump', () => {
    const blocker = request('near', 600, 420)
    const walker = (x: number) => request('back', x, 400)
    const first = layoutBubbles([blocker, walker(600)], view, none)
    const moved = first.get('back')!
    expect(moved.offset).not.toEqual({ dx: 0, dy: 0 })
    const previous = new Map([...first].map(([id, spot]) => [id, spot.offset]))
    // A step to the side: the same offset again (its new spot is still free).
    const next = layoutBubbles([blocker, walker(606)], view, none, [], null, previous)
    expect(next.get('back')!.offset).toEqual(moved.offset)
    // With its own spot free, it goes back there.
    const alone = layoutBubbles([walker(606)], view, none, [], null, previous)
    expect(alone.get('back')!.offset).toEqual({ dx: 0, dy: 0 })
  })

  it("moves off this player's character, and says when it still covers it", () => {
    const self = { x: 560, y: 260, width: 60, height: 100 }
    const [spot] = layoutBubbles([request('c', 600, 400)], view, none, [], self).values()
    expect(spot.covers).toBe(false)
    expect(overlap(spot, { box: self })).toBe(false)
    // Nowhere to go (the player fills the view around it): it still shows, see-through.
    const huge = { x: 0, y: 0, width: 1280, height: 800 }
    const [stuck] = layoutBubbles([request('c', 600, 400)], view, none, [], huge).values()
    expect(stuck.covers).toBe(true)
    expect(BUBBLE_CONFIG.overlapAlpha).toBeLessThan(0.5)
  })

  it('keeps every bubble on screen and off the HUD boxes', () => {
    const insets = { top: 90, right: 0, bottom: 0, left: 0 }
    const box = { x: 0, y: 600, width: 330, height: 200 }
    const requests = [0, 1, 2, 3, 4, 5].map((i) => request(`c${i}`, 100 + i * 25, 560 + i * 10))
    for (const spot of layoutBubbles(requests, view, insets, [box]).values()) {
      expect(spot.box.y).toBeGreaterThanOrEqual(insets.top)
      expect(spot.box.x).toBeGreaterThanOrEqual(0)
      expect(spot.box.x + spot.box.width).toBeLessThanOrEqual(view.width)
      expect(spot.box.y + spot.box.height).toBeLessThanOrEqual(view.height)
    }
  })
})

describe('order bubbles online', () => {
  it('shows host and guest the same bubbles, each lit for its own hands', async () => {
    // Two waiting customers; the guest (p2) holds paint for #1, the host holds nothing.
    const base = withOrders([order(1, [SKY_MATTE]), order(2, [WHITE_EGG])])
    const initialState: GameState = {
      ...base,
      customers: base.customers.map((c, i) => {
        const spot = waitSpots(base.layout).browse[i * 2]
        return { ...c, x: center(spot.x), y: center(spot.y), tile: spot, waitSpot: spot }
      }),
      cans: [...base.cans, { ...heldCan('BLU-02', 'matte', 'p2'), id: `can-${base.nextCanId}` }],
      nextCanId: base.nextCanId + 1,
      nextCustomerId: 3,
      nextOrderNumber: 3,
    }
    const pair = await netGamePair({ initialState, config: NO_ARRIVALS })
    await pair.run(600)
    const host = orderBubbles(pair.host.latestState(), 'p1', undefined, NO_ARRIVALS)
    const guest = orderBubbles(pair.guest.latestState(), 'p2', undefined, NO_ARRIVALS)
    expect(host.map((b) => b.orderNumber)).toEqual([1, 2])
    // Only the guest's screen lights, and only for #1.
    expect(host.map((b) => b.match)).toEqual([false, false])
    expect(guest.map((b) => b.match)).toEqual([true, false])
    expect(guest[0].cells[0].match).toBe(true)
    // Otherwise the same bubbles on both screens.
    const plain = (bubbles: ReturnType<typeof orderBubbles>) =>
      bubbles.map((b) => ({
        ...b,
        ageMs: 0,
        match: false,
        cells: b.cells.map((c) => ({ ...c, match: false })),
        patience: Math.round(b.patience * 20),
      }))
    expect(plain(guest)).toEqual(plain(host))
    // The host's screen would light for the guest's hands too, by the same rule.
    expect(
      orderBubbles(pair.host.latestState(), 'p2', undefined, NO_ARRIVALS).map((b) => b.match)
    ).toEqual([true, false])
  })

  it('starts the bubble on the guest who took the order at the reveal, like the host', async () => {
    const start = customerAtRegister()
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
    let firstAge: number | null = null
    await pair.run(ORDER_TICKS * TICK_MS + 600, 16, () => {
      const frame = pair.guest.getFrame()
      const [drawn] = orderBubbles(frame.current, 'p2', frame.ordersTick, NO_ARRIVALS)
      if (drawn && firstAge === null) firstAge = drawn.ageMs
    })
    expect(firstAge).not.toBeNull()
    expect(firstAge!).toBeLessThan(BUBBLE_CONFIG.popMs / 2)
    // The guest took the order, so only the guest sees its bubble; the host's state shows it the
    // same way for the guest.
    expect(pair.host.state.orders.map((o) => o.takenBy)).toEqual(['p2'])
    expect(orderBubbles(pair.host.latestState(), 'p1', undefined, NO_ARRIVALS)).toEqual([])
    const host = orderBubbles(pair.host.latestState(), 'p2', undefined, NO_ARRIVALS)
    const guest = orderBubbles(pair.guest.latestState(), 'p2', undefined, NO_ARRIVALS)
    expect(host).toHaveLength(1)
    expect(guest.map((b) => b.cells)).toEqual(host.map((b) => b.cells))
    expect(Math.abs(guest[0].ageMs - host[0].ageMs)).toBeLessThan(500)
    // Still there seconds later on both screens (until served or gone).
    await pair.run(8000)
    expect(orderBubbles(pair.host.latestState(), 'p2', undefined, NO_ARRIVALS)).toHaveLength(1)
    expect(orderBubbles(pair.guest.latestState(), 'p2', undefined, NO_ARRIVALS)).toHaveLength(1)
  })
})
