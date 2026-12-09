import { Container, Graphics, Text } from 'pixi.js'
import { CONFIG, type Config, type GameState, type PlayerId } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'
import { applyCamera, type Camera, type Insets, type Rect } from './camera'
import { drawMoodFace } from './customerBadges'
import type { CustomerView } from './interpolate'
import { worldToScreen, type ScreenPoint } from './iso'
import {
  BUBBLE_CONFIG,
  bubbleContentKey,
  bubbleLook,
  bubbleParts,
  cellWidth,
  cellAlpha,
  highlightPulse,
  inkOn,
  layoutBubbles,
  orderBubbles,
  patienceColor,
  ringPath,
  ringStep,
  sheenColor,
  thinkingBubbles,
  type BubbleCell,
  type BubbleLook,
  type BubbleRequest,
  type LaidOutBubble,
  type OrderBubble,
} from './orderBubbles'
import { PALETTE } from './palette'

/*
 * Draws the order bubbles and 6.4's thinking bubbles (`orderBubbles.ts`) in screen space, over
 * the store and under the HTML HUD: a fixed size whatever the camera's zoom, following the
 * customer as they walk, laid out together so they stay on screen, off the HUD and readable in
 * a crowd (`layoutBubbles`). A bubble never takes pointer events, and turns mostly see-through
 * while it still covers this player's own character. Each part is redrawn only when what it
 * shows changes: the contents when the cans change, the ring when patience moves a step.
 */

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'
/** The tail's tip: just over the customer's head, in world pixels above their feet. */
const HEAD_LIFT = ART_HEIGHTS.customerBadge - 6

interface Sprites {
  root: Container
  tail: Graphics
  box: Container
  shape: Graphics
  tailKey: string
  shapeKey: string
}

interface OrderSprites extends Sprites {
  kind: 'order'
  ring: Graphics
  glow: Graphics
  face: Graphics
  number: Text
  cells: Container
  contentKey: string
  ringKey: string
  faceKey: string
}

interface ThinkingSprites extends Sprites {
  kind: 'thinking'
  text: Text
}

export interface OrderBubbleViews {
  /**
   * Draws this frame's bubbles. Returns the top middle of each customer's bubble on screen
   * (canvas pixels), by customer id: their badge hides while it shows, and arrows pointing at
   * them go over it.
   */
  update(args: {
    state: GameState
    /** The moment the customers and orders are drawn at, in ticks (fractional). */
    now: number
    customers: readonly CustomerView[]
    camera: Camera | null
    view: { width: number; height: number }
    insets: Insets
    obstacles: readonly Rect[]
    /** This player's character on screen (canvas pixels), or null; asked only with bubbles. */
    self: () => Rect | null
    /** This screen's player: bubbles their paint would go to are highlighted. */
    holder: PlayerId | null
    /** Ms clock for the highlight's pulse. */
    time: number
    still: boolean
    highContrast: boolean
  }): Map<string, ScreenPoint>
  destroy(): void
}

function text(size: number, weight: '700' | '800' = '700'): Text {
  return new Text({
    text: '',
    resolution: 2,
    style: { fontFamily: FONT, fontSize: size, fontWeight: weight, fill: PALETTE.ink },
  })
}

/** The tail from the box's edge to the tip (its origin, at the root's origin). */
function drawTail(g: Graphics, place: LaidOutBubble, look: BubbleLook): void {
  g.clear()
  if (!place.tail) return
  const { box, below, tip, baseX } = place
  const half = BUBBLE_CONFIG.tailWidth / 2
  // Starts a little inside the box, which is drawn over it.
  const edgeY = (below ? box.y + 4 : box.y + box.height - 4) - tip.y
  const bx = baseX - tip.x
  g.poly([bx - half, edgeY, 0, 0, bx + half, edgeY])
    .fill({ color: look.fill, alpha: look.fillAlpha })
    .stroke({ width: look.borderWidth + 0.5, color: look.border, join: 'round' })
}

