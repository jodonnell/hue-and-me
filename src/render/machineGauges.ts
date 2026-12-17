import { Container, Graphics, type BitmapText } from 'pixi.js'
import {
  CONFIG,
  SEALED_STATES,
  canInSlot,
  handHammerTicks,
  hammerTicks,
  upgradedConfig,
  productionOpen,
  tickDurationMs,
  type Config,
  type GameState,
  type Station,
} from '@/src/sim'
import { worldToScreen } from './iso'
import {
  RUN_FILL,
  blowsToSeal,
  bulbCount,
  createProgressSmoother,
  hammerBlowTicks,
  hammerBlows,
  lidGauges,
  shakerGauges,
} from './machineIcons'
import {
  slotKey,
  type LidReading,
  type MachineReadings,
  type ShakerReading,
} from './machineReadings'
import { LID_BOARD, SHAKER_DIAL } from './artHeights'
import { PALETTE } from './palette'
import { FOCUS_MARKER_LIFT, dialSpot, slotSpot } from './scene'
import { createWords } from './words'

/*
 * What the lid station and the shaker show above them (Mixing spec steps 4 and 5), drawn from
 * sim state each frame:
 * - lid station: a floating progress bar (no words) while a lid is loose or part hammered, and,
 *   for every blow, a mallet striking with a burst of impact lines;
 * - shaker: a clock filling clockwise from twelve with the seconds left, the machine and its can
 *   shaking while it runs, and a green "Done" badge once it has finished. Its two runs (8.3) look
 *   different: an open base's short mix has a smaller clock filling in the water's pale blue, the
 *   lidded paint's full shake the big one in the shaker's red.
 * An auto-lid hammer shows the same bar (with "Paused" while production is stopped) instead of
 * the mallet. (The small state tags that were
 * under every machine, "Free", "In use", "Done" and so on, are gone.)
 * With reduced motion the mallet, the bursts and the shaking are left out; the bar, the clock
 * and the badge (static) still say everything.
 *
 * That's for high contrast, drawn flat over the store. Otherwise the gauges are built into the machines
 * instead (`three/gauges.ts`, `three/hammer.ts`), which go by `readings`; over them go only the
 * shaker's seconds, on its dial's face, and "Paused" while production is stopped.
 */

/** Height above a slot's can spot of the bottom of a gauge, clear of the focus arrow. */
const GAUGE_LIFT = FOCUS_MARKER_LIFT + 44
const BAR_WIDTH = 92
const BAR_HEIGHT = 14
const CLOCK_RADIUS = 20
/** 8.3: the clock of a base's short mix is smaller, for a shorter run. */
const BASE_CLOCK_RADIUS = 15
/** Space between the clock and the edge of its pill. */
const CLOCK_PAD = 5
/** How long a blow's burst lasts, in milliseconds. */
const BURST_MS = 180
/** Hammering by hand counts as going on this long after the last tick of it (ms). */
const HAMMERING_MS = 250
/** The seconds on a dial's face. */
const DIAL_WORDS = 21
/** "Paused", over a dial or a board of bulbs (world pixels above its top). */
const PAUSED_WORDS = 14
const PAUSED_LIFT = 14
/** Shaking: amplitude in world pixels and speed in radians per millisecond. */
const SHAKE_AMPLITUDE = 2.4
const SHAKE_SPEED = 0.11

/** How far to move a station, and the cans in it, this frame (world pixels on screen). */
export interface StationOffset {
  dx: number
  dy: number
  /** False when only the cans move (a can dipping under a blow), not the station itself. */
  moveStation: boolean
}

/** A lid station's bar and mallet, drawn flat (high contrast). */
interface LidDrawing {
  root: Container
  bar: Graphics
  label: BitmapText
  labelText: string
  effects: Graphics
}

