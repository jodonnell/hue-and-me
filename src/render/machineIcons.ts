import {
  CONFIG,
  canBeHammered,
  canInSlot,
  hammerTicks,
  isAutoLid,
  machineStatuses,
  matchMix,
  sealTicks,
  shakerTicks,
  formatOunces,
  pourAt,
  productionOpen,
  shakeTicks,
  shakingDone,
  swatchColor,
  totalOunces,
  type Config,
  type GameState,
  type MachineStatus,
  upgradedConfig,
} from '@/src/sim'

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
    const target = canInSlot(state, station.id, 0)?.ounces
    if (!target || totalOunces(target) === 0) continue
    const match = matchMix(target, config)
    const text =
      match.kind === 'color'
        ? `${match.color.code} ${match.color.name}${match.accuracy === 'perfect' ? ' ★' : ''}`
        : match.kind === 'custom'
          ? 'Custom mix'
          : `${formatOunces(totalOunces(target))} oz`
    const pouring = pourAt(state, station.id, 0) !== undefined
    icons.push({
      stationId: station.id,
      text,
      swatch: swatchColor(target, config),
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
  /** An auto-lid hammer sealing the can by itself (no mallet; "Sealing n%"). */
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
}

/** A machine slot's state tag (available, occupied, processing, complete, missing, invalid). */
export interface MachineLabel {
  stationId: string
  slot: number
  status: MachineStatus
  /** "Free", "In use", "Working", "Paused", "Done", "Low stock" or "Bad mix". */
  text: string
  /** The shape drawn beside the words, so no state is told by color alone. */
  icon: MachineTagIcon
}

/**
 * The icons on machine state tags, each a different shape: an empty ring (free), a filled dot
 * (in use), a three-quarter arc (working), two bars (paused), a tick (done), a drop with a slash
 * (low stock), a cross (bad mix).
 */
export type MachineTagIcon = 'ring' | 'dot' | 'arc' | 'pause' | 'check' | 'noDrop' | 'cross'

/** Words and icon for each machine state (the UI spec's list), and for a held "Paused". */
export const MACHINE_TAGS: Readonly<
  Record<MachineStatus | 'paused', { text: string; icon: MachineTagIcon }>
> = {
  available: { text: 'Free', icon: 'ring' },
  occupied: { text: 'In use', icon: 'dot' },
  processing: { text: 'Working', icon: 'arc' },
  paused: { text: 'Paused', icon: 'pause' },
  complete: { text: 'Done', icon: 'check' },
  missingIngredients: { text: 'Low stock', icon: 'noDrop' },
  invalid: { text: 'Bad mix', icon: 'cross' },
}

/** A state tag for every machine slot in the store (see `machineStatuses` in the sim). */
export function machineLabels(state: GameState, config: Config = CONFIG): MachineLabel[] {
  return machineStatuses(state, config).map(({ stationId, slot, status, paused }) => {
    const tag = MACHINE_TAGS[paused ? 'paused' : status]
    return { stationId, slot, status, text: tag.text, icon: tag.icon }
  })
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
 * counting this machine's time (an express shaker's clock runs out sooner).
 */
export function shakerGauges(state: GameState, base: Config = CONFIG): ShakerGauge[] {
  // 6.9: machine times as the store's upgrades make them.
  const config = upgradedConfig(base, state.upgrades)
  const gauges: ShakerGauge[] = []
  const working = productionOpen(state)
  for (const station of state.layout.stations) {
    if (station.type !== 'shaker') continue
    const total = shakerTicks(station, config)
    for (let slot = 0; slot < station.slots; slot++) {
      const can = canInSlot(state, station.id, slot)
      if (!can || can.state !== 'shaking') continue
      const done = shakingDone(can, config)
      gauges.push({
        stationId: station.id,
        slot,
        canId: can.id,
        ticks: done ? total : ownTicks(can.shakeTicks, shakeTicks(config), total),
        total,
        done,
        paused: !working && !done,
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
