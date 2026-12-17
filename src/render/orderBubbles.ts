import {
  CONFIG,
  carriedCans,
  colorByCode,
  customerMood,
  formatOunces,
  orderVisibleTo,
  patienceShare,
  planDelivery,
  recipeOunces,
  swatchColor,
  type Config,
  type CustomerMood,
  type GameState,
  type PlayerId,
  type SheenId,
} from '@/src/sim'
import type { Insets, Rect } from './camera'
import type { ScreenPoint } from './iso'
import { MOOD_COLORS, PALETTE } from './palette'
import { SHEEN_BANDS } from './supplyStock'

/*
 * Glanceable order bubbles (6.6, replacing 5.9's sentence bubbles). From the moment an order is
 * revealed until the customer is served or leaves, a small bubble over their head shows what
 * they still want: one swatch per kind of can in the order's colours, with its name, a sheen
 * pill and a "×2" count for repeats, so cans can be matched to customers without opening the
 * tickets. Each swatch is labelled with the color's name ("Butter Up"), as the customer asks
 * for it, not its catalog code. Next to the cans, their mood face and order number (the bubble takes the place of
 * their badge while it shows). The bubble's outline is their patience: a ring that empties back
 * to twelve o'clock and turns from green to red with their mood. If what this player holds
 * would be taken by that customer (the sim's own `planDelivery`, the rule Interact uses), the
 * bubble is highlighted and so are the swatches it would fill.
 *
 * 6.4's "thinking" bubble ("…") shows over the head while the order is being taken, in the same
 * spot, and the order bubble takes over at the reveal.
 *
 * Everything here comes from state alone (no protocol message, no sim state), so both screens
 * show the same bubbles; only the highlight differs, since it's about what each player holds.
 * `orderBubbleViews.ts` draws them in screen pixels; `layoutBubbles` keeps them on screen, off
 * the HUD, off this player's character where it can and from covering each other.
 */

/** Sizes, timings and looks of the bubbles (rendering only). Sizes in canvas pixels, times in ms. */
export const BUBBLE_CONFIG = {
  /**
   * Whether the order bubbles are drawn at all. Off for now (playtest: they moved about oddly
   * among the customers); the tickets at the top say what each customer wants, and their mood
   * badge shows instead. The "thinking" bubble (6.4) still shows.
   */
  showOrders: false,
  /** Pops in over this many ms from the reveal (not with reduced motion). */
  popMs: 200,
  /** Scale it pops in from. */
  popFrom: 0.8,
  padX: 7,
  padY: 6,
  radius: 11,
  /** The tail pointing at the customer: its width at the bubble and its length. */
  tailWidth: 16,
  tailHeight: 10,
  /** Canvas pixels between the customer's head and the tail's tip. */
  gap: 3,
  /** Canvas pixels kept clear of the view's edges and the HUD. */
  edgeMargin: 10,
  /** The bubble's opacity (nearly solid: small things must read at a glance). */
  fillAlpha: 0.95,
  /** The whole bubble's opacity while it covers this player's own character. */
  overlapAlpha: 0.35,
  /** The mood face and order number, left of the cans. */
  face: { radius: 10, column: 26, numberSize: 12 },
  /** Between the face column and the cans, and between cans. */
  columnGap: 5,
  cellGap: 4,
  /**
   * One kind of can: a swatch with the sheen pill in it, the color's name under it; wider with
   * a count ("×2") in the swatch as well, and with a long name (`nameCharWidth` is an upper
   * guess at one character of the name's bold type, so the layout needs no text measuring).
   */
  cell: {
    width: 48,
    wideWidth: 62,
    swatchInset: 4,
    swatchHeight: 20,
    nameSize: 11,
    nameCharWidth: 6.6,
    nameGap: 2,
    nameHeight: 14,
  },
  /** The patience ring along the outline (`steps`: redrawn only when it moves this much). */
  ring: { width: 3.5, contrastWidth: 5, steps: 72, track: 0xd9cfc3 },
  /** A matching can in hand: a glow round the bubble, pulsing unless motion is reduced. */
  highlight: { color: PALETTE.focus, fill: 0xfff4c2, width: 5, pad: 3, pulseMs: 1100 },
  /** A can already set aside in the pickup area: drawn faded. */
  readyAlpha: 0.45,
  /** Stacking: space between bubbles; how far a bubble may be moved off its spot. */
  stack: { spacing: 3, maxUp: 3.2, maxSide: 0.9 },
  /** 6.4: the "thinking" bubble while an order is being taken. */
  thinking: { text: '…', fontSize: 30, width: 58, height: 32 },
} as const