interface LidEntry {
  /** Drawn flat, or over the 3D store's bulbs ("Paused" only), or not yet. */
  flat: LidDrawing | null
  tag: Tag | null
  canId: string
  blows: number
  /** Milliseconds since the last blow (Infinity before any). */
  sinceBlow: number
  /** The ticks of hammering last seen, and when they last went up (ms). */
  ticks: number
  rose: number
  reading: LidReading
}

/** A shaker's clock and words, drawn flat (high contrast). */
interface ShakerDrawing {
  root: Container
  /** The cream pill behind the clock and the words. */
  pill: Graphics
  clock: Graphics
  label: BitmapText
  labelText: string
  drawnKey: string
}

interface ShakerEntry {
  flat: ShakerDrawing | null
  /** The seconds on the 3D dial's face. */
  seconds: { label: BitmapText; labelText: string } | null
  tag: Tag | null
  reading: ShakerReading
}

/** "Paused" on a cream pill, over a 3D gauge. */
interface Tag {
  root: Container
  label: BitmapText
}

export interface MachineGauges {
  /**
   * Draws the gauges for `state` at frame time `nowMs` and returns the offsets to apply to
   * stations (and the cans in them) this frame.
   */
  update(
    state: GameState,
    nowMs: number,
    deltaMs: number,
    still: boolean,
    built?: boolean
  ): Map<string, StationOffset>
  /** What the gauges say, as of the last `update`: for the 3D store's own (`built`). */
  readonly readings: MachineReadings
  destroy(): void
}

function anchorAbove(station: Readonly<Station>, slot: number, lift: number) {
  const spot = slotSpot(station, slot)
  return worldToScreen(spot.x, spot.y, spot.z + lift)
}

