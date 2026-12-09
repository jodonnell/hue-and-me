import {
  CONFIG,
  canChange,
  canHolder,
  customerMood,
  frontWarnings,
  secondsToTicks,
  stockWarnings,
  type Config,
  type GameState,
  type PlayerId,
  type StockWarning,
} from '@/src/sim'
import type { Settings } from './settings'
import type { SignalFeed } from './signals'

/*
 * Sound effects (the Audio spec): which sounds a change in the game makes, worked out from two
 * successive states, so both players hear the shared events (a customer coming in, a sale, the
 * lights going out) and each hears their own actions and their partner's. No protocol messages:
 * the guest hears what its snapshots show.
 *
 * Sounds follow the newest state this browser has (the sim's own on the host and in local play,
 * the newest snapshot on the guest; see `PlayableGame.latestState`), never the interpolated
 * picture, and once per event: id-keyed events (a customer, an order, a payment, a can's lid)
 * are remembered, a state older than the last one is ignored, and a jump of more than
 * `maxGapTicks` (a hidden tab, a reconnect) is taken in silently, so nothing old is replayed.
 *
 * The cue logic here is pure; a `SoundOutput` (Web Audio in the UI, a fake in tests) makes the
 * sounds. Session holds no browser API.
 */

export type SoundCueKind =
  | 'doorBell'
  | 'orderStarted'
  | 'orderTaken'
  | 'pickup'
  | 'place'
  | 'pour'
  | 'lid'
  | 'hammer'
  | 'sealed'
  | 'shakerStart'
  | 'shakerRattle'
  | 'baseSlosh'
  | 'shakerDone'
  | 'sale'
  | 'tip'
  | 'trash'
  | 'impatience'
  | 'customerLeft'
  | 'stockWarning'
  | 'purchase'
  | 'unlock'
  | 'ping'
  | 'message'
  | 'opening'
  | 'closing'
  | 'lightsOut'

/**
 * Whose doing a sound is: this player's own action, the partner's, or something shared (the
 * store, customers, machines running on their own).
 */
export type SoundSource = 'self' | 'partner' | 'shared'

export interface SoundCue {
  kind: SoundCueKind
  source: SoundSource
  /**
   * For events that happen once (a customer arriving, an order, a payment): heard at most once
   * per game, however the states arrive. Repeatable actions (picking a can up) have none.
   */
  key?: string
}

/** How loud each sound is and how often it may play (numbers for sound only). */
export const SOUND_CONFIG = {
  /**
   * Per cue: `volume` (0..1, before the player's volumes) and `minGapMs`, the least time between
   * two plays of it (more in the meantime are dropped, so a burst is one sound).
   */
  cues: {
    doorBell: { volume: 0.5, minGapMs: 400 },
    orderStarted: { volume: 0.4, minGapMs: 150 },
    orderTaken: { volume: 0.45, minGapMs: 200 },
    pickup: { volume: 0.4, minGapMs: 80 },
    place: { volume: 0.45, minGapMs: 80 },
    // At most about three glugs a second, however many mixers pour.
    pour: { volume: 0.3, minGapMs: 330 },
    lid: { volume: 0.4, minGapMs: 120 },
    // Hammering and shaking go on for a while: quiet, and never faster than the mallet.
    hammer: { volume: 0.22, minGapMs: 200 },
    sealed: { volume: 0.4, minGapMs: 150 },
    shakerStart: { volume: 0.35, minGapMs: 300 },
    shakerRattle: { volume: 0.18, minGapMs: 2500 },
    baseSlosh: { volume: 0.2, minGapMs: 1200 },
    shakerDone: { volume: 0.45, minGapMs: 300 },
    sale: { volume: 0.5, minGapMs: 150 },
    tip: { volume: 0.35, minGapMs: 150 },
    trash: { volume: 0.4, minGapMs: 200 },
    impatience: { volume: 0.3, minGapMs: 1500 },
    customerLeft: { volume: 0.4, minGapMs: 800 },
    stockWarning: { volume: 0.3, minGapMs: 4000 },
    purchase: { volume: 0.45, minGapMs: 400 },
    unlock: { volume: 0.45, minGapMs: 1000 },
    ping: { volume: 0.45, minGapMs: 150 },
    message: { volume: 0.45, minGapMs: 150 },
    opening: { volume: 0.5, minGapMs: 1000 },
    closing: { volume: 0.5, minGapMs: 1000 },
    lightsOut: { volume: 0.55, minGapMs: 1000 },
  } satisfies Record<SoundCueKind, { volume: number; minGapMs: number }>,
  /** How loud the partner's own actions are next to this player's (a hint of who did it). */
  partnerVolume: 0.7,
  /** A state more than this many ticks after the last one is taken in silently. */
  maxGapTicks: 40,
  /** Seconds of hammering per mallet tap (as the lid station's drawn blows). */
  hammerTapSeconds: 0.25,
  /** Seconds of shaking between two soft rattles while a shaker runs. */
  shakerRattleSeconds: 3,
  /** 8.3: seconds between two sloshes while a shaker mixes an open base (its short run). */
  baseSloshSeconds: 1.5,
  /** How many once-only events are remembered (far more than happen in a few seconds). */
  rememberedKeys: 512,
} as const

