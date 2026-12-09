import { Container, Graphics, Text } from 'pixi.js'
import { CONFIG, type Config, type GameState } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'
import { applyCamera, type Camera, type Insets, type Rect } from './camera'
import type { CustomerView } from './interpolate'
import { worldToScreen } from './iso'
import {
  SPEECH_CONFIG,
  bubbleCovers,
  bubbleLook,
  placeBubble,
  speechBubbles,
  thinkingBubbles,
  type BubbleLook,
  type BubblePlace,
} from './speechBubbles'

/*
 * Draws the customers' speech bubbles (`speechBubbles.ts`) in screen space, over the store and
 * under the HTML HUD: fixed-size words whatever the camera's zoom, following the customer as they
 * walk, kept on screen and clear of the HUD. A bubble never takes pointer events, and turns
 * mostly see-through while it covers this player's own character. A customer whose order is
 * being taken shows a small "thinking" bubble over their head (6.4).
 */

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'
/** Top of a customer's badge (with its order tag) above their feet, in world pixels. */
const HEAD_LIFT = ART_HEIGHTS.customerBadge + 64

interface BubbleSprites {
  root: Container
  shape: Graphics
  text: Text
  /** What the words are set for, and what the shape is drawn for (redrawn when they change). */
  textKey: string
  shapeKey: string
}

export interface SpeechBubbleViews {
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
    still: boolean
    highContrast: boolean
  }): void
  destroy(): void
}

function drawShape(g: Graphics, place: BubblePlace, look: BubbleLook): void {
  const { box, below, tip, baseX } = place
  const { radius, tailWidth } = SPEECH_CONFIG
  // Drawn around the tail's tip (the container's origin), so it pops in from there.
  const x = box.x - tip.x
  const y = box.y - tip.y
  const edgeY = below ? y : y + box.height
  const half = tailWidth / 2
  const bx = baseX - tip.x
  const fill = { color: look.fill, alpha: look.fillAlpha }
  const stroke = { width: look.borderWidth, color: look.border, join: 'round' as const }
  g.clear().roundRect(x, y, box.width, box.height, radius).fill(fill).stroke(stroke)
  if (!place.tail) return
  // The tail, then a strip of fill over the border where it joins the box.
  g.poly([bx - half, edgeY, 0, 0, bx + half, edgeY])
    .fill(fill)
    .stroke(stroke)
  const inset = look.borderWidth
  g.rect(bx - half + inset, below ? edgeY : edgeY - inset, tailWidth - inset * 2, inset).fill({
    color: look.fill,
    alpha: 1,
  })
}