/** One kind of can a customer still wants. */
export interface BubbleCell {
  /** Catalog code ("BLU-02"): what the cell is, for matching and keys. */
  code: string
  /**
   * The amount and the color's name as the customer asks for it ("4 oz Butter Up", 7.2); the code
   * instead of the name if it isn't in the catalog.
   */
  name: string
  /** The amount asked for, in hundredths of an ounce (cells of different amounts aren't merged). */
  amount: number
  /** The color's swatch (0xRRGGBB); grey for a code not in the catalog. */
  swatch: number
  sheen: SheenId
  /** The sheen's short name ("SG"). */
  sheenShort: string
  /** How many such cans (shown as "×2" when more than one). */
  count: number
  /** Already set aside in the pickup area (drawn faded: it's handled, just not handed over). */
  ready: boolean
  /** What this player holds would fill it (`planDelivery`). */
  match: boolean
}

/** An order bubble to draw this frame. */
export interface OrderBubble {
  orderNumber: number
  customerId: string
  /** What they still want, in order (delivered cans drop out). */
  cells: BubbleCell[]
  mood: CustomerMood
  /** Share of patience left, 0..1. */
  patience: number
  /** Ms of game time since the order was revealed. */
  ageMs: number
  /** What this player holds would be taken by this customer. */
  match: boolean
}

/** A "thinking" bubble to draw this frame (6.4). */
export interface ThinkingBubble {
  customerId: string
  text: string
}

/**
 * The "thinking" bubbles in `state`: one over each customer whose order is being taken (from
 * the press at the register until the order is revealed), whoever is taking it.
 */
export function thinkingBubbles(state: Pick<GameState, 'customers'>): ThinkingBubble[] {
  return state.customers
    .filter((c) => c.phase === 'ordering' && c.ordering !== null)
    .map((c) => ({ customerId: c.id, text: BUBBLE_CONFIG.thinking.text }))
}

/** The swatch of a catalog color (as the tickets show it). */
function codeSwatch(code: string, config: Config): number {
  let known = swatches.get(config)
  if (!known) {
    known = new Map()
    swatches.set(config, known)
  }
  let swatch = known.get(code)
  if (swatch === undefined) {
    const color = colorByCode(code, config)
    swatch = (color && swatchColor(recipeOunces(color), config)) ?? PALETTE.metal
    known.set(code, swatch)
  }
  return swatch
}

/** Swatches worked out so far, by config and code (they never change). */
const swatches = new WeakMap<Config, Map<string, number>>()

/**
 * How opaque a cell is drawn: faded when it's already set aside in the pickup area, unless what
 * this player holds would fill it (a carried bundle's own cans are set aside, and they match).
 */
export function cellAlpha(cell: Pick<BubbleCell, 'ready' | 'match'>): number {
  return cell.ready && !cell.match ? BUBBLE_CONFIG.readyAlpha : 1
}

/**
 * The order bubbles in `state` at `now` (in ticks, fractional; default `state.tick`): one per
 * open order whose customer is still in the store and not leaving, by order number. `holder` is
 * this screen's player: only orders they see are shown (`orderVisibleTo`; all when `null`), and
 * bubbles their paint would go to are marked `match`.
 */
