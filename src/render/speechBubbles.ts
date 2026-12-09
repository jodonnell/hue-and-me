import { CONFIG, colorByCode, type Config, type GameState, type SheenId } from '@/src/sim'
import type { Rect } from './camera'
import type { ScreenPoint } from './iso'
import {
  MULTI_FRAMES,
  MULTI_REACTIONS,
  PERSONALITIES,
  PROJECTS,
  REACTIONS,
  REASONS,
  SINGLE_FRAMES,
  type Personality,
} from './speechPhrases'

/*
 * Customer speech bubbles (5.9): when an order is revealed at the register, the customer says
 * what they want in a big, see-through bubble under them ("Hello! I'd like to paint my baby's
 * room Baby Blue (BLU-03), Matte."). Purely a picture: it never locks controls or pauses
 * anything, and it isn't in the sim, the protocol or saves.
 *
 * Everything here is worked out from state alone, so both screens agree without any message:
 * - which bubbles show comes from each order's `placedTick` (the reveal tick, the same change the
 *   "order taken" sound plays on) against the state's tick: a bubble lasts a few seconds of game
 *   time, so it stays while the game is paused and a reconnect never replays an old one;
 * - the words come from fixed phrase tables (`speechPhrases.ts`): the greeting and project are
 *   dealt from a per-day shuffle by order number (so a day never repeats one until the table runs
 *   out), the rest picked by a hash of the day, customer and order, so host and guest show the
 *   same line.
 * `speechBubbleViews.ts` draws them in screen space (`placeBubble` keeps them on screen).
 *
 * 6.4: while a player takes an order (the customer's `ordering` phase, from the press until the
 * reveal) the customer shows a small "thinking" bubble ("…") over their head instead, so a press
 * at the register shows at once. Also from state alone (`thinkingBubbles`). 6.6 reworks the order
 * bubbles and builds on it.
 */

/** Timings and sizes of the bubbles (rendering only). Durations in ms, sizes in canvas pixels. */
export const SPEECH_CONFIG = {
  /** How long a one-can order's bubble shows, from the reveal. */
  durationMs: 5500,
  /** Extra time per extra can (longer lines take longer to read). */
  extraPerCanMs: 1000,
  /** Fades out over the last this many ms (not with reduced motion). */
  fadeMs: 700,
  /** Pops in over this many ms (not with reduced motion). */
  popMs: 200,
  /** Scale it pops in from. */
  popFrom: 0.8,
  /** At most this many bubbles at once (the newest orders win). */
  maxShown: 3,
  fontSize: 21,
  lineHeight: 27,
  /** Widest a bubble gets; narrower on small windows (`maxWidthShare` of the view). */
  maxWidth: 420,
  maxWidthShare: 0.6,
  padX: 18,
  padY: 12,
  radius: 18,
  /** The tail pointing at the customer: its width at the bubble and its length. */
  tailWidth: 26,
  tailHeight: 16,
  /** Canvas pixels between the customer (feet below, badge above) and the tail's tip. */
  gap: 6,
  /** Canvas pixels kept clear of the view's edges and the HUD. */
  edgeMargin: 10,
  /** The bubble's opacity (the store shows through; the words are always solid). */
  fillAlpha: 0.8,
  /** The whole bubble's opacity while it covers this player's own character. */
  overlapAlpha: 0.35,
  /** 6.4: the "thinking" bubble over a customer whose order is being taken. */
  thinking: {
    text: '…',
    fontSize: 30,
    /** Its box: wide enough for the dots, short (the dots sit low in their line). */
    width: 64,
    height: 34,
  },
} as const

/** What a customer asks for: a catalog color code and a sheen, per can. */
export interface SpokenItem {
  color: string
  sheen: SheenId
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six']

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n)
}

/** A 32-bit FNV-1a hash of `text`. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** A stream of choices from one seed (each draw mixes the seed again). */
function chooser(seed: number) {
  let state = seed
  return (count: number): number => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) >>> 0
    state = (state + 0x9e3779b9) >>> 0
    return ((state ^ (state >>> 16)) >>> 0) % count
  }
}

/** "Baby Blue (BLU-03)", or the code alone for a color not in the catalog. */
function colorText(code: string, config: Config): string {
  const color = colorByCode(code, config)
  return color ? `${color.name} (${code})` : code
}

function sheenText(sheen: SheenId, config: Config): string {
  return config.sheens.find((s) => s.id === sheen)?.name ?? sheen
}

