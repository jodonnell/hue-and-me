import { Container, Graphics, Text } from 'pixi.js'
import {
  PING_ICON,
  pingTargetPoint,
  quickMessage,
  type Config,
  type GameState,
  type PlayerId,
} from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'
import type { CharacterLook } from './artKeys'
import { applyCamera, type Camera } from './camera'
import type { CustomerView } from './interpolate'
import { worldToScreen, type ScreenPoint } from './iso'
import { isoRoundedRect } from './isoShapes'
import { PALETTE } from './palette'
import { edgeArrow, type PingMarker } from './pingPlacement'

/*
 * Ping markers in the store (the UI spec's pings): a ring on the floor and a pin above the target
 * in the sender's apron colour, carrying the ping's icon and the sender's name (and the quick
 * message's words), fading out with the ping. When the target is off this player's screen (the
 * camera follows them once the store has grown), an arrow at the edge of the view points to it,
 * with the same icon and name. Driven every frame from the session's ping list.
 */

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'
/** Half the floor ring's size, in tiles. */
const RING_HALF = 0.46
/** Height of the pin's tip above a station or tile, and above a customer's badge (world px). */
const PIN_LIFT = 96
const PIN_LIFT_CUSTOMER = ART_HEIGHTS.customerBadge + 54
/** The ring's pulse: how much it grows (share) and how fast (radians per ms). */
const RING_PULSE = 0.18
const RING_PULSE_SPEED = 0.008
/** Canvas pixels between the edge of the view and an edge arrow. */
const ARROW_MARGIN = 44

interface PingSprites {
  ring: Graphics
  pin: Container
  arrow: Container
  arrowHead: Graphics
}

export interface PingViews {
  update(args: {
    markers: readonly PingMarker[]
    state: GameState
    customers: readonly CustomerView[]
    camera: Camera | null
    view: { width: number; height: number }
    time: number
    still: boolean
    /**
     * Where a pin on a customer goes instead (world pixels), if anything is over their head:
     * just over their order bubble (6.6). `null` (or left out): over their badge.
     */
    customerTop?: (customerId: string) => ScreenPoint | null
  }): void
  destroy(): void
}

function apronColor(look: CharacterLook | undefined): number {
  return look === 'orange' ? PALETTE.orange : PALETTE.teal
}

export function createPingViews({
  floorLayer,
  labelLayer,
  screenLayer,
  names,
  looks,
  config,
}: {
  /** Floor overlays (rings), inside the camera. */
  floorLayer: Container
  /** Labels over everything in the store (pins), inside the camera. */
  labelLayer: Container
  /** Screen-space layer over the store (edge arrows), outside the camera. */
  screenLayer: Container
  names: Record<PlayerId, string>
  looks: Record<PlayerId, CharacterLook>
  config: Config
}): PingViews {
  const sprites = new Map<number, PingSprites>()

  const create = (marker: PingMarker): PingSprites => {
    const color = apronColor(looks[marker.from])
    const ring = new Graphics()
      .poly(isoRoundedRect(-RING_HALF, -RING_HALF, RING_HALF, RING_HALF, 0, RING_HALF))
      .fill({ color, alpha: 0.22 })
      .stroke({ width: 6, color })
    floorLayer.addChild(ring)
    const icon = marker.message ? quickMessage(marker.message).icon : PING_ICON
    const words = marker.message
      ? `${names[marker.from]}: ${quickMessage(marker.message).text}`
      : names[marker.from]
    const pin = createPin(icon, words, color)
    pin.zIndex = Number.MAX_SAFE_INTEGER - 4
    labelLayer.addChild(pin)
    const { arrow, head } = createEdgeArrow(icon, names[marker.from], color)
    screenLayer.addChild(arrow)
    return { ring, pin, arrow, arrowHead: head }
  }

  const pointFor = (
    marker: PingMarker,
    state: GameState,
    customers: readonly CustomerView[]
  ): { floor: { x: number; y: number }; customer: string | null } | null => {
    const { target } = marker
    // Customers walk: follow them as drawn (between snapshots), not as of the last tick.
    const view =
      target.kind === 'customer'
        ? customers.find((c) => c.id === target.customerId)
        : target.kind === 'order'
          ? customers.find((c) => c.orderNumber === target.orderNumber)
          : undefined
    if (view) return { floor: { x: view.x, y: view.y }, customer: view.id }
    const point = pingTargetPoint(state, target, config)
    return point && { floor: point, customer: null }
  }

  return {
    update({ markers, state, customers, camera, view, time, still, customerTop }) {
      const seen = new Set<number>()
      for (const marker of markers) {
        const at = pointFor(marker, state, customers)
        let entry = sprites.get(marker.id)
        if (!at) {
          if (entry) entry.ring.visible = entry.pin.visible = entry.arrow.visible = false
          continue
        }
        seen.add(marker.id)
        if (!entry) {
          entry = create(marker)
          sprites.set(marker.id, entry)
        }
        const floor = worldToScreen(at.floor.x, at.floor.y)
        const pulse = still ? 1 : 1 + RING_PULSE * Math.sin(time * RING_PULSE_SPEED)
        entry.ring.visible = true
        entry.ring.position.set(floor.x, floor.y)
        entry.ring.scale.set(pulse)
        entry.ring.alpha = marker.alpha
        const top = at.customer !== null ? (customerTop?.(at.customer) ?? null) : null
        const tip: ScreenPoint = top ?? {
          x: floor.x,
          y: floor.y - (at.customer !== null ? PIN_LIFT_CUSTOMER : PIN_LIFT),
        }
        entry.pin.visible = true
        entry.pin.position.set(tip.x, tip.y)
        entry.pin.alpha = marker.alpha
        // Off screen: an arrow at the edge pointing to the pin.
        const arrow = camera ? edgeArrow(applyCamera(camera, tip), view, ARROW_MARGIN) : null
        entry.arrow.visible = arrow !== null
        if (arrow) {
          entry.arrow.position.set(arrow.x, arrow.y)
          entry.arrowHead.rotation = arrow.angle
          entry.arrow.alpha = Math.max(0.35, marker.alpha)
        }
      }
      for (const [id, entry] of sprites) {
        if (seen.has(id) || markers.some((m) => m.id === id)) continue
        entry.ring.destroy()
        entry.pin.destroy({ children: true })
        entry.arrow.destroy({ children: true })
        sprites.delete(id)
      }
    },
    destroy() {
      for (const entry of sprites.values()) {
        entry.ring.destroy()
        entry.pin.destroy({ children: true })
        entry.arrow.destroy({ children: true })
      }
      sprites.clear()
    },
  }
}