export function orderBubbles(
  state: GameState,
  holder: PlayerId | null,
  now: number = state.tick,
  config: Config = CONFIG
): OrderBubble[] {
  const tickMs = 1000 / config.tickRate
  const holding = holder !== null && carriedCans(state, holder).length > 0
  const bubbles: OrderBubble[] = []
  for (const order of state.orders) {
    if (order.status !== 'open') continue
    // From the user: only the player who took the order sees what's in it (`orderVisibleTo`);
    // the other sees the customer's badge (mood and order number) instead.
    if (holder !== null && !orderVisibleTo(order, holder)) continue
    const customer = state.customers.find((c) => c.id === order.customerId)
    if (!customer || customer.phase === 'leaving') continue
    let matched = new Set<number>()
    if (holding) {
      const plan = planDelivery(state, holder, customer, config)
      if (plan.ok) matched = new Set(plan.value.map((d) => d.item))
    }
    const cells: BubbleCell[] = []
    order.items.forEach((item, index) => {
      if (item.status === 'delivered') return
      const ready = item.status === 'ready'
      const match = matched.has(index)
      const same = cells.find(
        (c) =>
          c.code === item.color &&
          c.amount === item.amount &&
          c.sheen === item.sheen &&
          c.ready === ready &&
          c.match === match
      )
      if (same) {
        same.count++
        return
      }
      cells.push({
        code: item.color,
        name: `${formatOunces(item.amount)} oz ${colorByCode(item.color, config)?.name ?? item.color}`,
        amount: item.amount,
        swatch: codeSwatch(item.color, config),
        sheen: item.sheen,
        sheenShort: config.sheens.find((s) => s.id === item.sheen)?.shortName ?? item.sheen,
        count: 1,
        ready,
        match,
      })
    })
    if (cells.length === 0) continue
    bubbles.push({
      orderNumber: order.number,
      customerId: order.customerId,
      cells,
      mood: customerMood(customer, config),
      patience: patienceShare(customer),
      ageMs: Math.max(0, (now - order.placedTick) * tickMs),
      match: matched.size > 0,
    })
  }
  return bubbles.sort((a, b) => a.orderNumber - b.orderNumber)
}

/** What a bubble's contents depend on (redrawn only when this changes). */
export function bubbleContentKey(bubble: OrderBubble): string {
  const cells = bubble.cells.map(
    (c) => `${c.code}/${c.sheen}/${c.count}/${c.ready ? 1 : 0}/${c.match ? 1 : 0}`
  )
  return `${bubble.orderNumber}|${cells.join(',')}`
}

/** How wide one kind of can's cell is (wider with a count in its swatch, or a long name). */
export function cellWidth(cell: Pick<BubbleCell, 'count'> & { name?: string }): number {
  const { width, wideWidth, nameCharWidth, swatchInset } = BUBBLE_CONFIG.cell
  const base = cell.count > 1 ? wideWidth : width
  const name = cell.name ? Math.ceil(cell.name.length * nameCharWidth) + swatchInset * 2 : 0
  return Math.max(base, name)
}

/** Where each part of a bubble goes, relative to its box's top left, and the box's size. */
export function bubbleParts(cells: readonly (Pick<BubbleCell, 'count'> & { name?: string })[]): {
  width: number
  height: number
  face: { x: number; y: number }
  number: { x: number; y: number }
  /** Each cell's top left and width. */
  cells: { x: number; y: number; width: number }[]
} {
  const { padX, padY, face, columnGap, cellGap, cell } = BUBBLE_CONFIG
  let x = padX + face.column + columnGap
  const placed = cells.map((c) => {
    const width = cellWidth(c)
    const at = { x, y: padY, width }
    x += width + cellGap
    return at
  })
  return {
    width: (cells.length > 0 ? x - cellGap : x) + padX,
    height: padY * 2 + cell.swatchHeight + cell.nameGap + cell.nameHeight,
    face: { x: padX + face.column / 2, y: padY + face.radius },
    number: { x: padX + face.column / 2, y: padY + face.radius * 2 + 1 },
    cells: placed,
  }
}

/** The ring's colour for a mood: green when happy through yellow and orange to red. */
export function patienceColor(mood: CustomerMood): number {
  return MOOD_COLORS[mood]
}

/** Patience rounded to the ring's steps (it's redrawn only when this changes). */
export function ringStep(patience: number): number {
  const { steps } = BUBBLE_CONFIG.ring
  return Math.round(Math.min(1, Math.max(0, patience)) * steps)
}