export function createSpeechBubbleViews(
  layer: Container,
  config: Config = CONFIG
): SpeechBubbleViews {
  const sprites = new Map<number, BubbleSprites>()
  // The bubbles drawn last frame, oldest first (restacked only when this changes).
  let order = ''
  // The words' outline, one object reused (a zero-width outline is none).
  const outline = { color: 0xffffff, width: 0 }
  layer.eventMode = 'none'
  layer.interactiveChildren = false

  const create = (): BubbleSprites => {
    const root = new Container()
    root.eventMode = 'none'
    const shape = new Graphics()
    const text = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: FONT,
        fontSize: SPEECH_CONFIG.fontSize,
        fontWeight: '600',
        lineHeight: SPEECH_CONFIG.lineHeight,
        wordWrap: true,
        wordWrapWidth: SPEECH_CONFIG.maxWidth - SPEECH_CONFIG.padX * 2,
      },
    })
    root.addChild(shape, text)
    layer.addChild(root)
    return { root, shape, text, textKey: '', shapeKey: '' }
  }

  const thinking = new Map<string, BubbleSprites>()
  const createThinking = (): BubbleSprites => {
    const entry = create()
    entry.text.style.fontSize = SPEECH_CONFIG.thinking.fontSize
    entry.text.style.fontWeight = '800'
    entry.text.style.wordWrap = false
    entry.text.anchor.set(0.5)
    return entry
  }

  /** The thinking bubbles (6.4): fixed size, over the customer's head, no pop or fade. */
  const updateThinking = (
    state: GameState,
    customers: readonly CustomerView[],
    camera: Camera | null,
    view: { width: number; height: number },
    insets: Insets,
    obstacles: readonly Rect[],
    highContrast: boolean,
    selfRect: () => Rect | null
  ) => {
    const seen = new Set<string>()
    for (const bubble of camera ? thinkingBubbles(state) : []) {
      const customer = customers.find((c) => c.id === bubble.customerId)
      if (!camera || !customer) continue
      const feet = applyCamera(camera, worldToScreen(customer.x, customer.y))
      const head = applyCamera(camera, worldToScreen(customer.x, customer.y, HEAD_LIFT))
      const { width, height } = SPEECH_CONFIG.thinking
      const place = placeBubble(feet, head, width, height, view, insets, obstacles, 'above')
      let entry = thinking.get(bubble.customerId)
      if (!entry) {
        entry = createThinking()
        thinking.set(bubble.customerId, entry)
      }
      seen.add(bubble.customerId)
      if (!place) {
        entry.root.visible = false
        continue
      }
      const look = bubbleLook(0, 1, true, highContrast)
      const textKey = `${bubble.text}|${highContrast}`
      if (entry.textKey !== textKey) {
        entry.text.text = bubble.text
        entry.text.style.fill = look.text
        outline.width = look.textStroke
        entry.text.style.stroke = outline
        entry.textKey = textKey
      }
      const shapeKey = `${textKey}|${place.below}|${place.tail}|${Math.round(place.box.x - place.tip.x)}|${Math.round(place.box.y - place.tip.y)}|${Math.round(place.baseX - place.tip.x)}`
      if (entry.shapeKey !== shapeKey) {
        drawShape(entry.shape, place, look)
        // The dots sit on the line's baseline: nudged up to look centred.
        entry.text.position.set(
          place.box.x - place.tip.x + width / 2,
          place.box.y - place.tip.y + height / 2 - 5
        )
        entry.shapeKey = shapeKey
      }
      entry.root.visible = true
      entry.root.position.set(place.tip.x, place.tip.y)
      // Mostly see-through while it covers this player's own character, like the others.
      const self = selfRect()
      entry.root.alpha =
        customer.opacity * (self && bubbleCovers(place, self) ? SPEECH_CONFIG.overlapAlpha : 1)
      // Over the order bubbles: it's the newest thing a customer says.
      layer.addChild(entry.root)
    }
    for (const [id, entry] of thinking) {
      if (seen.has(id)) continue
      entry.root.destroy({ children: true })
      thinking.delete(id)
    }
  }

  return {
    update({ state, now, customers, camera, view, insets, obstacles, self, still, highContrast }) {
      // This player's character on screen, asked for once and only if a bubble needs it.
      let selfCache: { rect: Rect | null } | null = null
      const selfOnce = () => (selfCache ??= { rect: self() }).rect
      updateThinking(state, customers, camera, view, insets, obstacles, highContrast, selfOnce)
      const seen = new Set<number>()
      const bubbles = camera ? speechBubbles(state, now, config) : []
      const stack: BubbleSprites[] = []
      const selfRect = bubbles.length > 0 ? selfOnce() : null
      // Oldest first, so newer bubbles sit on top.
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const bubble = bubbles[i]
        const customer = customers.find((c) => c.id === bubble.customerId)
        if (!camera || !customer) continue
        const feet = applyCamera(camera, worldToScreen(customer.x, customer.y))
        const head = applyCamera(camera, worldToScreen(customer.x, customer.y, HEAD_LIFT))
        let entry = sprites.get(bubble.orderNumber)
        if (!entry) {
          entry = create()
          sprites.set(bubble.orderNumber, entry)
        }
        const look = bubbleLook(bubble.ageMs, bubble.durationMs, still, highContrast)
        const { padX, padY, maxWidth, maxWidthShare } = SPEECH_CONFIG
        const wrap = Math.round(Math.min(maxWidth, view.width * maxWidthShare) - padX * 2)
        const textKey = `${bubble.text}|${wrap}|${highContrast}`
        if (entry.textKey !== textKey) {
          entry.text.text = bubble.text
          entry.text.style.wordWrapWidth = Math.max(120, wrap)
          entry.text.style.fill = look.text
          outline.width = look.textStroke
          entry.text.style.stroke = outline
          entry.textKey = textKey
        }
        const width = Math.ceil(entry.text.width) + padX * 2
        const height = Math.ceil(entry.text.height) + padY * 2
        const place = placeBubble(feet, head, width, height, view, insets, obstacles)
        if (!place) {
          entry.root.visible = false
          seen.add(bubble.orderNumber)
          continue
        }
        const shapeKey = `${textKey}|${place.below}|${place.tail}|${Math.round(place.box.x - place.tip.x)}|${Math.round(place.box.y - place.tip.y)}|${Math.round(place.baseX - place.tip.x)}`
        if (entry.shapeKey !== shapeKey) {
          drawShape(entry.shape, place, look)
          entry.text.position.set(
            place.box.x - place.tip.x + padX,
            place.box.y - place.tip.y + padY
          )
          entry.shapeKey = shapeKey
        }
        seen.add(bubble.orderNumber)
        entry.root.visible = look.alpha > 0
        entry.root.position.set(place.tip.x, place.tip.y)
        entry.root.scale.set(look.scale)
        entry.root.alpha =
          look.alpha *
          customer.opacity *
          (selfRect && bubbleCovers(place, selfRect) ? SPEECH_CONFIG.overlapAlpha : 1)
        stack.push(entry)
      }
      // Newest on top: restack only when the bubbles shown change.
      const key = stack.map((e) => e.root.uid).join(',')
      if (key !== order) {
        order = key
        for (const entry of stack) layer.addChild(entry.root)
      }
      for (const [number, entry] of sprites) {
        if (seen.has(number)) continue
        entry.root.destroy({ children: true })
        sprites.delete(number)
      }
    },
    destroy() {
      for (const entry of sprites.values()) entry.root.destroy({ children: true })
      sprites.clear()
      for (const entry of thinking.values()) entry.root.destroy({ children: true })
      thinking.clear()
    },
  }
}