/**
 * The effects' loudness (0..1) from the settings: master × effects, each on a squared curve
 * (so the sliders feel even to the ear), and 0 when muted.
 */
export function effectsGain(settings: Pick<Settings, 'masterVolume' | 'effectsVolume' | 'muted'>) {
  if (settings.muted) return 0
  const curve = (volume: number) => (Math.min(100, Math.max(0, volume)) / 100) ** 2
  return curve(settings.masterVolume) * curve(settings.effectsVolume)
}

/** The music's loudness (0..1) from the settings, as `effectsGain` (see `music.ts`). */
export function musicGain(settings: Pick<Settings, 'masterVolume' | 'musicVolume' | 'muted'>) {
  return effectsGain({ ...settings, effectsVolume: settings.musicVolume })
}

/** The once-only key of a customer's order starting. */
const orderStartKey = (customerId: string) => `orderStart:${customerId}`

const working = (state: GameState) => state.day.phase === 'open' || state.day.phase === 'afterHours'

const spent = (state: GameState) => {
  const s = state.stats
  return (
    s.spentOnCans + s.spentOnBase + s.spentOnIngredients + s.spentOnStorage + s.spentOnEquipment
  )
}

const warningLevel = (warnings: readonly StockWarning[], product: string) =>
  warnings.find((w) => w.product === product)?.level ?? null

/**
 * The sounds the change from `prev` to `next` makes, heard by `selfId`'s player: nothing without
 * a previous state, or when `next` isn't newer. Each kind at most once per source.
 */
