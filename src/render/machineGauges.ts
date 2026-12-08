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
  machineLabels,
  shakerGauges,
  type MachineLabel,
  type MachineTagIcon,
} from './machineIcons'
import { PALETTE } from './palette'
import { FOCUS_MARKER_LIFT, slotSpot } from './scene'

/*
 * What the lid station and the shaker show above them (Mixing spec steps 4 and 5), drawn from
 * sim state each frame:
 * - lid station: a progress bar with "Hammer n%" while a lid is loose or part hammered, and,
 *   for every blow, a mallet striking with a burst of impact lines;
 * - shaker: a clock filling clockwise from twelve with the seconds left, the machine and its can
 *   shaking while it runs, and a green "Done" badge once it has finished.
 * Every machine slot also has a small state tag low on its front, an icon and a word (free, in
 * use, working, paused, done, low stock, bad mix; never color alone), and an auto-lid hammer shows "Sealing n%" instead of the mallet.
 * With reduced motion the mallet, the bursts and the shaking are left out; the bar, the clock
 * and the badge (static) still say everything.
 */

/** Height above a slot's can spot of the bottom of a gauge, clear of the focus arrow. */
const GAUGE_LIFT = FOCUS_MARKER_LIFT + 44
const BAR_WIDTH = 92
const BAR_HEIGHT = 14
const CLOCK_RADIUS = 20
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

interface TagEntry {
  root: Container
  pill: Graphics
  icon: Graphics
  label: Text
  drawnKey: string
}

/** Size of a state tag's icon, in world pixels. */
const TAG_ICON = 13
/** Gap between a state tag's icon and its words. */
const TAG_ICON_GAP = 4

/**
 * Tag colours by machine state: fill and text (the icon is drawn in the text color). High
 * contrast draws every tag black on white with a thicker outline: the icon and words tell them
 * apart.
 */
const TAG_COLORS: Readonly<Record<MachineLabel['status'], { fill: number; text: number }>> = {
  available: { fill: PALETTE.cream, text: PALETTE.ink },
  occupied: { fill: PALETTE.doorLock, text: PALETTE.ink },
  processing: { fill: PALETTE.teal, text: PALETTE.cream },
  complete: { fill: 0x3fa35b, text: PALETTE.cream },
  missingIngredients: { fill: PALETTE.orange, text: PALETTE.ink },
  invalid: { fill: PALETTE.focusWarning, text: PALETTE.cream },
}

const HIGH_CONTRAST_TAG = { fill: 0xffffff, text: 0x000000 }

/** Draws a state tag's icon, centred on (0, 0), `size` across, in `color`. */
export function drawTagIcon(g: Graphics, icon: MachineTagIcon, size: number, color: number): void {
  const r = size / 2
  const line = {
    width: Math.max(2, size / 6),
    color,
    cap: 'round' as const,
    join: 'round' as const,
  }
  switch (icon) {
    case 'ring':
      g.circle(0, 0, r - line.width / 2).stroke(line)
      break
    case 'dot':
      g.circle(0, 0, r).fill(color)
      break
    case 'arc':
      g.arc(0, 0, r - line.width / 2, -Math.PI / 2, Math.PI).stroke(line)
      g.poly([-r - 1, -1, -r + line.width + 2, -1, -r / 2 + 1, -r / 2 - 2]).fill(color)
      break
    case 'pause':
      g.rect(-r + 1, -r, r * 0.7, size).fill(color)
      g.rect(r - 1 - r * 0.7, -r, r * 0.7, size).fill(color)
      break
    case 'check':
      g.moveTo(-r, 0)
        .lineTo(-r / 3, r * 0.7)
        .lineTo(r, -r * 0.7)
        .stroke(line)
      break
    case 'noDrop':
      g.moveTo(0, -r)
        .bezierCurveTo(r, 0, r, r, 0, r)
        .bezierCurveTo(-r, r, -r, 0, 0, -r)
        .stroke(line)
      g.moveTo(-r, r).lineTo(r, -r).stroke(line)
      break
    case 'cross':
      g.moveTo(-r * 0.8, -r * 0.8)
        .lineTo(r * 0.8, r * 0.8)
        .moveTo(r * 0.8, -r * 0.8)
        .lineTo(-r * 0.8, r * 0.8)
        .stroke(line)
      break
  }
}

