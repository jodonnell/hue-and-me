import {
  CONFIG,
  canBeHammered,
  canInSlot,
  hammerTicks,
  isAutoLid,
  matchCan,
  sealTicks,
  inShaker,
  shakerRunTicks,
  shakeTotal,
  formatOunces,
  pourAt,
  productionOpen,
  shakingDone,
  mixTotal,
  type Config,
  type GameState,
  type Station,
  upgradedConfig,
} from '@/src/sim'
import { baseIngredient, canPaintColor } from './baseLook'
import { PALETTE } from './palette'

/*
 * What the machines show above them, worked out from sim state alone so it can be tested without
 * PixiJS: the mixer's icon, the lid station's hammering bar and the shaker's clock.
 *
 * What the icon above each mixer shows (Mixing spec step 2), worked out from sim state alone so it can
 * be tested without PixiJS: while a can with paint sits in it, the color it sells as in words
 * (code and name, with a star for a perfect mix, "Custom mix", or how much is in it) and a swatch
 * for looks, and "Pouring…" while a canister's key is held.
 */

export interface MixerIcon {
  stationId: string
  /** "BLU-02 Sky Blue", "BLU-02 Sky Blue ★", "Custom mix" or "2.4 oz". */
  text: string
  /** Display color of the mix (looks only), or `null`. */
  swatch: number | null
  /** True while the mixer is pouring. */
  pouring: boolean
  /** True while a pour waits for production to start again (outside working hours). */
  paused: boolean
}

/** The icons to draw above mixers, one per mixer with something to show. */
export function mixerIcons(state: GameState, config: Config = CONFIG): MixerIcon[] {
  const icons: MixerIcon[] = []
  const working = productionOpen(state)
  for (const station of state.layout.stations) {
    if (station.type !== 'mixer') continue
    const can = canInSlot(state, station.id, 0)
    // 8.3: the whole can, its base included: a base waiting for pigments shows too.
    if (!can || mixTotal(can) === 0) continue
    // 7.2: while it's being mixed, only a full can is named as a color (see `matchCan`).
    const match = matchCan(can, config)
    const text =
      match.kind === 'color'
        ? `${formatOunces(match.amount)} oz ${match.color.code} ${match.color.name}${match.accuracy === 'perfect' ? ' ★' : ''}`
        : match.kind === 'custom'
          ? 'Custom mix'
          : `${formatOunces(mixTotal(can))} oz`
    const pouring = pourAt(state, station.id, 0) !== undefined
    icons.push({
      stationId: station.id,
      text,
      swatch: canPaintColor(can, config),
      pouring: pouring && working,
      paused: pouring && !working,
    })
  }
  return icons
}

/** The lid station's progress bar: a can with a lid not yet hammered shut, and how far along. */
export interface LidGauge {
  stationId: string
  slot: number
  canId: string
  /** An auto-lid hammer sealing the can by itself (no mallet; just the bar). */
  auto: boolean
  /** Ticks of hammering done, out of `total`. */
  ticks: number
  total: number
}

/** The shaker's clock: the can shaking in it, how far along, and whether it's done. */
export interface ShakerGauge {
  stationId: string
  slot: number
  canId: string
  /** Ticks shaken, out of `total` (this machine's ticks: an express shaker's are fewer). */
  ticks: number
  total: number
  done: boolean
  /** True while an unfinished shake is held because production has stopped (outside hours). */
  paused: boolean
  /**
   * Which of the shaker's two runs (8.3): an open base's short mix (`base`) or the lidded paint's
   * full shake (`paint`).
   */
  run: ShakerRun
}

/** The shaker's two runs: a short base mix, or the full paint shake (8.1). */
export type ShakerRun = 'base' | 'paint'

/** 8.3: what each run's clock fills with: the paint shake in the shaker's red, a base in water blue. */
export const RUN_FILL: Record<ShakerRun, number> = {
  paint: PALETTE.shakerBody,
  base: baseIngredient('water').color,
}

/** Seconds of hammering per blow of the mallet (looks only, so it lives here, not in sim config). */
export const HAMMER_BLOW_SECONDS = 0.25

/** Ticks of hammering per blow of the mallet at the config's tick rate (at least 1). */
export function hammerBlowTicks(config: Config = CONFIG): number {
  return Math.max(1, Math.round(HAMMER_BLOW_SECONDS * config.tickRate))
}

/** How many blows a lid has had so far (one every `hammerBlowTicks` ticks of hammering). */
export function hammerBlows(ticks: number, config: Config = CONFIG): number {
  return Math.floor(ticks / hammerBlowTicks(config))
}

/** How many blows shut a lid that takes `total` ticks of hammering. */
export function blowsToSeal(total: number, config: Config = CONFIG): number {
  return Math.max(1, Math.ceil(total / hammerBlowTicks(config)))
}

/** How many bulbs a lid station has in 3D: a blow each, with the store's upgrades. */
export function bulbCount(
  station: Readonly<Station>,
  config: Config,
  upgrades: Parameters<typeof upgradedConfig>[1]
): number {
  const own = upgradedConfig(config, upgrades)
  return blowsToSeal(isAutoLid(station, own) ? sealTicks(station, own) : hammerTicks(own), own)
}