/**
 * The patience ring: a polyline (flat x, y pairs) along a `width` × `height` rounded rectangle
 * (corner `radius`, top left at 0, 0) from the middle of the top edge clockwise, covering `share`
 * of the way round. Empty for a share of 0; the whole outline (closed) for 1.
 */
export function ringPath(width: number, height: number, radius: number, share: number): number[] {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  const s = Math.min(1, Math.max(0, share))
  if (s <= 0) return []
  // The outline, starting at the top's middle, as a list of points (corners in 6 steps each).
  const points: [number, number][] = [[width / 2, 0]]
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 1; i <= 6; i++) {
      const a = from + (i / 6) * (Math.PI / 2)
      points.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  points.push([width - r, 0])
  corner(width - r, r, -Math.PI / 2)
  points.push([width, height - r])
  corner(width - r, height - r, 0)
  points.push([r, height])
  corner(r, height - r, Math.PI / 2)
  points.push([0, r])
  corner(r, r, Math.PI)
  points.push([width / 2, 0])
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
    lengths.push(d)
    total += d
  }
  let left = total * s
  const out: number[] = [points[0][0], points[0][1]]
  for (let i = 1; i < points.length; i++) {
    const d = lengths[i - 1]
    if (left >= d) {
      out.push(points[i][0], points[i][1])
      left -= d
      continue
    }
    if (left > 0 && d > 0) {
      const t = left / d
      out.push(
        points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
        points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t
      )
    }
    break
  }
  return out
}

/** How a bubble looks this frame. */
export interface BubbleLook {
  /** The whole bubble's opacity (popping in). */
  alpha: number
  /** Its size (popping in), around the tail's tip. */
  scale: number
  fill: number
  fillAlpha: number
  border: number
  borderWidth: number
  text: number
  /** The patience ring's width, and the track it empties onto. */
  ringWidth: number
  track: number
}

/**
 * A bubble's look `ageMs` after its order was revealed: popping in, or (reduced motion) simply
 * there; nearly solid white with dark words, or (high contrast) solid white, a thick black
 * border, black words and a wider ring on a black track. A `match` (this player holds paint for
 * them) is pale yellow instead of white.
 */
export function bubbleLook(
  ageMs: number,
  still: boolean,
  highContrast: boolean,
  match = false
): BubbleLook {
  const { popMs, popFrom, fillAlpha, ring, highlight } = BUBBLE_CONFIG
  const fill = match ? highlight.fill : 0xffffff
  let alpha = 1
  let scale = 1
  if (!still && ageMs < popMs) {
    const t = Math.max(0, ageMs / popMs)
    alpha = Math.min(1, t / 0.75)
    // Ease out with a small overshoot.
    const u = t - 1
    scale = popFrom + (1 - popFrom) * (1 + 2.7 * u * u * u + 1.7 * u * u)
  }
  return highContrast
    ? {
        alpha,
        scale,
        fill,
        fillAlpha: 1,
        border: 0x000000,
        borderWidth: 2,
        text: 0x000000,
        ringWidth: ring.contrastWidth,
        track: 0x000000,
      }
    : {
        alpha,
        scale,
        fill,
        fillAlpha,
        border: 0x3b2f2a,
        borderWidth: 1.5,
        text: PALETTE.ink,
        ringWidth: ring.width,
        track: ring.track,
      }
}

/** The highlight's strength `timeMs` into the game (1 when still: a steady glow). */
export function highlightPulse(timeMs: number, still: boolean): number {
  if (still) return 1
  const { pulseMs } = BUBBLE_CONFIG.highlight
  return 0.7 + 0.3 * ((Math.sin((timeMs / pulseMs) * Math.PI * 2) + 1) / 2)
}

/** Dark or light letters, whichever reads on `background`. */
export function inkOn(background: number): number {
  const r = (background >> 16) & 0xff
  const g = (background >> 8) & 0xff
  const b = background & 0xff
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? PALETTE.ink : 0xffffff
}

/** The colour of a sheen's pill (the same bands as its tubs and cases, 6.5). */
export function sheenColor(sheen: SheenId): number {
  return SHEEN_BANDS[sheen]
}

