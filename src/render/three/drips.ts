import { CONFIG, type Config, type GameState, type Station } from '@/src/sim'
import { ART_HEIGHTS, MIXER_FRONT } from '../artHeights'
import { EFFECTS_CONFIG, createStateFollower } from '../effects'
import { hash2 } from '../hash'
import { mix, shade } from '../palette'
import { idOf } from './liveliness'

/*
 * Wear through the day (6.1 of the characters plan): thin, dull runs of dried paint down the front of
 * the mixers, in the colours poured into their cans, gone by the next morning. Only the mixers, where
 * pigments pour: the base station's water and resin would barely show, and a shaker's or a lid
 * station's cans are shut. They stay on the cabinet's front, clear of its control panel, and never on
 * the floor, the worktop or a counter, so nothing looks like a mess to clean up. Nothing in the game
 * records the pours, so each screen keeps the ones it saw: one that joins late shows fewer. Pure, no
 * three.js.
 */

export const DRIPS = {
  /** The most on one mixer: the rest of the day's pours add none. */
  most: 12,
  /** Paint poured into a mixer's cans between one drip and the next: hundredths of an ounce. */
  everyMin: 280,
  everyMax: 520,
  /** Lanes down the front, this far apart (tiles): one drip in each. */
  lane: 0.055,
  /** How far below the top's edge they start (up to `lower` further), and the longest (world pixels). */
  below: 3,
  lower: 4,
  longest: 32,
  shortest: 6,
  /** How thick (tiles). */
  width: [0.011, 0.017] as const,
  /** A new one runs down over this long (ms). */
  runMs: 2600,
  /** How far off its lane's middle one may be, as a share of the lane. */
  wander: 0.4,
  /** Paint dries duller and a little darker than it pours. */
  dull: 0.3,
  dark: 0.18,
} as const

/** A grey dried paint dulls towards. */
const DULL_GREY = 0x8a8a86

/** A place a drip can run down a mixer's front: `a` tiles along it, and how long it may be. */
export interface DripLane {
  a: number
  longest: number
}

/**
 * Where drips can run down the front of a mixer `width` × `height` tiles (`MIXER_FRONT`), from its
 * west (or north) end: either side of the alcove, short ones over it, and past the end of the control
 * panel, but never over the panel, its readout or its knobs.
 */
export function mixerDripLanes(width: number, height: number): DripLane[] {
  const length = Math.max(width, height)
  const middle = length / 2
  const { end, alcove, panel } = MIXER_FRONT
  const start = ART_HEIGHTS.mixer - DRIPS.below
  const panelEnd = length - end - panel.end
  const stretches: [number, number, number][] = [
    [end + 0.1, middle - alcove.half - 0.03, DRIPS.longest],
    // Over the alcove only as far as its top.
    [middle - alcove.half + 0.04, middle + alcove.half - 0.04, start - DRIPS.lower - alcove.z1 - 2],
    [middle + alcove.half + 0.03, middle + panel.from - 0.03, DRIPS.longest],
    [panelEnd + 0.03, length - end - 0.04, DRIPS.longest],
  ]
  const lanes: DripLane[] = []
  for (const [from, to, longest] of stretches) {
    const room = to - from
    if (room < DRIPS.lane * 0.6 || longest < DRIPS.shortest) continue
    const count = Math.max(1, Math.floor(room / DRIPS.lane))
    for (let i = 0; i < count; i++) lanes.push({ a: from + ((i + 0.5) * room) / count, longest })
  }
  return lanes
}

/** Each size of mixer's lanes, worked out once (by `width * 64 + height`). */
const LANES = new Map<number, DripLane[]>()
const lanesOf = (width: number, height: number) => {
  const key = width * 64 + height
  let lanes = LANES.get(key)
  if (!lanes) LANES.set(key, (lanes = mixerDripLanes(width, height)))
  return lanes
}

/** A drip down a mixer. */
export interface Drip {
  /** Its lane (`mixerDripLanes`), and how far off its middle (tiles). */
  lane: number
  off: number
  /** How far below the highest start it starts, and how long it is (world pixels); how thick (tiles). */
  from: number
  length: number
  width: number
  /** Its dried colour. */
  color: number
  /** The tick it was poured at, which it runs down from. */
  tick: number
}

/** A colour poured, as it dries: duller and a little darker. */
export function driedColor(color: number): number {
  return shade(mix(color, DULL_GREY, DRIPS.dull), DRIPS.dark)
}

/** Where a drip's top is on its mixer, in tiles from the station's north corner. */
export interface DripPlace {
  u: number
  v: number
  /** Whether the front faces south (it lies along u); otherwise east. */
  alongU: boolean
}