/** "two cans of Sky Blue (BLU-02), Matte", or "two cans: Sky Blue (BLU-02) Matte and …". */
function listText(items: readonly SpokenItem[], config: Config): string {
  const groups: { item: SpokenItem; count: number }[] = []
  for (const item of items) {
    const group = groups.find((g) => g.item.color === item.color && g.item.sheen === item.sheen)
    if (group) group.count++
    else groups.push({ item, count: 1 })
  }
  const cans = `${numberWord(items.length)} cans`
  if (groups.length === 1) {
    const { item } = groups[0]
    return `${cans} of ${colorText(item.color, config)}, ${sheenText(item.sheen, config)}`
  }
  const counted = groups.some((g) => g.count > 1)
  const parts = groups.map(
    ({ item, count }) =>
      `${counted ? `${numberWord(count)} ` : ''}${colorText(item.color, config)} ${sheenText(item.sheen, config)}`
  )
  const last = parts.pop()
  return `${cans}: ${parts.join(', ')} and ${last}`
}

/**
 * The game and day an order belongs to (`GameState.day`'s `seed` and `number`): with the customer
 * and order number it picks the words, so a new game or day doesn't repeat the last one's lines.
 */
export interface SpeechDay {
  seed: number
  day: number
}

/** The `SpeechDay` of a state. */
export function speechDay(state: GameState): SpeechDay {
  return { seed: state.day.seed, day: state.day.number }
}

/**
 * Lines must be readable in the bubble's few seconds: past these many characters the optional
 * parts (a reaction, the closer, the reason, then the greeting) are dropped.
 */
export const SPEECH_MAX_CHARS = { single: 160, multi: 230 } as const

/** Every greeting, with whose it is (a day's greetings are dealt from these). */
const OPENERS: readonly { personality: Personality; text: string }[] = PERSONALITIES.flatMap(
  (personality) => personality.openers.map((text) => ({ personality, text }))
)

/** Recently dealt per-day orders of a table (pure: the same key always gives the same order). */
const shuffles = new Map<string, readonly number[]>()