/** Draws one kind of can at (x, y): swatch with count and sheen pill in it, name under it. */
function drawCell(
  layer: Container,
  cell: BubbleCell,
  x: number,
  y: number,
  width: number,
  look: BubbleLook,
  highContrast: boolean
): void {
  const { swatchInset, swatchHeight: sh, nameSize, nameGap } = BUBBLE_CONFIG.cell
  // The swatch keeps its size; a long name only widens the cell around it.
  const sw = cellWidth({ count: cell.count }) - swatchInset * 2
  const group = new Container()
  group.alpha = cellAlpha(cell)
  const g = new Graphics()
  const sx = x + (width - sw) / 2
  if (cell.match) {
    g.roundRect(sx - 3, y - 3, sw + 6, sh + 6, 7).fill(BUBBLE_CONFIG.highlight.color)
    if (highContrast) g.stroke({ width: 1.5, color: 0x000000 })
  }
  g.roundRect(sx, y, sw, sh, 5)
    .fill(cell.swatch)
    .stroke({ width: highContrast ? 2.5 : 1.5, color: look.border })
  group.addChild(g)
  // The sheen: a pill in its band colour at the swatch's right.
  const sheen = text(10, '800')
  sheen.text = cell.sheenShort
  const band = sheenColor(cell.sheen)
  sheen.style.fill = inkOn(band)
  const pw = Math.ceil(sheen.width) + 6
  const ph = 14
  const px = sx + sw - pw - 3
  const py = y + (sh - ph) / 2
  g.roundRect(px, py, pw, ph, 5)
    .fill(band)
    .stroke({ width: highContrast ? 1.5 : 1, color: highContrast ? 0x000000 : 0xffffff })
  sheen.position.set(px + 3, py + (ph - sheen.height) / 2)
  group.addChild(sheen)
  if (cell.count > 1) {
    const count = text(10, '800')
    count.text = `×${cell.count}`
    count.style.fill = 0xffffff
    const cw = Math.ceil(count.width) + 6
    const cx = sx + 3
    g.roundRect(cx, py, cw, ph, 5).fill(PALETTE.ink)
    if (highContrast) g.stroke({ width: 1.5, color: 0xffffff })
    count.position.set(cx + 3, py + (ph - count.height) / 2)
    group.addChild(count)
  }
  const name = text(nameSize)
  name.text = cell.name
  name.style.fill = look.text
  name.anchor.set(0.5, 0)
  name.position.set(x + width / 2, y + sh + nameGap - 1)
  group.addChild(name)
  layer.addChild(group)
}

