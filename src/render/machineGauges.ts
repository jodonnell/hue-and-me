import { Container, Graphics, Text } from 'pixi.js'
import {
  CONFIG,
  productionOpen,
  tickDurationMs,
  type Config,
  type GameState,
  type Station,
} from '@/src/sim'
import { worldToScreen } from './iso'
import {
  createProgressSmoother,
  hammerBlowTicks,
  hammerBlows,
  lidGauges,
  shakerGauges,
  type ShakerRun,
} from './machineIcons'
import { baseIngredient } from './baseLook'
import { PALETTE } from './palette'
import { FOCUS_MARKER_LIFT, slotSpot } from './scene'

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
 */

/** Height above a slot's can spot of the bottom of a gauge, clear of the focus arrow. */
const GAUGE_LIFT = FOCUS_MARKER_LIFT + 44
const BAR_WIDTH = 92
const BAR_HEIGHT = 14
const CLOCK_RADIUS = 20
/** 8.3: the clock of a base's short mix is smaller, for a shorter run. */
const BASE_CLOCK_RADIUS = 15
/** 8.3: what each run's clock fills with: the paint shake in the shaker's red, a base in water blue. */
const RUN_FILL: Record<ShakerRun, number> = {
  paint: PALETTE.shakerBody,
  base: baseIngredient('water').color,
}
/** Space between the clock and the edge of its pill. */
const CLOCK_PAD = 5
/** How long a blow's burst lasts, in milliseconds. */
const BURST_MS = 180
/** Shaking: amplitude in world pixels and speed in radians per millisecond. */
const SHAKE_AMPLITUDE = 2.4
const SHAKE_SPEED = 0.11

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'

/** How far to move a station's sprite, and the cans in it, this frame (world pixels). */
export interface StationOffset {
  dx: number
  dy: number
  /** False when only the cans move (a can dipping under a blow), not the station itself. */
  moveStation: boolean
}

interface LidEntry {
  root: Container
  bar: Graphics
  label: Text
  labelText: string
  effects: Graphics
  canId: string
  blows: number
  /** Milliseconds since the last blow (Infinity before any). */
  sinceBlow: number
}

interface ShakerEntry {
  root: Container
  /** The cream pill behind the clock and the words. */
  pill: Graphics
  clock: Graphics
  label: Text
  labelText: string
  drawnKey: string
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
    still: boolean
  ): Map<string, StationOffset>
  destroy(): void
}

function textStyle(size: number, weight: '400' | '700' = '700') {
  return { fontFamily: FONT, fontSize: size, fontWeight: weight, fill: PALETTE.ink }
}

function anchorAbove(station: Readonly<Station>, slot: number, lift: number) {
  const spot = slotSpot(station, slot)
  return worldToScreen(spot.x, spot.y, spot.z + lift)
}