/** The day's order of a table of `size` entries: a seeded permutation of 0..size-1. */
function dayShuffle(when: SpeechDay, table: string, size: number): readonly number[] {
  const key = `${when.seed}#${when.day}#${table}#${size}`
  const known = shuffles.get(key)
  if (known) return known
  const pick = chooser(hash(key))
  const order = Array.from({ length: size }, (_, i) => i)
  for (let i = size - 1; i > 0; i--) {
    const j = pick(i + 1)
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  if (shuffles.size >= 32) shuffles.clear()
  shuffles.set(key, order)
  return order
}

/**
 * The entry of `table` for an order: the day's shuffle of the table, read at the order number.
 * Order numbers within a day are consecutive, so a day's orders never repeat an entry until all
 * of the table has been used.
 */
function dealt<T>(table: readonly T[], name: string, orderNumber: number, when: SpeechDay): T {
  const order = dayShuffle(when, name, table.length)
  const slot = ((Math.floor(orderNumber) % table.length) + table.length) % table.length
  return table[order[slot]]
}

/** What an order's customer will say, before it's put into words. */
export interface SpeechPicks {
  personality: string
  opener: string
  project: string
}

/** The greeting and project of an order (no two orders of a day share either, while they last). */
export function speechPicks(orderNumber: number, when: SpeechDay): SpeechPicks {
  const opener = dealt(OPENERS, 'opener', orderNumber, when)
  return {
    personality: opener.personality.name,
    opener: opener.text,
    project: dealt(PROJECTS, 'project', orderNumber, when),
  }
}

/** Capitalises the first letter of each sentence. */
function sentenceCase(text: string): string {
  return text.replace(
    /(^|[.!?]\s+)([a-z])/g,
    (_, start: string, letter: string) => `${start}${letter.toUpperCase()}`
  )
}

/**
 * What the customer says when their order is revealed: a greeting, the project and each can
 * (color name and code, and sheen), sometimes why, a word about the colour and a closing remark,
 * in the manner of one of a few personalities. The greeting and project are dealt from a per-day
 * shuffle by order number (no repeats within a day); the rest is picked by a hash of the day,
 * the customer and the order. The same customer, order and day always give the same words, on
 * every screen.
 */
export function speechLine(
  customerId: string,
  orderNumber: number,
  items: readonly SpokenItem[],
  when: SpeechDay = { seed: 0, day: 0 },
  config: Config = CONFIG
): string {
  const opener = dealt(OPENERS, 'opener', orderNumber, when)
  const { personality } = opener
  if (items.length === 0) return opener.text
  const project = dealt(PROJECTS, 'project', orderNumber, when)
  const pick = chooser(hash(`${when.seed}#${when.day}#${customerId}#${orderNumber}`))
  const chance = (p: number) => pick(1000) < p * 1000
  const single = items.length === 1
  const own = single ? personality.single : personality.multi
  const shared = single ? SINGLE_FRAMES : MULTI_FRAMES
  const frames = personality.ownFramesOnly ? own : [...own, ...shared]
  const frame = frames[pick(frames.length)]
  const reason = chance(personality.talk * 0.2) ? dealt(REASONS, 'reason', orderNumber, when) : ''
  const closer = chance(0.5) ? personality.closers[pick(personality.closers.length)] : ''
  let values: Record<string, string>
  let reactions: readonly string[] = REACTIONS
  if (single) {
    const [item] = items
    const color = colorText(item.color, config)
    const sheen = sheenText(item.sheen, config)
    values = {
      c: `${color}, ${sheen}`,
      m: `${color} in ${sheen}`,
      s: `${color} with ${/^[aeiou]/i.test(sheen) ? 'an' : 'a'} ${sheen} finish`,
    }
  } else {
    values = { l: listText(items, config) }
    if (new Set(items.map((i) => `${i.color}/${i.sheen}`)).size > 1) reactions = MULTI_REACTIONS
  }
  const reaction = chance(personality.talk * 0.12) ? reactions[pick(reactions.length)] : ''
  const say = (
    frameText: string,
    parts: { opener?: string; reason?: string; extras?: string[] }
  ) => {
    const said = frameText.replace(/\{(\w)\}/g, (_, key: string) => {
      if (key === 'p' || key === 'P') return project
      if (key === 'r') return parts.reason ? ` ${parts.reason}` : ''
      return values[key] ?? ''
    })
    const words = [parts.opener ?? '', said, ...(parts.extras ?? [])].filter((w) => w !== '')
    return sentenceCase(words.join(' '))
  }
  const cap = single ? SPEECH_MAX_CHARS.single : SPEECH_MAX_CHARS.multi
  const tries = [
    say(frame, { opener: opener.text, reason, extras: [reaction, closer] }),
    say(frame, { opener: opener.text, reason, extras: [closer] }),
    say(frame, { opener: opener.text, reason }),
    say(frame, { opener: opener.text }),
    say(frame, {}),
    say(single ? 'I need {m} for {p}.' : 'I need {l} for {p}.', {}),
  ]
  return tries.find((line) => line.length <= cap) ?? say(single ? 'I need {m}.' : 'I need {l}.', {})
}

/** A bubble to draw this frame. */
export interface SpeechBubble {
  orderNumber: number
  customerId: string
  text: string
  /** Ms of game time since the order was revealed. */
  ageMs: number
  /** How long it shows in all, in ms. */
  durationMs: number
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
    .map((c) => ({ customerId: c.id, text: SPEECH_CONFIG.thinking.text }))
}

/** How long the bubble for an order of `cans` cans shows, in ms. */
export function bubbleDuration(cans: number): number {
  return SPEECH_CONFIG.durationMs + Math.max(0, cans - 1) * SPEECH_CONFIG.extraPerCanMs
}

/**
 * The bubbles showing in `state` at `now` (in ticks, fractional; default `state.tick`): one per
 * order revealed within its bubble's duration whose customer is still in the store (not
 * leaving), newest first, at most `SPEECH_CONFIG.maxShown`.
 */
export function speechBubbles(
  state: GameState,
  now: number = state.tick,
  config: Config = CONFIG
): SpeechBubble[] {
  const tickMs = 1000 / config.tickRate
  const bubbles: SpeechBubble[] = []
  const when = speechDay(state)
  for (const order of state.orders) {
    const ageMs = (now - order.placedTick) * tickMs
    const durationMs = bubbleDuration(order.items.length)
    if (!(ageMs >= 0 && ageMs < durationMs)) continue
    const customer = state.customers.find((c) => c.id === order.customerId)
    if (!customer || customer.phase === 'leaving') continue
    bubbles.push({
      orderNumber: order.number,
      customerId: order.customerId,
      text: speechLine(order.customerId, order.number, order.items, when, config),
      ageMs,
      durationMs,
    })
  }
  bubbles.sort((a, b) => b.orderNumber - a.orderNumber)
  return bubbles.slice(0, SPEECH_CONFIG.maxShown)
}

/** How a bubble looks this frame. */
export interface BubbleLook {
  /** The whole bubble's opacity. */
  alpha: number
  /** Its size (popping in), around the tail's tip. */
  scale: number
  fill: number
  fillAlpha: number
  border: number
  borderWidth: number
  text: number
  /** An outline round the letters (high contrast), else 0. */
  textStroke: number
}

/**
 * A bubble's look `ageMs` into its `durationMs`: popping in and fading out, or (reduced motion)
 * simply there until it's gone; see-through white with dark words, or (high contrast) solid
 * white, a thick black border and black words with a white outline.
 */
export function bubbleLook(
  ageMs: number,
  durationMs: number,
  still: boolean,
  highContrast: boolean
): BubbleLook {
  const { fadeMs, popMs, popFrom, fillAlpha } = SPEECH_CONFIG
  const shown = ageMs >= 0 && ageMs < durationMs
  let alpha = shown ? 1 : 0
  let scale = 1
  if (shown && !still) {
    alpha = Math.min(1, ageMs / (popMs * 0.75), (durationMs - ageMs) / fadeMs)
    const t = Math.min(1, ageMs / popMs)
    // Ease out with a small overshoot.
    const u = t - 1
    scale = popFrom + (1 - popFrom) * (1 + 2.7 * u * u * u + 1.7 * u * u)
  }
  return highContrast
    ? {
        alpha,
        scale,
        fill: 0xffffff,
        fillAlpha: 1,
        border: 0x000000,
        borderWidth: 4,
        text: 0x000000,
        textStroke: 3,
      }
    : {
        alpha,
        scale,
        fill: 0xffffff,
        fillAlpha,
        border: 0x3b2f2a,
        borderWidth: 2.5,
        text: 0x2b211d,
        textStroke: 0,
      }
}

/** Where a bubble goes on screen: its box, and the tail's tip and base. */
export interface BubblePlace {
  /** The box, in canvas pixels. */
  box: Rect
  /** Under the customer (tail pointing up) or, without room there, over them (pointing down). */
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

/**
 * Places a `width` × `height` bubble for a customer whose feet are at `feet` and whose badge's
 * top is at `head` (canvas pixels): under them, or over them if there's no room under (the HUD's
 * bands and corner boxes, the view's edges), slid sideways to stay on screen. With `prefer`
 * `'above'` (the thinking bubble), over them unless under fits better. `null` when the customer
 * is off screen (no bubble then: the ticket has the order).
 */
export function placeBubble(
  feet: ScreenPoint,
  head: ScreenPoint,
  width: number,
  height: number,
  view: { width: number; height: number },
  insets: { top: number; right: number; bottom: number; left: number },
  obstacles: readonly Rect[] = [],
  prefer: 'below' | 'above' = 'below'
): BubblePlace | null {
  if (feet.x < 0 || feet.x > view.width || head.y > view.height || feet.y < 0) return null
  const { edgeMargin: m, tailHeight, gap, radius, tailWidth } = SPEECH_CONFIG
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
    for (const o of obstacles) {
      if (!overlaps(box, o)) continue
      const w = Math.min(box.x + width, o.x + o.width) - Math.max(box.x, o.x)
      const h = Math.min(box.y + height, o.y + o.height) - Math.max(box.y, o.y)
      covered += w * h
    }
    return outside * width + covered
  }
  // Under them unless over them fits better (or the other way round).
  const below =
    prefer === 'below' ? misfit(underY) <= misfit(overY) : misfit(underY) < misfit(overY)
  const y = Math.max(top, Math.min(below ? underY : overY, bottom - height))
  const box = { x, y, width, height }
  const edge = radius + tailWidth / 2
  const baseX =
    width > edge * 2 ? Math.max(x + edge, Math.min(feet.x, x + width - edge)) : x + width / 2
  const tip = below ? { x: feet.x, y: feet.y + gap } : { x: head.x, y: head.y - gap }
  // Pushed back over the customer (no room either side): no tail pointing into the box.
  const tail = below ? tip.y < y : tip.y > y + height
  return { box, below, tip, baseX, tail }
}

/** True if a bubble's box covers any part of `rect` (this player's character, say). */
export function bubbleCovers(place: BubblePlace, rect: Rect): boolean {
  return overlaps(place.box, rect)
}