/**
 * A pin pointing down at (0, 0): a round head in the sender's colour holding the icon, and under
 * it a cream pill with the words (the sender's name, and the quick message's text).
 */
function createPin(icon: string, words: string, color: number): Container {
  const pin = new Container()
  const head = 22
  const needle = new Graphics()
    .poly([0, 0, -12, -head - 4, 12, -head - 4])
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink, join: 'round' })
  const ball = new Graphics()
    .circle(0, -head * 2 - 4, head)
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink })
  const glyph = new Text({
    text: icon,
    resolution: 2,
    style: { fontFamily: FONT, fontSize: 26, fontWeight: '800', fill: PALETTE.cream },
  })
  glyph.anchor.set(0.5)
  glyph.position.set(0, -head * 2 - 4)
  const label = new Text({
    text: words,
    resolution: 2,
    style: { fontFamily: FONT, fontSize: 20, fontWeight: '700', fill: PALETTE.ink },
  })
  const padX = 10
  const padY = 3
  const width = label.width + padX * 2
  const height = label.height + padY * 2
  const top = -head * 3 - 12 - height
  const pill = new Graphics()
    .roundRect(-width / 2, top, width, height, height / 2)
    .fill(PALETTE.cream)
    .stroke({ width: 3, color })
  label.position.set(-label.width / 2, top + padY)
  pin.addChild(needle, ball, glyph, pill, label)
  return pin
}

/** The edge arrow: a head that turns to point at the target, with the icon and name beside it. */
function createEdgeArrow(
  icon: string,
  name: string,
  color: number
): { arrow: Container; head: Graphics } {
  const arrow = new Container()
  const head = new Graphics()
    .poly([22, 0, -10, -16, -4, 0, -10, 16])
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink, join: 'round' })
  const label = new Text({
    text: `${icon} ${name}`,
    resolution: 2,
    style: { fontFamily: FONT, fontSize: 14, fontWeight: '700', fill: PALETTE.ink },
  })
  const width = label.width + 12
  const height = label.height + 4
  const pill = new Graphics()
    .roundRect(-width / 2, 20, width, height, height / 2)
    .fill(PALETTE.cream)
    .stroke({ width: 2, color })
  label.position.set(-label.width / 2, 22)
  arrow.addChild(head, pill, label)
  return { arrow, head }
}
