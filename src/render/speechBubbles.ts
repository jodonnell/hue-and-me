import { CONFIG, colorByCode, type Config, type GameState, type SheenId } from '@/src/sim'
import type { Rect } from './camera'
import type { ScreenPoint } from './iso'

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
 * - the words are picked from fixed phrase tables by a hash of the customer's id and the order
 *   number, so host and guest show the same line.
 * `speechBubbleViews.ts` draws them in screen space (`placeBubble` keeps them on screen).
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
} as const

/** What a customer asks for: a catalog color code and a sheen, per can. */
export interface SpokenItem {
  color: string
  sheen: SheenId
}

/** Small personalities: how a customer starts and (sometimes) ends what they say. */
const PERSONALITIES: readonly { openers: readonly string[]; closers: readonly string[] }[] = [
  // Polite.
  {
    openers: ['Hello!', 'Good day to you!', 'Pardon me, hello!'],
    closers: ['Thank you kindly.', "Whenever you're ready.", 'Much obliged!'],
  },
  // Cheerful.
  {
    openers: ['Hi there!', 'Hiya!', 'Oh, hello!', 'Hey! Love the shop.'],
    closers: ["It's going to look great!", 'Thanks a bunch!', 'Wish me luck!'],
  },
  // In a hurry.
  {
    openers: ['Sorry, bit of a rush!', 'Phew, made it!', 'Quick one, please!'],
    closers: ['As fast as you can, please!', "I'll be right here, tapping my foot.", 'Hurry!'],
  },
  // Chatty.
  {
    openers: ["Oh good, you're open!", 'Hello, hello!', 'Hi! Lovely day for painting.'],
    closers: [
      'My neighbour will be so jealous.',
      "I've been planning this for weeks!",
      "I'll go look at the brushes.",
    ],
  },
  // Shy.
  {
    openers: ['Um, hi.', 'Hello… sorry.', 'Oh! Hi.'],
    closers: ["If that's okay.", 'Thank you…', "Only if it's no trouble."],
  },
]

/** What they're painting (original, everyday projects). */
const PROJECTS: readonly string[] = [
  "my baby's room",
  'the nursery',
  'my kitchen',
  'the garden fence',
  'the bike shed',
  "my daughter's dollhouse",
  'my little rowing boat',
  'a garden gnome',
  'the front door',
  'our hallway',
  'the bathroom ceiling',
  'the treehouse',
  'the porch swing',
  'my art studio',
  "the dog's kennel",
  "Grandpa's rocking chair",
  'the mailbox',
  'my bookshelves',
  'the guest bedroom',
  'the garage door',
  'a birdhouse',
  'the attic stairs',
  'an old dresser',
  'the toy chest',
  'the window boxes',
  'the playroom',
  'the chicken coop',
  'a skateboard ramp',
  "the school play's backdrop",
  'my reading nook',
]

/** One-can lines: `{p}` the project, `{c}` the paint ending a sentence, `{m}` mid-sentence. */
const SINGLE_FRAMES: readonly string[] = [
  "I'd like to paint {p} {c}.",
  "I'm doing {p} in {c}.",
  '{P} could use a fresh coat of {c}.',
  'Could I get {m} for {p}?',
  "I'm turning {p} {c}.",
  'I need {m} for {p}.',
]

/** Several-can lines: `{p}` the project, `{l}` the list ("two cans: …"). */
const MULTI_FRAMES: readonly string[] = [
  "I'm doing {p}, so I need {l}.",
  "For {p} I'd like {l}.",
  'Big job today: {p}. I need {l}.',
  "I'm redoing {p}. Could I have {l}?",
]

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six']

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n)
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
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
 * What the customer says when their order is revealed: a greeting, the project and each can
 * (color name and code, and sheen), sometimes a closing remark for one-can orders. The same
 * customer, order and day always give the same words, on every screen.
 */
export function speechLine(
  customerId: string,
  orderNumber: number,
  items: readonly SpokenItem[],
  when: SpeechDay = { seed: 0, day: 0 },
  config: Config = CONFIG
): string {
  const pick = chooser(hash(`${when.seed}#${when.day}#${customerId}#${orderNumber}`))
  const personality = PERSONALITIES[pick(PERSONALITIES.length)]
  const opener = personality.openers[pick(personality.openers.length)]
  const project = PROJECTS[pick(PROJECTS.length)]
  if (items.length === 0) return opener
  const fill = (frame: string, values: Record<string, string>) =>
    frame.replace(/\{(\w)\}/g, (_, key: string) => values[key] ?? '')
  if (items.length === 1) {
    const [item] = items
    const color = colorText(item.color, config)
    const sheen = sheenText(item.sheen, config)
    const frame = SINGLE_FRAMES[pick(SINGLE_FRAMES.length)]
    const said = fill(frame, {
      p: project,
      P: capitalize(project),
      c: `${color}, ${sheen}`,
      m: `${color} in ${sheen}`,
    })
    const closer = pick(2) === 0 ? ` ${personality.closers[pick(personality.closers.length)]}` : ''
    return `${opener} ${said}${closer}`
  }
  const frame = MULTI_FRAMES[pick(MULTI_FRAMES.length)]
  return `${opener} ${fill(frame, { p: project, P: capitalize(project), l: listText(items, config) })}`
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
 * bands and corner boxes, the view's edges), slid sideways to stay on screen. `null` when the
 * customer is off screen (no bubble then: the ticket has the order).
 */
export function placeBubble(
  feet: ScreenPoint,
  head: ScreenPoint,
  width: number,
  height: number,
  view: { width: number; height: number },
  insets: { top: number; right: number; bottom: number; left: number },
  obstacles: readonly Rect[] = []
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
  // Under them unless over them fits better.
  const below = misfit(underY) <= misfit(overY)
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