export function createMachineGauges(layer: Container, config: Config = CONFIG): MachineGauges {
  const tickMs = tickDurationMs(config)
  const smoother = createProgressSmoother(tickMs)
  const lids = new Map<string, LidEntry>()
  const shakers = new Map<string, ShakerEntry>()
  const readings = { shakers: [] as ShakerReading[], lids: [] as LidReading[] }

  function lidEntry(key: string, stationId: string, slot: number): LidEntry {
    let entry = lids.get(key)
    if (!entry) {
      entry = {
        flat: null,
        tag: null,
        canId: '',
        blows: 0,
        sinceBlow: Infinity,
        ticks: 0,
        rose: -Infinity,
        reading: {
          key: slotKey(stationId, slot),
          stationId,
          slot,
          ticks: 0,
          blows: 0,
          of: 1,
          sinceBlow: 0,
          hammering: false,
        },
      }
      lids.set(key, entry)
    }
    return entry
  }

  function lidDrawing(entry: LidEntry): LidDrawing {
    if (!entry.flat) {
      const root = new Container()
      const effects = new Graphics()
      const bar = new Graphics()
      const label = createWords('', { size: 17, fill: PALETTE.ink })
      label.anchor.set(0.5, 1)
      root.addChild(effects, bar, label)
      layer.addChild(root)
      entry.flat = { root, bar, label, labelText: '', effects }
    }
    return entry.flat
  }

  function shakerEntry(key: string, stationId: string, slot: number): ShakerEntry {
    let entry = shakers.get(key)
    if (!entry) {
      entry = {
        flat: null,
        seconds: null,
        tag: null,
        reading: {
          key: slotKey(stationId, slot),
          stationId,
          slot,
          run: 'paint',
          fraction: 0,
          done: false,
          paused: false,
        },
      }
      shakers.set(key, entry)
    }
    return entry
  }

  function shakerDrawing(entry: ShakerEntry): ShakerDrawing {
    if (!entry.flat) {
      const root = new Container()
      const pill = new Graphics()
      const clock = new Graphics()
      const label = createWords('', { size: 17, fill: PALETTE.ink })
      label.anchor.set(0, 0.5)
      root.addChild(pill, clock, label)
      layer.addChild(root)
      entry.flat = { root, pill, clock, label, labelText: '', drawnKey: '' }
    }
    return entry.flat
  }

  /** Shows "Paused" over the 3D gauge at `x`, `y` (its bottom middle), or takes it away. */
  function setTag(entry: { tag: Tag | null }, paused: boolean, x: number, y: number): void {
    if (!paused) {
      entry.tag?.root.destroy({ children: true })
      entry.tag = null
      return
    }
    if (!entry.tag) {
      const root = new Container()
      const label = createWords('Paused', { size: PAUSED_WORDS, fill: PALETTE.ink })
      label.anchor.set(0.5, 1)
      const pad = 5
      const pill = new Graphics()
        .roundRect(
          -label.width / 2 - pad * 1.6,
          -label.height - pad * 2,
          label.width + pad * 3.2,
          label.height + pad * 2,
          10
        )
        .fill(PALETTE.cream)
        .stroke({ width: 2.5, color: PALETTE.ink })
      label.position.set(0, -pad)
      root.addChild(pill, label)
      layer.addChild(root)
      entry.tag = { root, label }
    }
    entry.tag.root.position.set(x, y)
    entry.tag.root.zIndex = y
  }

  /** Takes away what's drawn the other way: flat when `built`, built when not. */
  function forget(entry: LidEntry | ShakerEntry, built: boolean): void {
    if (built) {
      entry.flat?.root.destroy({ children: true })
      entry.flat = null
      return
    }
    entry.tag?.root.destroy({ children: true })
    entry.tag = null
    if ('seconds' in entry) {
      entry.seconds?.label.destroy()
      entry.seconds = null
    }
  }

  /** The seconds left on a 3D dial's face, dimmer while paused; none once done. */
  function showSeconds(
    entry: ShakerEntry,
    station: Readonly<Station>,
    slot: number,
    text: string,
    paused: boolean
  ): void {
    if (!entry.seconds) {
      const label = createWords('', { size: DIAL_WORDS, weight: '800', fill: PALETTE.cream })
      label.anchor.set(0.5, 0.5)
      layer.addChild(label)
      entry.seconds = { label, labelText: '' }
    }
    setLabel(entry.seconds, text)
    const { label } = entry.seconds
    const spot = dialSpot(station, slot)
    const p = worldToScreen(spot.x, spot.y, spot.z)
    label.position.set(p.x, p.y + 1)
    label.zIndex = p.y
    label.alpha = paused ? 0.6 : 1
    const top = worldToScreen(spot.x, spot.y, spot.z + SHAKER_DIAL.top)
    setTag(entry, paused, top.x, top.y)
  }

  function setLabel(entry: { label: BitmapText; labelText: string }, text: string) {
    if (entry.labelText === text) return
    entry.labelText = text
    entry.label.text = text
  }

  /** Ticks of hammering a tick at a hand station, with the store's upgrades (1 without). */
  function handRate(state: GameState, station: Readonly<Station>): number {
    const own = upgradedConfig(config, state.upgrades)
    return hammerTicks(own) / handHammerTicks(station, own)
  }

  function stationById(state: GameState, id: string) {
    return state.layout.stations.find((s) => s.id === id)
  }

  return {
    readings,
    update(state, nowMs, deltaMs, still, built = false) {
      const offsets = new Map<string, StationOffset>()
      const live = new Set<string>()
      readings.shakers.length = 0
      readings.lids.length = 0

      for (const gauge of lidGauges(state, config)) {
        const station = stationById(state, gauge.stationId)
        if (!station) continue
        const key = `lid/${gauge.stationId}/${gauge.slot}`
        live.add(key)
        const entry = lidEntry(key, gauge.stationId, gauge.slot)
        forget(entry, built)
        const blows = hammerBlows(gauge.ticks, config)
        if (entry.canId !== gauge.canId) {
          entry.canId = gauge.canId
          entry.blows = blows
          entry.sinceBlow = Infinity
          entry.ticks = gauge.ticks
          entry.rose = -Infinity
        } else if (blows > entry.blows) {
          entry.blows = blows
          entry.sinceBlow = 0
        } else {
          entry.sinceBlow += deltaMs
        }
        if (gauge.ticks > entry.ticks) entry.rose = nowMs
        entry.ticks = gauge.ticks
        // An auto-lid hammer runs by itself (so it's smoothed like the shaker's clock).
        const running = gauge.auto && productionOpen(state)
        // By hand, only while it's hammered (the hammer swings on between ticks; the bar doesn't).
        const hammering = running || (!gauge.auto && nowMs - entry.rose <= HAMMERING_MS)
        // A hand station's upgrade hammers more a tick: drawn on at that rate between ticks.
        const rate = gauge.auto ? 1 : handRate(state, station)
        const smoothed =
          smoother.sample(
            key,
            gauge.canId,
            gauge.ticks / rate,
            gauge.total / rate,
            nowMs,
            hammering
          ) * rate
        const shown = gauge.auto ? smoothed : gauge.ticks
        const reading = entry.reading
        reading.ticks = smoothed
        reading.blows = blows
        reading.of = blowsToSeal(gauge.total, config)
        reading.sinceBlow = entry.sinceBlow
        reading.hammering = hammering
        readings.lids.push(reading)
        // The can dips under each blow.
        if (!gauge.auto && !still && entry.sinceBlow < BURST_MS / 2)
          offsets.set(station.id, { dx: 0, dy: 2, moveStation: false })
        if (built) {
          const top = worldToScreen(
            station.x + LID_BOARD.u,
            station.y + LID_BOARD.v,
            LID_BOARD.z + LID_BOARD.height + PAUSED_LIFT
          )
          setTag(entry, gauge.auto && !running, top.x, top.y)
          continue
        }
        const fraction = gauge.total > 0 ? shown / gauge.total : 0
        const p = anchorAbove(station, gauge.slot, GAUGE_LIFT)
        const drawing = lidDrawing(entry)
        drawing.root.position.set(p.x, p.y)
        drawing.root.zIndex = p.y
        // Just the bar; only a held auto-lid hammer says so in words.
        setLabel(drawing, gauge.auto && !running ? 'Paused' : '')
        const words = drawing.labelText !== ''
        drawing.label.visible = words
        // A cream pill round the bar (and the words over it, if any).
        const pad = words ? 7 : 4
        const pillW = Math.max(BAR_WIDTH, words ? drawing.label.width : 0) + pad * 2
        const pillH = pad * 2 + (words ? drawing.label.height + 3 : 0) + BAR_HEIGHT
        const barTop = -pad - BAR_HEIGHT
        drawing.bar
          .clear()
          .roundRect(-pillW / 2, -pillH, pillW, pillH, 12)
          .fill(PALETTE.cream)
          .stroke({ width: 3, color: PALETTE.ink })
          .roundRect(-BAR_WIDTH / 2, barTop, BAR_WIDTH, BAR_HEIGHT, BAR_HEIGHT / 2)
          .fill(PALETTE.paper)
          .stroke({ width: 2, color: PALETTE.ink })
        if (fraction > 0) {
          const inner = Math.max(BAR_HEIGHT - 6, (BAR_WIDTH - 6) * fraction)
          drawing.bar
            .roundRect(-BAR_WIDTH / 2 + 3, barTop + 3, inner, BAR_HEIGHT - 6, (BAR_HEIGHT - 6) / 2)
            .fill(PALETTE.teal)
        }
        drawing.label.position.set(0, barTop - 3)
        drawBlow(drawing, entry.sinceBlow, station, gauge.slot, p, still || gauge.auto, config)
      }

      for (const gauge of shakerGauges(state, config)) {
        const station = stationById(state, gauge.stationId)
        if (!station) continue
        const key = `shaker/${gauge.stationId}/${gauge.slot}`
        live.add(key)
        const entry = shakerEntry(key, gauge.stationId, gauge.slot)
        forget(entry, built)
        const shown = smoother.sample(
          key,
          gauge.canId,
          gauge.ticks,
          gauge.total,
          nowMs,
          !gauge.done && !gauge.paused
        )
        const fraction = gauge.done ? 1 : gauge.total > 0 ? shown / gauge.total : 0
        const secondsLeft = Math.ceil(((gauge.total - shown) * tickDurationMs(config)) / 1000)
        const reading = entry.reading
        reading.run = gauge.run
        reading.fraction = fraction
        reading.done = gauge.done
        reading.paused = gauge.paused
        readings.shakers.push(reading)
        // A held shake (outside working hours) stands still.
        if (!gauge.done && !gauge.paused && !still) {
          const t = nowMs * SHAKE_SPEED
          offsets.set(station.id, {
            dx: Math.sin(t) * SHAKE_AMPLITUDE,
            dy: Math.cos(t * 1.7) * SHAKE_AMPLITUDE * 0.4,
            moveStation: true,
          })
        }
        if (built) {
          showSeconds(
            entry,
            station,
            gauge.slot,
            gauge.done ? '' : String(secondsLeft),
            gauge.paused
          )
          continue
        }
        const drawing = shakerDrawing(entry)
        const r = gauge.run === 'base' ? BASE_CLOCK_RADIUS : CLOCK_RADIUS
        const drawnKey = `${gauge.run}/${gauge.done ? 'done' : Math.round(fraction * 720)}`
        const resized = !drawing.drawnKey.startsWith(`${gauge.run}/`)
        if (drawnKey !== drawing.drawnKey) {
          drawing.drawnKey = drawnKey
          drawClock(drawing.clock, fraction, gauge.done, r, RUN_FILL[gauge.run])
        }
        const text = gauge.done
          ? 'Done'
          : gauge.paused
            ? `Paused · ${secondsLeft} s`
            : `${secondsLeft} s`
        // Clock on the left, words on the right, on a cream pill centred over the shaker.
        const left = -r - CLOCK_PAD
        let right = r + 8 + drawing.label.width + CLOCK_PAD
        if (drawing.labelText !== text || resized) {
          setLabel(drawing, text)
          right = r + 8 + drawing.label.width + CLOCK_PAD
          drawing.pill
            .clear()
            .roundRect(left, -2 * (r + CLOCK_PAD), right - left, 2 * (r + CLOCK_PAD), r + CLOCK_PAD)
            .fill(PALETTE.cream)
            .stroke({ width: 3, color: PALETTE.ink })
        }
        drawing.label.position.set(r + 8, -r - CLOCK_PAD)
        const p = anchorAbove(station, gauge.slot, GAUGE_LIFT)
        drawing.root.position.set(p.x - (left + right) / 2, p.y)
        drawing.root.zIndex = p.y
      }

      // A lid hammered shut keeps its bulbs lit until the can is taken.
      for (const station of built ? state.layout.stations : []) {
        if (station.type !== 'lidStation') continue
        for (let slot = 0; slot < station.slots; slot++) {
          const can = canInSlot(state, station.id, slot)
          if (!can || !SEALED_STATES.has(can.state)) continue
          const key = `sealed/${station.id}/${slot}`
          live.add(key)
          const entry = lidEntry(key, station.id, slot)
          const reading = entry.reading
          reading.of = entry.canId === can.id ? reading.of : bulbsOf(station)
          entry.canId = can.id
          reading.blows = reading.of
          reading.ticks = 0
          reading.sinceBlow = Infinity
          reading.hammering = false
          readings.lids.push(reading)
        }
      }

      smoother.keep(live)
      for (const [id, entry] of lids) {
        if (live.has(id)) continue
        forget(entry, true)
        forget(entry, false)
        lids.delete(id)
      }
      for (const [id, entry] of shakers) {
        if (live.has(id)) continue
        forget(entry, true)
        forget(entry, false)
        shakers.delete(id)
      }
      return offsets

      /**
       * As many bulbs as the lid had blows, if it was seen being hammered; else as many as the
       * station takes now (after a new layout, or joining with the lid already shut).
       */
      function bulbsOf(station: Readonly<Station>): number {
        for (const [id, entry] of lids) {
          if (id.startsWith(`lid/${station.id}/`)) return entry.reading.of
        }
        return bulbCount(station, config, state.upgrades)
      }
    },
    destroy() {
      for (const entry of [...lids.values(), ...shakers.values()]) {
        forget(entry, true)
        forget(entry, false)
      }
      lids.clear()
      shakers.clear()
    },
  }
}