/** Height above the floor of a machine's state tag: low on its front, under the gauges. */
const TAG_Z = 6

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
    highContrast?: boolean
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
  const tags = new Map<string, TagEntry>()

  function tagEntry(key: string): TagEntry {
    let entry = tags.get(key)
    if (!entry) {
      const root = new Container()
      const pill = new Graphics()
      const icon = new Graphics()
      const label = new Text({ text: '', resolution: 2, style: textStyle(13) })
      label.anchor.set(0, 0.5)
      root.addChild(pill, icon, label)
      layer.addChild(root)
      entry = { root, pill, icon, label, drawnKey: '' }
      tags.set(key, entry)
    }
    return entry
  }

  /** The small state tag at the front of each machine slot. */
  function drawTags(state: GameState, live: Set<string>, highContrast: boolean) {
    for (const tag of machineLabels(state, config)) {
      const station = stationById(state, tag.stationId)
      if (!station) continue
      const key = `tag/${tag.stationId}/${tag.slot}`
      live.add(key)
      const entry = tagEntry(key)
      const drawnKey = `${tag.status}/${tag.text}/${tag.icon}/${highContrast}`
      if (entry.drawnKey !== drawnKey) {
        entry.drawnKey = drawnKey
        const colors = highContrast ? HIGH_CONTRAST_TAG : TAG_COLORS[tag.status]
        entry.label.text = tag.text
        entry.label.style.fill = colors.text
        entry.label.style.fontSize = highContrast ? 15 : 13
        const w = TAG_ICON + TAG_ICON_GAP + entry.label.width + 14
        const h = Math.max(entry.label.height, TAG_ICON) + 4
        entry.pill
          .clear()
          .roundRect(-w / 2, -h / 2, w, h, h / 2)
          .fill(colors.fill)
          .stroke({ width: highContrast ? 3 : 2, color: highContrast ? 0x000000 : PALETTE.ink })
        const iconX = -w / 2 + 7 + TAG_ICON / 2
        entry.icon.clear()
        drawTagIcon(entry.icon, tag.icon, TAG_ICON, colors.text)
        entry.icon.position.set(iconX, 0)
        entry.label.position.set(iconX + TAG_ICON / 2 + TAG_ICON_GAP, 0)
      }
      const spot = slotSpot(station, tag.slot)
      const p = worldToScreen(spot.x, spot.y, TAG_Z)
      entry.root.position.set(p.x, p.y)
      entry.root.zIndex = p.y
    }
  }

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
    update(state, nowMs, deltaMs, still, highContrast = false) {
      const offsets = new Map<string, StationOffset>()
      const live = new Set<string>()
      drawTags(state, live, highContrast)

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
        const percent = Math.floor(fraction * 100)
        setLabel(
          entry,
          !gauge.auto
            ? `Hammer ${percent}%`
            : running
              ? `Sealing ${percent}%`
              : `Paused · ${percent}%`
        )
        // A cream pill with the words over the bar.
        const pad = 7
        const pillW = Math.max(BAR_WIDTH, entry.label.width) + pad * 2
        const pillH = pad * 2 + entry.label.height + 3 + BAR_HEIGHT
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
        const drawnKey = gauge.done ? 'done' : `run/${Math.round(fraction * 720)}`
        if (drawnKey !== entry.drawnKey) {
          entry.drawnKey = drawnKey
          drawClock(entry.clock, fraction, gauge.done)
        }
        const secondsLeft = Math.ceil(((gauge.total - shown) * tickDurationMs(config)) / 1000)
        const text = gauge.done
          ? 'Done'
          : gauge.paused
            ? `Paused · ${secondsLeft} s`
            : `${secondsLeft} s`
        // Clock on the left, words on the right, on a cream pill centred over the shaker.
        const r = CLOCK_RADIUS
        const left = -r - CLOCK_PAD
        let right = r + 8 + entry.label.width + CLOCK_PAD
        if (entry.labelText !== text) {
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
      for (const [id, entry] of tags) {
        if (live.has(id)) continue
        entry.root.destroy({ children: true })
        tags.delete(id)
      }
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
      for (const entry of tags.values()) entry.root.destroy({ children: true })
      tags.clear()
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

/** A round clock filling clockwise from twelve, or a green badge with a tick once done. */
function drawClock(g: Graphics, fraction: number, done: boolean): void {
  const r = CLOCK_RADIUS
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
      .fill(PALETTE.shakerBody)
  }
  g.circle(0, cy, r).stroke({ width: 3, color: PALETTE.ink })
  g.moveTo(0, cy - r + 2)
    .lineTo(0, cy - r + 7)
    .stroke({ width: 2, color: PALETTE.ink })
}