/** Where in each blow the hammer stops resting on the lid, is all the way up, and starts down. */
const SWING = { hold: 0.12, top: 0.58, stay: 0.64 } as const

/**
 * How high the hammer is raised, 0 (on the lid) to 1, after `ticks` of hammering, so it comes down
 * just as each blow counts (`hammerBlows`, which the sparks and sounds go by). `counted` is how many
 * have: drawn a little ahead of the game, the hammer waits on the lid for the next one. The first
 * rises from `from`, where the hammer was.
 */
export function hammerRaise(
  ticks: number,
  counted: number,
  from = 0,
  config: Config = CONFIG
): number {
  const phase = Math.min(1, Math.max(0, ticks / hammerBlowTicks(config) - counted))
  const { hold, top, stay } = SWING
  if (phase <= hold) return counted === 0 ? from : 0
  if (phase < top) {
    const t = (phase - hold) / (top - hold)
    const start = counted === 0 ? from : 0
    return start + (1 - start) * t * (2 - t)
  }
  if (phase < stay) return 1
  // Faster and faster until it lands.
  const t = (phase - stay) / (1 - stay)
  return 1 - t * t
}

/**
 * `progress` (counted in standard-machine ticks, out of `standard`) in a machine's own ticks,
 * out of `own`: what its gauge counts down.
 */
function ownTicks(progress: number, standard: number, own: number): number {
  return standard === own || standard <= 0 ? progress : Math.round((progress * own) / standard)
}

/**
 * A progress bar for each lid station slot holding a can with a loose or part-hammered lid (an
 * auto-lid hammer's from the moment the can goes on).
 */
export function lidGauges(state: GameState, base: Config = CONFIG): LidGauge[] {
  // 6.9: machine times as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
  const gauges: LidGauge[] = []
  for (const station of state.layout.stations) {
    if (station.type !== 'lidStation') continue
    const auto = isAutoLid(station, config)
    const total = auto ? sealTicks(station, config) : hammerTicks(config)
    for (let slot = 0; slot < station.slots; slot++) {
      const can = canInSlot(state, station.id, slot)
      if (!can || !canBeHammered(can)) continue
      gauges.push({
        stationId: station.id,
        slot,
        canId: can.id,
        auto,
        ticks: ownTicks(can.hammerTicks, hammerTicks(config), total),
        total,
      })
    }
  }
  return gauges
}

/**
 * A clock for each shaker slot with a can in it (running, or done and waiting to be taken out),
 * counting this machine's time (an express shaker's clock runs out sooner); 8.3: an open base's
 * short mix as well as the paint's full shake, each with its own clock (`run`).
 */
export function shakerGauges(state: GameState, base: Config = CONFIG): ShakerGauge[] {
  // 6.9: machine times as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
  const gauges: ShakerGauge[] = []
  const working = productionOpen(state)
  for (const station of state.layout.stations) {
    if (station.type !== 'shaker') continue
    for (let slot = 0; slot < station.slots; slot++) {
      const can = canInSlot(state, station.id, slot)
      // 8.3: a base's short mix runs the shaker too.
      if (!can || !inShaker(can)) continue
      const total = shakerRunTicks(can, station, config)
      const done = shakingDone(can, config)
      gauges.push({
        stationId: station.id,
        slot,
        canId: can.id,
        ticks: done ? total : ownTicks(can.shakeTicks, shakeTotal(can, config), total),
        total,
        done,
        paused: !working && !done,
        run: can.state === 'baseShaking' ? 'base' : 'paint',
      })
    }
  }
  return gauges
}

/**
 * Smooths a machine's progress for drawing. The sim (or the host's snapshots) moves it a whole
 * tick at a time; a running machine is drawn moving on between ticks, up to one tick ahead of
 * the newest value, and never backwards, so the shaker's clock sweeps evenly on the guest too.
 * Progress that isn't running (a paused hammer) is drawn as it is.
 */
export interface ProgressSmoother {
  /**
   * The progress to draw for the machine `key`, in (fractional) ticks: `ticks` is the newest
   * value for can `canId`, `total` the most it can be, `nowMs` the frame time.
   */
  sample(
    key: string,
    canId: string,
    ticks: number,
    total: number,
    nowMs: number,
    running: boolean
  ): number
  /** Forgets every machine not in `keys`. */
  keep(keys: ReadonlySet<string>): void
}

export function createProgressSmoother(tickMs: number): ProgressSmoother {
  const entries = new Map<string, { canId: string; ticks: number; at: number; shown: number }>()
  return {
    sample(key, canId, ticks, total, nowMs, running) {
      let entry = entries.get(key)
      if (!entry || entry.canId !== canId || ticks < entry.ticks) {
        entry = { canId, ticks, at: nowMs, shown: ticks }
        entries.set(key, entry)
      } else if (ticks !== entry.ticks) {
        entry.ticks = ticks
        entry.at = nowMs
      }
      const ahead = running ? Math.min(1, Math.max(0, (nowMs - entry.at) / tickMs)) : 0
      entry.shown = Math.max(entry.shown, Math.min(total, ticks + ahead))
      return Math.min(total, entry.shown)
    },
    keep(keys) {
      for (const key of [...entries.keys()]) if (!keys.has(key)) entries.delete(key)
    },
  }
}