export function soundCues(
  prev: GameState | null,
  next: GameState,
  selfId: PlayerId,
  config: Config = CONFIG
): SoundCue[] {
  if (!prev || prev === next || next.tick < prev.tick) return []
  const cues: SoundCue[] = []
  const add = (kind: SoundCueKind, source: SoundSource, key?: string) => {
    if (cues.some((c) => c.kind === kind && c.source === source && c.key === key)) return
    cues.push(key === undefined ? { kind, source } : { kind, source, key })
  }
  const by = (id: PlayerId | null): SoundSource =>
    id === null ? 'shared' : id === selfId ? 'self' : 'partner'
  const sameDay = prev.day.number === next.day.number

  // The day: opening, closing time, lights out; a new day's purchases and unlocks.
  if (sameDay && prev.day.phase !== next.day.phase) {
    const day = next.day.number
    if (next.day.phase === 'open') add('opening', 'shared', `open:${day}`)
    if (next.day.phase === 'afterHours') add('closing', 'shared', `close:${day}`)
    if (next.day.phase === 'lightsOut') add('lightsOut', 'shared', `lightsOut:${day}`)
  }
  if (spent(next) > spent(prev)) add('purchase', 'shared')
  if (!sameDay && next.day.newUnlocks.length > 0) {
    add('unlock', 'shared', `unlock:${next.day.number}`)
  }

  // Customers: coming in, having their order taken, getting impatient, walking out unserved.
  const before = new Map(prev.customers.map((c) => [c.id, c]))
  for (const customer of prev.customers === next.customers ? [] : next.customers) {
    const old = before.get(customer.id)
    if (!old) {
      if (customer.phase !== 'leaving') add('doorBell', 'shared', `arrive:${customer.id}`)
      continue
    }
    if (customer.phase === 'leaving' && old.phase !== 'leaving') {
      if (customer.exit === 'angry') add('customerLeft', 'shared', `left:${customer.id}`)
      continue
    }
    if (customer.phase === 'leaving') continue
    // 6.4: Interact at the register starts the order: a register sound at once, by whoever
    // pressed (a customer orders once, so the guest's predicted start and the host's are one).
    if (customer.phase === 'ordering' && old.phase !== 'ordering') {
      add('orderStarted', by(customer.ordering?.playerId ?? null), orderStartKey(customer.id))
    }
    const mood = customerMood(customer, config)
    if (mood === 'impatient' && customerMood(old, config) !== 'impatient') {
      const stage = customer.orderNumber ?? 'queue'
      add('impatience', 'shared', `impatient:${customer.id}:${stage}`)
    }
  }

  // Orders and payments.
  const oldOrders = new Set(prev.orders.map((o) => o.number))
  for (const order of next.orders) {
    if (!oldOrders.has(order.number)) add('orderTaken', 'shared', `order:${order.number}`)
  }
  const lastPaid = prev.moneyEvents.reduce((m, e) => Math.max(m, e.id), 0)
  for (const event of next.moneyEvents) {
    if (event.id <= lastPaid) continue
    // Walking out to the customer earns an extra tip: it sounds like one.
    add(event.kind === 'sale' ? 'sale' : 'tip', 'shared', `money:${event.id}`)
  }

  // Supplies running low (while the store works; a new day's unlocks start at zero quietly).
  if (sameDay && working(next) && prev.stock !== next.stock) {
    const was = stockWarnings(prev, config)
    for (const warning of stockWarnings(next, config)) {
      const old = warningLevel(was, warning.product)
      if (old === warning.level || old === 'out') continue
      add('stockWarning', 'shared')
    }
  }
  // 5.10: the front's supplies (the can and sheen supplies, each mixer's canisters) running low.
  if (sameDay && working(next) && prev.front !== next.front) {
    const was = frontWarnings(prev, config)
    for (const warning of frontWarnings(next, config)) {
      const old =
        was.find((w) => w.product === warning.product && w.stationId === warning.stationId)
          ?.level ?? null
      if (old === warning.level || old === 'out') continue
      add('stockWarning', 'shared')
    }
  }

  // Cans: only while the store works (the review at the results moves and bins them quietly).
  if (!sameDay || !(working(next) || working(prev)) || prev.cans === next.cans) return cues
  const tapTicks = Math.max(1, secondsToTicks(SOUND_CONFIG.hammerTapSeconds, config))
  const rattleTicks = Math.max(1, secondsToTicks(SOUND_CONFIG.shakerRattleSeconds, config))
  const sloshTicks = Math.max(1, secondsToTicks(SOUND_CONFIG.baseSloshSeconds, config))
  const oldCans = new Map(prev.cans.map((c) => [c.id, c]))
  const kept = new Set<string>()
  for (const can of next.cans) {
    const old = oldCans.get(can.id)
    if (!old) {
      // A new can, from the can supply into someone's hands.
      const change = canChange(undefined, can, config)
      if (change.pickedUpBy) add('pickup', by(change.pickedUpBy))
      continue
    }
    kept.add(can.id)
    const change = canChange(old, can, config)
    const from = change.putDownBy
    if (change.pickedUpBy) add('pickup', by(change.pickedUpBy))
    else if (from) {
      if (change.lidded) add('lid', by(from), `lid:${can.id}`)
      else if (change.shakeStarted) add('shakerStart', by(from), `shake:${can.id}`)
      else add('place', by(from))
    } else if (change.lidded) add('lid', 'shared', `lid:${can.id}`)
    if (change.sheenAdded) add('pour', by(canHolder(can)))
    if (change.poured) add('pour', 'shared')
    if (change.sealed) add('sealed', 'shared', `sealed:${can.id}`)
    else if (Math.floor(can.hammerTicks / tapTicks) > Math.floor(old.hammerTicks / tapTicks)) {
      add('hammer', 'shared')
    }
    if (change.shaken) add('shakerDone', 'shared', `shaken:${can.id}`)
    else if (
      can.state === 'shaking' &&
      old.state === 'shaking' &&
      Math.floor(can.shakeTicks / rattleTicks) > Math.floor(old.shakeTicks / rattleTicks)
    ) {
      add('shakerRattle', 'shared')
    } else if (
      // 8.3: an open base sloshes round in its short run instead of rattling.
      can.state === 'baseShaking' &&
      old.state === 'baseShaking' &&
      Math.floor(can.shakeTicks / sloshTicks) > Math.floor(old.shakeTicks / sloshTicks)
    ) {
      add('baseSlosh', 'shared')
    }
  }
  // Paint wasted: a can in the bin, or paint poured out at the mixer (by whoever held the can).
  if (next.stats.waste > prev.stats.waste) {
    const gone = prev.cans.find((c) => !kept.has(c.id))
    add('trash', by(gone ? canHolder(gone) : null))
  }
  return cues
}

/**
 * The once-only keys of order starts `next` takes back: a customer shown having their order taken
 * in `prev` and back in the queue in `next`. The sim never does that; only a guest's predicted
 * press the host refused does (6.4), so the director forgets that start's sound and plays it
 * again when the order really starts.
 */