/** Where `drip` runs down a mixer of `width` × `height` tiles (its front's face), or `null`. */
export function dripPlace(
  width: number,
  height: number,
  drip: Readonly<Drip>,
  out: DripPlace
): DripPlace | null {
  const lane = lanesOf(width, height)[drip.lane]
  if (!lane) return null
  const alongU = width >= height
  const across = (alongU ? height : width) - MIXER_FRONT.front
  out.alongU = alongU
  out.u = alongU ? lane.a + drip.off : across
  out.v = alongU ? across : lane.a + drip.off
  return out
}

/** How far down a drip has run (0..1), `ticks` after it was poured (at once with reduced motion). */
export function dripRun(ticks: number, still: boolean, config: Config = CONFIG): number {
  if (still) return 1
  const t = Math.min(1, Math.max(0, (ticks * 1000) / config.tickRate / DRIPS.runMs))
  return 1 - (1 - t) * (1 - t)
}

export interface DripTracker {
  /**
   * Feeds the state drawn this frame; returns each mixer's drips, by station id (the same map each
   * call, kept up to date).
   */
  update(state: GameState): ReadonlyMap<string, readonly Drip[]>
}

/**
 * Keeps each mixer's drips: every change between the states drawn adds what was poured into the
 * cans in mixers to that mixer's count, and a drip comes every so often (`DRIPS.everyMin` to
 * `everyMax`), in the colour of what was pouring, up to `DRIPS.most`. A new day (or game) starts
 * clean, and a mixer sold takes its drips with it. Where each goes is worked out from the mixer, the
 * day and how many it has, so screens that saw the same pours mostly agree.
 */
export function createDripTracker(config: Config = CONFIG): DripTracker {
  const follow = createStateFollower()
  const drips = new Map<string, Drip[]>()
  /** Hundredths of an ounce still to pour on each mixer before its next drip. */
  const until = new Map<string, number>()
  let day = ''
  let dayNumber = 0
  let lastTick = 0
  let layout: GameState['layout'] | null = null

  const gap = (stationId: string, count: number) =>
    DRIPS.everyMin +
    (DRIPS.everyMax - DRIPS.everyMin) * hash2(idOf(stationId) + count * 7.31, dayNumber * 3.7)

  function add(station: Readonly<Station>, poured: number, tick: number): void {
    let list = drips.get(station.id)
    if (!list) drips.set(station.id, (list = []))
    const lanes = lanesOf(station.width, station.height)
    const random = (k: number) =>
      hash2(idOf(station.id) * 0.37 + list.length * 13.1 + k * 1.7, dayNumber * 5.3 + k)
    const free: number[] = []
    for (let i = 0; i < lanes.length; i++) if (!list.some((d) => d.lane === i)) free.push(i)
    if (free.length === 0) return
    const lane = free[Math.min(free.length - 1, Math.floor(random(1) * free.length))]
    const { longest } = lanes[lane]
    const [thin, thick] = DRIPS.width
    list.push({
      lane,
      off: (random(2) - 0.5) * DRIPS.lane * DRIPS.wander,
      from: DRIPS.lower * random(5),
      length: Math.max(Math.min(DRIPS.shortest, longest), longest * (0.3 + 0.7 * random(3))),
      width: thin + (thick - thin) * random(4),
      color: driedColor(poured),
      tick,
    })
  }

  function pour(station: Readonly<Station>, color: number, amount: number, tick: number): void {
    const count = drips.get(station.id)?.length ?? 0
    if (count >= DRIPS.most) return
    let left = (until.get(station.id) ?? gap(station.id, 0)) - amount
    while (left <= 0 && (drips.get(station.id)?.length ?? 0) < DRIPS.most) {
      add(station, color, tick)
      left += gap(station.id, drips.get(station.id)?.length ?? 0)
    }
    until.set(station.id, left)
  }

  function compare(before: GameState, state: GameState): void {
    for (const can of state.cans) {
      const { location } = can
      if (location.kind !== 'slot') continue
      const old = before.cans.find((c) => c.id === can.id)
      if (!old || old.ounces === can.ounces) continue
      const station = state.layout.stations.find((s) => s.id === location.stationId)
      if (station?.type !== 'mixer') continue
      for (const ingredient of config.ingredients) {
        const more = (can.ounces[ingredient.id] ?? 0) - (old.ounces[ingredient.id] ?? 0)
        if (more > 0) pour(station, ingredient.swatch, more, state.tick)
      }
    }
  }

  return {
    update(state) {
      const key = `${state.day.seed}/${state.day.number}`
      if (key !== day || state.tick < lastTick - EFFECTS_CONFIG.maxGapTicks) {
        day = key
        dayNumber = state.day.number
        drips.clear()
        until.clear()
      }
      lastTick = state.tick
      if (state.layout !== layout) {
        layout = state.layout
        for (const id of [...drips.keys()]) {
          const station = layout.stations.find((s) => s.id === id)
          if (station?.type === 'mixer') continue
          drips.delete(id)
          until.delete(id)
        }
      }
      const before = follow(state)
      if (before) compare(before, state)
      return drips
    },
  }
}