/** Where a bubble goes on screen: its box, and the tail's tip and base. */
export interface BubblePlace {
  /** The box, in canvas pixels. */
  box: Rect
  /** Under the customer (tail pointing up) or, as usual, over them (pointing down). */
  below: boolean
  /** The tail's tip, at the customer. */
  tip: ScreenPoint
  /** The middle of the tail's base, on the box's edge. */
  baseX: number
  /** Whether the tail shows (not when the box had to be pushed over the customer). */
  tail: boolean
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function overlapArea(a: Rect, b: Rect): number {
  if (!overlaps(a, b)) return 0
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w * h
}

/** The middle of a tail's base for a box and tip, kept clear of the rounded corners. */
function tailBase(box: Rect, tip: ScreenPoint): number {
  const { radius, tailWidth } = BUBBLE_CONFIG
  const edge = radius + tailWidth / 2
  return box.width > edge * 2
    ? Math.max(box.x + edge, Math.min(tip.x, box.x + box.width - edge))
    : box.x + box.width / 2
}

/**
 * Places a `width` × `height` bubble for a customer whose feet are at `feet` and whose head is at
 * `head` (canvas pixels): over their head, or under their feet if there's no room over them (the
 * HUD's bands and corner boxes, the view's edges), slid sideways to stay on screen. `null` when
 * the customer is off screen (no bubble then: the ticket has the order).
 */
export function placeBubble(
  feet: ScreenPoint,
  head: ScreenPoint,
  width: number,
  height: number,
  view: { width: number; height: number },
  insets: Insets,
  obstacles: readonly Rect[] = []
): BubblePlace | null {
  if (feet.x < 0 || feet.x > view.width || head.y > view.height || feet.y < 0) return null
  const { edgeMargin: m, tailHeight, gap } = BUBBLE_CONFIG
  const left = insets.left + m
  const right = view.width - insets.right - m
  const top = insets.top + m
  const bottom = view.height - insets.bottom - m
  const x = Math.max(left, Math.min(feet.x - width / 2, right - width))
  const underY = feet.y + gap + tailHeight
  const overY = head.y - gap - tailHeight - height
  // How badly a box at `y` fits: pixels of it past the top or bottom, plus the area it shares
  // with HUD boxes (0 = fits).
  const misfit = (y: number) => {
    const box = { x, y, width, height }
    const outside = Math.max(0, top - y) + Math.max(0, y + height - bottom)
    let covered = 0
    for (const o of obstacles) covered += overlapArea(box, o)
    return outside * width + covered
  }
  // Over them unless under them fits better.
  const below = misfit(underY) < misfit(overY)
  const y = Math.max(top, Math.min(below ? underY : overY, bottom - height))
  const box = { x, y, width, height }
  const tip = below ? { x: feet.x, y: feet.y + gap } : { x: head.x, y: head.y - gap }
  // Pushed back over the customer (no room either side): no tail pointing into the box.
  const tail = below ? tip.y < y : tip.y > y + height
  return { box, below, tip, baseX: tailBase(box, tip), tail }
}

/** One bubble to lay out. */
export interface BubbleRequest {
  /** The customer's id (one bubble each). */
  id: string
  feet: ScreenPoint
  head: ScreenPoint
  width: number
  height: number
  /** Placed before (and drawn over) bubbles with a lower one: a match, the thinking bubble. */
  priority: number
}

/** A laid-out bubble: where it goes, and whether it still covers this player's character. */
export interface LaidOutBubble extends BubblePlace {
  covers: boolean
  /** How far it was moved from its own spot (pass back next frame as `previous`). */
  offset: { dx: number; dy: number }
}

/**
 * Lays out every bubble at once so they stay readable in a crowd: each goes to its spot
 * (`placeBubble`) and, if that covers a bubble already placed or this player's character
 * (`avoid`), moves to the free spot nearest it: above, beside or (for a bubble under its
 * customer) below one in the way, at most `stack.maxUp` heights up or `stack.maxSide` widths
 * sideways, staying on screen and off the HUD; with no free spot, the one covering least.
 * Higher `priority` first, then the nearest customers (lowest on screen) first, so the bubbles
 * of customers further back are the ones that move up. The order of the result is the order to
 * draw them in (last on top).
 *
 * `previous` is last frame's `offset` per id: a bubble that had to move keeps last frame's offset
 * while that spot is still free, so walking customers' bubbles don't jump between spots that are
 * about as good.
 */
export function layoutBubbles(
  requests: readonly BubbleRequest[],
  view: { width: number; height: number },
  insets: Insets,
  obstacles: readonly Rect[] = [],
  avoid: Rect | null = null,
  previous: ReadonlyMap<string, { dx: number; dy: number }> = new Map()
): Map<string, LaidOutBubble> {
  const { edgeMargin: m, stack } = BUBBLE_CONFIG
  const left = insets.left + m
  const right = view.width - insets.right - m
  const top = insets.top + m
  const bottom = view.height - insets.bottom - m
  const order = [...requests].sort(
    (a, b) =>
      b.priority - a.priority || b.feet.y - a.feet.y || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
  const placed: Rect[] = []
  const out: [string, LaidOutBubble][] = []
  const others = avoid ? [avoid] : []
  for (const request of order) {
    const base = placeBubble(
      request.feet,
      request.head,
      request.width,
      request.height,
      view,
      insets,
      obstacles
    )
    if (!base) continue
    const { width, height } = base.box
    const blocked = (box: Rect) =>
      placed.some((p) => overlaps(box, p)) || others.some((o) => overlaps(box, o))
    let box = base.box
    const inside = (c: Rect) =>
      c.x >= left &&
      c.x + width <= right &&
      c.y >= top &&
      c.y + height <= bottom &&
      !obstacles.some((o) => overlaps(c, o))
    const last = previous.get(request.id)
    const kept = last && {
      x: base.box.x + last.dx,
      y: base.box.y + last.dy,
      width,
      height,
    }
    if (
      blocked(box) &&
      kept &&
      (last.dx !== 0 || last.dy !== 0) &&
      inside(kept) &&
      !blocked(kept)
    ) {
      box = kept
    } else if (blocked(box)) {
      const s = stack.spacing
      const candidates: Rect[] = []
      for (const p of [...placed, ...others]) {
        candidates.push(
          base.below
            ? { x: box.x, y: p.y + p.height + s, width, height }
            : { x: box.x, y: p.y - height - s, width, height },
          { x: p.x + p.width + s, y: box.y, width, height },
          { x: p.x - width - s, y: box.y, width, height },
          base.below
            ? { x: p.x + p.width + s, y: p.y + p.height + s, width, height }
            : { x: p.x + p.width + s, y: p.y - height - s, width, height },
          base.below
            ? { x: p.x - width - s, y: p.y + p.height + s, width, height }
            : { x: p.x - width - s, y: p.y - height - s, width, height }
        )
      }
      const cost = (c: Rect) => {
        let covered = 0
        for (const p of placed) covered += overlapArea(c, p)
        for (const o of others) covered += overlapArea(c, o) * 2
        for (const o of obstacles) covered += overlapArea(c, o)
        const dx = Math.abs(c.x - base.box.x)
        const dy = Math.abs(c.y - base.box.y)
        return covered * 100 + dx * 1.5 + dy
      }
      let best = box
      let bestCost = cost(box)
      for (const c of candidates) {
        const dy = c.y - base.box.y
        if (base.below ? dy < 0 || dy > height * stack.maxUp : dy > 0 || -dy > height * stack.maxUp)
          continue
        if (Math.abs(c.x - base.box.x) > width * stack.maxSide) continue
        if (c.x < left || c.x + width > right || c.y < top || c.y + height > bottom) continue
        const value = cost(c)
        if (value < bestCost) {
          best = c
          bestCost = value
        }
      }
      box = best
    }
    const tip = base.tip
    const tail = base.below ? tip.y < box.y : tip.y > box.y + height
    placed.push(box)
    out.push([
      request.id,
      {
        box,
        below: base.below,
        tip,
        baseX: tailBase(box, tip),
        tail,
        covers: avoid !== null && overlaps(box, avoid),
        offset: { dx: box.x - base.box.x, dy: box.y - base.box.y },
      },
    ])
  }
  // Drawn last-placed first, so the first placed (nearest, matches) are on top.
  return new Map(out.reverse())
}