export function createMachineGauges(layer: Container, config: Config = CONFIG): MachineGauges {
  const smoother = createProgressSmoother(tickDurationMs(config))
  const lids = new Map<string, LidEntry>()
  const shakers = new Map<string, ShakerEntry>()

  function lidEntry(stationId: string): LidEntry {
    let entry = lids.get(stationId)
    if (!entry) {
      const root = new Container()
      const effects = new Graphics()
      const bar = new Graphics()
      const label = new Text({ text: '', resolution: 2, style: textStyle(17) })
      label.anchor.set(0.5, 1)
      root.addChild(effects, bar, label)
      layer.addChild(root)
      entry = { root, bar, label, labelText: '', effects, canId: '', blows: 0, sinceBlow: Infinity }
      lids.set(stationId, entry)
    }
    return entry
  }

  function shakerEntry(stationId: string): ShakerEntry {
    let entry = shakers.get(stationId)
    if (!entry) {
      const root = new Container()
      const pill = new Graphics()
      const clock = new Graphics()
      const label = new Text({ text: '', resolution: 2, style: textStyle(17) })
      label.anchor.set(0, 0.5)
      root.addChild(pill, clock, label)
      layer.addChild(root)
      entry = { root, pill, clock, label, labelText: '', drawnKey: '' }
      shakers.set(stationId, entry)
    }
    return entry
  }

  function setLabel(entry: { label: Text; labelText: string }, text: string) {
    if (entry.labelText === text) return
    entry.labelText = text
    entry.label.text = text
  }

  function stationById(state: GameState, id: string) {
    return state.layout.stations.find((s) => s.id === id)
  }

  return {
    update(state, nowMs, deltaMs, still) {
      const offsets = new Map<string, StationOffset>()
      const live = new Set<string>()

      for (const gauge of lidGauges(state, config)) {
        const station = stationById(state, gauge.stationId)
        if (!station) continue
        const key = `lid/${gauge.stationId}/${gauge.slot}`
        live.add(key)
        const entry = lidEntry(key)
        const blows = hammerBlows(gauge.ticks, config)
        if (entry.canId !== gauge.canId) {
          entry.canId = gauge.canId
          entry.blows = blows
          entry.sinceBlow = Infinity
        } else if (blows > entry.blows) {
          entry.blows = blows
          entry.sinceBlow = 0
        } else {
          entry.sinceBlow += deltaMs
        }
        // An auto-lid hammer runs by itself (so it's smoothed like the shaker's clock).
        const running = gauge.auto && productionOpen(state)
        const shown = smoother.sample(key, gauge.canId, gauge.ticks, gauge.total, nowMs, running)
        const fraction = gauge.total > 0 ? shown / gauge.total : 0
        const p = anchorAbove(station, gauge.slot, GAUGE_LIFT)
        entry.root.position.set(p.x, p.y)
        entry.root.zIndex = p.y
        // Just the bar; only a held auto-lid hammer says so in words.
        setLabel(entry, gauge.auto && !running ? 'Paused' : '')
        const words = entry.labelText !== ''
        entry.label.visible = words
        // A cream pill round the bar (and the words over it, if any).
        const pad = words ? 7 : 4
        const pillW = Math.max(BAR_WIDTH, words ? entry.label.width : 0) + pad * 2
        const pillH = pad * 2 + (words ? entry.label.height + 3 : 0) + BAR_HEIGHT
        const barTop = -pad - BAR_HEIGHT
        entry.bar
          .clear()
          .roundRect(-pillW / 2, -pillH, pillW, pillH, 12)
          .fill(PALETTE.cream)
          .stroke({ width: 3, color: PALETTE.ink })
          .roundRect(-BAR_WIDTH / 2, barTop, BAR_WIDTH, BAR_HEIGHT, BAR_HEIGHT / 2)
          .fill(PALETTE.paper)
          .stroke({ width: 2, color: PALETTE.ink })
        if (fraction > 0) {
          const inner = Math.max(BAR_HEIGHT - 6, (BAR_WIDTH - 6) * fraction)
          entry.bar
            .roundRect(-BAR_WIDTH / 2 + 3, barTop + 3, inner, BAR_HEIGHT - 6, (BAR_HEIGHT - 6) / 2)
            .fill(PALETTE.teal)
        }
        entry.label.position.set(0, barTop - 3)
        drawBlow(entry, station, gauge.slot, p, still || gauge.auto, config)
        // The can dips under each blow.
        if (!gauge.auto && !still && entry.sinceBlow < BURST_MS / 2)
          offsets.set(station.id, { dx: 0, dy: 2, moveStation: false })
      }

      for (const gauge of shakerGauges(state, config)) {
        const station = stationById(state, gauge.stationId)
        if (!station) continue
        const key = `shaker/${gauge.stationId}/${gauge.slot}`
        live.add(key)
        const entry = shakerEntry(key)
        const shown = smoother.sample(
          key,
          gauge.canId,
          gauge.ticks,
          gauge.total,
          nowMs,
          !gauge.done && !gauge.paused
        )
        const fraction = gauge.done ? 1 : gauge.total > 0 ? shown / gauge.total : 0
        const r = gauge.run === 'base' ? BASE_CLOCK_RADIUS : CLOCK_RADIUS
        const drawnKey = `${gauge.run}/${gauge.done ? 'done' : Math.round(fraction * 720)}`
        const resized = !entry.drawnKey.startsWith(`${gauge.run}/`)
        if (drawnKey !== entry.drawnKey) {
          entry.drawnKey = drawnKey
          drawClock(entry.clock, fraction, gauge.done, r, RUN_FILL[gauge.run])
        }
        const secondsLeft = Math.ceil(((gauge.total - shown) * tickDurationMs(config)) / 1000)
        const text = gauge.done
          ? 'Done'
          : gauge.paused
            ? `Paused · ${secondsLeft} s`
            : `${secondsLeft} s`
        // Clock on the left, words on the right, on a cream pill centred over the shaker.
        const left = -r - CLOCK_PAD
        let right = r + 8 + entry.label.width + CLOCK_PAD
        if (entry.labelText !== text || resized) {
          setLabel(entry, text)
          right = r + 8 + entry.label.width + CLOCK_PAD
          entry.pill
            .clear()
            .roundRect(left, -2 * (r + CLOCK_PAD), right - left, 2 * (r + CLOCK_PAD), r + CLOCK_PAD)
            .fill(PALETTE.cream)
            .stroke({ width: 3, color: PALETTE.ink })
        }
        entry.label.position.set(r + 8, -r - CLOCK_PAD)
        const p = anchorAbove(station, gauge.slot, GAUGE_LIFT)
        entry.root.position.set(p.x - (left + right) / 2, p.y)
        entry.root.zIndex = p.y
        // A held shake (outside working hours) stands still.
        if (!gauge.done && !gauge.paused && !still) {
          const t = nowMs * SHAKE_SPEED
          offsets.set(station.id, {
            dx: Math.sin(t) * SHAKE_AMPLITUDE,
            dy: Math.cos(t * 1.7) * SHAKE_AMPLITUDE * 0.4,
            moveStation: true,
          })
        }
      }

      smoother.keep(live)
      for (const [id, entry] of lids) {
        if (live.has(id)) continue
        entry.root.destroy({ children: true })
        lids.delete(id)
      }
      for (const [id, entry] of shakers) {
        if (live.has(id)) continue
        entry.root.destroy({ children: true })
        shakers.delete(id)
      }
      return offsets
    },
    destroy() {
      for (const entry of lids.values()) entry.root.destroy({ children: true })
      for (const entry of shakers.values()) entry.root.destroy({ children: true })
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
  entry: LidEntry,
  station: Readonly<Station>,
  slot: number,
  gaugeAt: { x: number; y: number },
  still: boolean,
  config: Config
): void {
  const g = entry.effects
  g.clear()
  const blowGapMs = hammerBlowTicks(config) * tickDurationMs(config)
  if (still || entry.sinceBlow > blowGapMs * 1.5) return
  const spot = slotSpot(station, slot)
  const top = worldToScreen(spot.x, spot.y, spot.z + 30)
  const cx = top.x - gaugeAt.x
  const cy = top.y - gaugeAt.y
  // Mallet: head swings about a pivot to the can's right.
  const raise = Math.min(1, entry.sinceBlow / blowGapMs)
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
  if (entry.sinceBlow >= BURST_MS) return
  // Impact lines around the lid, spreading and fading.
  const k = entry.sinceBlow / BURST_MS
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