export function createOrderBubbleViews(
  layer: Container,
  config: Config = CONFIG
): OrderBubbleViews {
  const orders = new Map<string, OrderSprites>()
  const thinking = new Map<string, ThinkingSprites>()
  // The bubbles drawn last frame, in drawing order (restacked only when this changes).
  let stackKey = ''
  // Last frame's layout offsets, so bubbles keep their spots while those stay free.
  let offsets = new Map<string, { dx: number; dy: number }>()
  layer.eventMode = 'none'
  layer.interactiveChildren = false
  // Every tail under every bubble, so no tail crosses another customer's bubble.
  const tails = new Container()
  const boxes = new Container()
  layer.addChild(tails, boxes)

  const base = (): Sprites => {
    const root = new Container()
    root.eventMode = 'none'
    const tail = new Graphics()
    const box = new Container()
    const shape = new Graphics()
    box.addChild(shape)
    root.addChild(box)
    boxes.addChild(root)
    tails.addChild(tail)
    return { root, tail, box, shape, tailKey: '', shapeKey: '' }
  }

  const createOrder = (): OrderSprites => {
    const sprites = base()
    const glow = new Graphics()
    const ring = new Graphics()
    const face = new Graphics()
    const number = text(BUBBLE_CONFIG.face.numberSize)
    number.anchor.set(0.5, 0)
    const cells = new Container()
    sprites.box.addChildAt(glow, 0)
    sprites.box.addChild(ring, face, number, cells)
    return {
      ...sprites,
      kind: 'order',
      ring,
      glow,
      face,
      number,
      cells,
      contentKey: '',
      ringKey: '',
      faceKey: '',
    }
  }

  const createThinking = (): ThinkingSprites => {
    const sprites = base()
    const dots = text(BUBBLE_CONFIG.thinking.fontSize, '800')
    dots.text = BUBBLE_CONFIG.thinking.text
    dots.anchor.set(0.5)
    sprites.box.addChild(dots)
    return { ...sprites, kind: 'thinking', text: dots }
  }

  /** The box's fill (thinking bubbles get a border too; order bubbles have their ring). */
  const drawBox = (
    entry: Sprites,
    width: number,
    height: number,
    look: BubbleLook,
    border: boolean
  ) => {
    const key = `${width}|${height}|${look.fill}|${look.fillAlpha}|${look.border}|${look.borderWidth}`
    if (entry.shapeKey === key) return
    entry.shapeKey = key
    entry.shape
      .clear()
      .roundRect(0, 0, width, height, BUBBLE_CONFIG.radius)
      .fill({ color: look.fill, alpha: look.fillAlpha })
    if (border) {
      entry.shape.stroke({ width: look.borderWidth + 1, color: look.border })
    }
  }

  const drawContent = (
    entry: OrderSprites,
    bubble: OrderBubble,
    look: BubbleLook,
    highContrast: boolean
  ) => {
    const key = `${bubbleContentKey(bubble)}|${highContrast}`
    if (entry.contentKey === key) return
    entry.contentKey = key
    for (const child of entry.cells.removeChildren()) child.destroy({ children: true })
    const parts = bubbleParts(bubble.cells)
    bubble.cells.forEach((cell, i) => {
      const at = parts.cells[i]
      drawCell(entry.cells, cell, at.x, at.y, at.width, look, highContrast)
    })
    entry.number.text = `#${bubble.orderNumber}`
    entry.number.style.fill = look.text
    entry.number.position.set(parts.number.x, parts.number.y)
  }

  const drawFace = (entry: OrderSprites, bubble: OrderBubble, look: BubbleLook) => {
    const key = `${bubble.mood}|${look.text}`
    if (entry.faceKey === key) return
    entry.faceKey = key
    const { face } = bubbleParts(bubble.cells)
    entry.face.clear()
    drawMoodFace(entry.face, bubble.mood, face.x, face.y, BUBBLE_CONFIG.face.radius / 12, look.text)
  }

  const drawRing = (
    entry: OrderSprites,
    bubble: OrderBubble,
    width: number,
    height: number,
    look: BubbleLook
  ) => {
    const step = ringStep(bubble.patience)
    const key = `${width}|${height}|${step}|${bubble.mood}|${look.ringWidth}|${look.track}`
    if (entry.ringKey === key) return
    entry.ringKey = key
    const { radius, ring } = BUBBLE_CONFIG
    const g = entry.ring.clear()
    g.roundRect(0, 0, width, height, radius).stroke({ width: look.ringWidth, color: look.track })
    const points = ringPath(width, height, radius, step / ring.steps)
    if (points.length >= 4) {
      g.moveTo(points[0], points[1])
      for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
      g.stroke({
        width: look.ringWidth,
        color: patienceColor(bubble.mood),
        cap: 'round',
        join: 'round',
      })
    }
  }

  const drawGlow = (
    entry: OrderSprites,
    match: boolean,
    width: number,
    height: number,
    highContrast: boolean
  ) => {
    const key = match ? `${width}|${height}|${highContrast}` : ''
    if (entry.glow.label === key) return
    entry.glow.label = key
    const g = entry.glow.clear()
    if (!match) return
    const { pad, width: w, color } = BUBBLE_CONFIG.highlight
    const r = BUBBLE_CONFIG.radius + pad
    g.roundRect(-pad, -pad, width + pad * 2, height + pad * 2, r).stroke({ width: w, color })
    if (highContrast) {
      const o = pad + w / 2 + 1
      g.roundRect(-o, -o, width + o * 2, height + o * 2, r + w / 2).stroke({
        width: 2,
        color: 0x000000,
      })
    }
  }

  /** The tail follows its bubble (it's in its own layer, under all of them). */
  const syncTail = (entry: Sprites) => {
    entry.tail.position.copyFrom(entry.root.position)
    entry.tail.scale.copyFrom(entry.root.scale)
    entry.tail.alpha = entry.root.alpha
  }

  const destroySprites = (entry: Sprites) => {
    entry.tail.destroy()
    entry.root.destroy({ children: true })
  }

  /** Puts a bubble where the layout says and keeps its tail drawn for that spot. */
  const place = (entry: Sprites, spot: LaidOutBubble, look: BubbleLook) => {
    const dx = spot.box.x - spot.tip.x
    const dy = spot.box.y - spot.tip.y
    entry.box.position.set(dx, dy)
    const tailKey = `${spot.tail}|${spot.below}|${Math.round(dx)}|${Math.round(dy)}|${Math.round(spot.baseX - spot.tip.x)}|${look.border}|${look.fill}|${look.fillAlpha}`
    if (entry.tailKey !== tailKey) {
      entry.tailKey = tailKey
      drawTail(entry.tail, spot, look)
    }
    entry.root.position.set(spot.tip.x, spot.tip.y)
  }

  return {
    update(args) {
      const { state, now, customers, camera, view, insets, obstacles, still, highContrast } = args
      const anchors = new Map<string, ScreenPoint>()
      const bubbles =
        camera && BUBBLE_CONFIG.showOrders ? orderBubbles(state, args.holder, now, config) : []
      const thoughts = camera ? thinkingBubbles(state) : []
      const views = new Map(customers.map((c) => [c.id, c]))
      const requests: BubbleRequest[] = []
      const point = (c: CustomerView, lift: number) =>
        applyCamera(camera!, worldToScreen(c.x, c.y, lift))
      for (const bubble of bubbles) {
        const c = views.get(bubble.customerId)
        if (!c) continue
        const { width, height } = bubbleParts(bubble.cells)
        requests.push({
          id: bubble.customerId,
          feet: point(c, 0),
          head: point(c, HEAD_LIFT),
          width,
          height,
          priority: bubble.match ? 2 : 0,
        })
      }
      for (const thought of thoughts) {
        const c = views.get(thought.customerId)
        if (!c || requests.some((r) => r.id === c.id)) continue
        const { width, height } = BUBBLE_CONFIG.thinking
        requests.push({
          id: c.id,
          feet: point(c, 0),
          head: point(c, HEAD_LIFT),
          width,
          height,
          priority: 1,
        })
      }
      const avoid = requests.length > 0 ? args.self() : null
      const layout = layoutBubbles(requests, view, insets, obstacles, avoid, offsets)
      offsets = new Map([...layout].map(([id, spot]) => [id, spot.offset]))
      const byCustomer = new Map(bubbles.map((b) => [b.customerId, b]))
      const stack: Container[] = []
      const seenOrders = new Set<string>()
      const seenThinking = new Set<string>()
      for (const [id, spot] of layout) {
        const c = views.get(id)!
        const bubble = byCustomer.get(id)
        const { width, height } = spot.box
        anchors.set(id, { x: spot.box.x + width / 2, y: spot.box.y })
        if (bubble) {
          let entry = orders.get(id)
          if (!entry) {
            entry = createOrder()
            orders.set(id, entry)
          }
          seenOrders.add(id)
          const look = bubbleLook(bubble.ageMs, still, highContrast, bubble.match)
          drawBox(entry, width, height, look, false)
          drawContent(entry, bubble, look, highContrast)
          drawFace(entry, bubble, look)
          drawRing(entry, bubble, width, height, look)
          drawGlow(entry, bubble.match, width, height, highContrast)
          entry.glow.alpha = highlightPulse(args.time, still)
          place(entry, spot, look)
          entry.root.visible = true
          entry.root.scale.set(look.scale)
          entry.root.alpha = look.alpha * c.opacity * (spot.covers ? BUBBLE_CONFIG.overlapAlpha : 1)
          syncTail(entry)
          stack.push(entry.root)
        } else {
          let entry = thinking.get(id)
          if (!entry) {
            entry = createThinking()
            thinking.set(id, entry)
          }
          seenThinking.add(id)
          const look = bubbleLook(BUBBLE_CONFIG.popMs, true, highContrast)
          drawBox(entry, width, height, look, true)
          if (entry.text.style.fill !== look.text) entry.text.style.fill = look.text
          // The dots sit on the line's baseline: nudged up to look centred.
          entry.text.position.set(width / 2, height / 2 - 5)
          place(entry, spot, look)
          entry.root.visible = true
          entry.root.alpha = c.opacity * (spot.covers ? BUBBLE_CONFIG.overlapAlpha : 1)
          syncTail(entry)
          stack.push(entry.root)
        }
      }
      for (const [id, entry] of orders) {
        if (seenOrders.has(id)) continue
        destroySprites(entry)
        orders.delete(id)
      }
      for (const [id, entry] of thinking) {
        if (seenThinking.has(id)) continue
        destroySprites(entry)
        thinking.delete(id)
      }
      // Restack only when the drawing order changes.
      const key = stack.map((root) => root.uid).join(',')
      if (key !== stackKey) {
        stackKey = key
        for (const root of stack) boxes.addChild(root)
      }
      return anchors
    },
    destroy() {
      for (const entry of orders.values()) destroySprites(entry)
      orders.clear()
      for (const entry of thinking.values()) destroySprites(entry)
      thinking.clear()
    },
  }
}