export function droppedOrderStarts(prev: GameState, next: GameState): string[] {
  if (prev.customers === next.customers) return []
  const was = new Map(prev.customers.map((c) => [c.id, c.phase]))
  return next.customers
    .filter((c) => c.phase === 'queueing' && was.get(c.id) === 'ordering')
    .map((c) => orderStartKey(c.id))
}

/**
 * The sounds new pings and quick messages make: entries on the board newer than `lastId`
 * (board ids only grow). Returns them with the newest id seen.
 */
export function signalCues(feed: SignalFeed, lastId: number): { cues: SoundCue[]; lastId: number } {
  const cues: SoundCue[] = []
  let newest = lastId
  for (const entry of feed.entries) {
    if (entry.id <= lastId) continue
    newest = Math.max(newest, entry.id)
    const kind: SoundCueKind = entry.signal.kind === 'ping' ? 'ping' : 'message'
    const source: SoundSource = entry.self ? 'self' : 'partner'
    if (!cues.some((c) => c.kind === kind && c.source === source)) cues.push({ kind, source })
  }
  return { cues, lastId: newest }
}

/** Where sounds go: Web Audio in the browser, a recorder in tests. */
export interface SoundOutput {
  /** The effects' overall loudness (0..1, `effectsGain`); 0 silences everything. */
  setVolume(gain: number): void
  /** Plays one sound at `volume` (0..1, before `setVolume`'s), now. */
  play(kind: SoundCueKind, volume: number): void
}

const SOURCE_ORDER: Record<SoundSource, number> = { self: 0, shared: 1, partner: 2 }

/** What a game's sounds are worked out from, each frame. */
export interface SoundFrame {
  /** The newest state (see `PlayableGame.latestState`). */
  state: GameState
  /** The pings and quick messages board. */
  signals: SignalFeed
  /** `effectsGain` of the current settings. */
  gain: number
  /** The page's clock, in ms (for the rate limits). */
  now: number
}

export interface SoundDirector {
  /** Takes this frame's state and plays what changed since the last one. */
  update(frame: SoundFrame): void
}

/**
 * One game's sounds for one player: diffs each frame's newest state against the last, drops
 * once-only events already heard, rate-limits each kind (`SOUND_CONFIG.cues`) and plays the
 * rest through `output` at the player's volume. Nothing plays when muted (or at volume 0), and
 * the first frame only sets the baseline, so joining or rejoining a game is silent.
 */
export function createSoundDirector({
  output,
  selfId,
  config = CONFIG,
}: {
  output: SoundOutput
  selfId: PlayerId
  config?: Config
}): SoundDirector {
  let last: GameState | null = null
  let lastSignal: number | null = null
  const heard = new Set<string>()
  const lastPlayed = new Map<SoundCueKind, number>()
  let volume: number | null = null

  const remember = (key: string) => {
    heard.add(key)
    if (heard.size > SOUND_CONFIG.rememberedKeys) {
      const oldest = heard.values().next().value
      if (oldest !== undefined) heard.delete(oldest)
    }
  }

  return {
    update({ state, signals, gain, now }) {
      if (gain !== volume) {
        volume = gain
        output.setVolume(gain)
      }
      let cues: SoundCue[] = []
      if (last && state.tick >= last.tick) {
        if (state.tick - last.tick <= SOUND_CONFIG.maxGapTicks) {
          cues = soundCues(last, state, selfId, config)
        }
        for (const key of droppedOrderStarts(last, state)) heard.delete(key)
        last = state
      } else if (!last || state.tick < last.tick - SOUND_CONFIG.maxGapTicks) {
        // The first state, or a different game (the clock went far back): a new baseline.
        last = state
      }
      if (lastSignal === null) {
        lastSignal = signals.entries.reduce((m, e) => Math.max(m, e.id), 0)
      } else {
        const fromSignals = signalCues(signals, lastSignal)
        lastSignal = fromSignals.lastId
        cues = cues.concat(fromSignals.cues)
      }

      // One sound per kind a frame: the loudest (this player's own, then shared, then partner's).
      cues.sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source])
      const played = new Set<SoundCueKind>()
      for (const cue of cues) {
        if (cue.key !== undefined) {
          if (heard.has(cue.key)) continue
          remember(cue.key)
        }
        if (gain <= 0 || played.has(cue.kind)) continue
        const { volume: loudness, minGapMs } = SOUND_CONFIG.cues[cue.kind]
        const at = lastPlayed.get(cue.kind)
        if (at !== undefined && now - at < minGapMs) continue
        lastPlayed.set(cue.kind, now)
        played.add(cue.kind)
        output.play(
          cue.kind,
          loudness * (cue.source === 'partner' ? SOUND_CONFIG.partnerVolume : 1)
        )
      }
    },
  }
}