/**
 * The mallet and the burst of a blow, drawn in the gauge's own space (its origin is above the
 * can). The mallet rests raised, comes down on each blow and lifts again before the next; it
 * shows only while blows keep coming.
 */
function drawBlow(
  entry: LidDrawing,
  sinceBlow: number,
  station: Readonly<Station>,
  slot: number,
  gaugeAt: { x: number; y: number },
  still: boolean,
  config: Config
): void {
  const g = entry.effects
  g.clear()
  const blowGapMs = hammerBlowTicks(config) * tickDurationMs(config)
  if (still || sinceBlow > blowGapMs * 1.5) return
  const spot = slotSpot(station, slot)
  const top = worldToScreen(spot.x, spot.y, spot.z + 30)
  const cx = top.x - gaugeAt.x
  const cy = top.y - gaugeAt.y
  // Mallet: head swings about a pivot to the can's right.
  const raise = Math.min(1, sinceBlow / blowGapMs)
  const angle = -0.15 - raise * 0.9
  const pivotX = cx + 44
  const pivotY = cy - 6
  const length = 40
  const headX = pivotX - Math.cos(angle) * length
  const headY = pivotY + Math.sin(angle) * length
  g.moveTo(pivotX, pivotY)
    .lineTo(headX, headY)
    .stroke({ width: 5, color: PALETTE.wood, cap: 'round' })
  g.roundRect(headX - 10, headY - 8, 20, 16, 4)
    .fill(PALETTE.woodLight)
    .stroke({ width: 2.5, color: PALETTE.ink })
  if (sinceBlow >= BURST_MS) return
  // Impact lines around the lid, spreading and fading.
  const k = sinceBlow / BURST_MS
  const inner = 14 + 10 * k
  const outer = inner + 10
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + ((i - 2.5) * Math.PI) / 7
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner * 0.7)
      .lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer * 0.7)
      .stroke({ width: 3, color: PALETTE.focus, alpha: 1 - k, cap: 'round' })
  }
}

/**
 * A round clock of radius `r` filling clockwise from twelve in `fill`, or a green badge with a
 * tick once done.
 */
function drawClock(g: Graphics, fraction: number, done: boolean, r: number, fill: number): void {
  const cy = -r - CLOCK_PAD
  g.clear()
  if (done) {
    g.circle(0, cy, r).fill(0x3fa35b).stroke({ width: 3, color: PALETTE.ink })
    g.moveTo(-r * 0.45, cy + r * 0.02)
      .lineTo(-r * 0.1, cy + r * 0.38)
      .lineTo(r * 0.5, cy - r * 0.35)
      .stroke({ width: 4, color: PALETTE.cream, cap: 'round', join: 'round' })
    return
  }
  g.circle(0, cy, r).fill(PALETTE.paper)
  if (fraction > 0) {
    const start = -Math.PI / 2
    g.moveTo(0, cy)
      .arc(0, cy, r - 3, start, start + Math.PI * 2 * Math.min(1, fraction))
      .closePath()
      .fill(fill)
  }
  g.circle(0, cy, r).stroke({ width: 3, color: PALETTE.ink })
  g.moveTo(0, cy - r + 2)
    .lineTo(0, cy - r + 7)
    .stroke({ width: 2, color: PALETTE.ink })
}
