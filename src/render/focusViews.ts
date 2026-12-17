import { ColorMatrixFilter, Graphics, type Container, type Filter, type Sprite } from 'pixi.js'
import { tutorialTargets, type Focus, type GameState, type PlayerId, type Station } from '@/src/sim'
import type { StationView } from './canViews'
import { ART_HEIGHTS } from './artHeights'
import type { CustomerView } from './interpolate'
import { worldToScreen } from './iso'
import { isoRoundedRect } from './isoShapes'
import { PALETTE } from './palette'
import { FOCUS_MARKER_SIZE, focusMarkerSpot } from './scene'
import { TICKET_RING_HALF } from './ticketHighlight'

/*
 * The marks pointing things out in the store, drawn from sim state each frame: the local player's
 * focus (a ring on the floor round the station or under the customer, the station brighter, and
 * an arrow bobbing over the slot), the selected ticket's customer and its paint kept on the shelf
 * (a ring and arrows), and the tutorial's targets (5.5: a ring and an arrow each, in its colour).
 */

/** Focus highlight: pulse speed (radians per millisecond) and marker bob height (world pixels). */
const FOCUS_PULSE_SPEED = 0.006
const FOCUS_MARKER_BOB = FOCUS_MARKER_SIZE.bob
/** Gap between the top of the selected ticket's can and its arrow, in world pixels. */
const CAN_ARROW_GAP = 8
/** From the bottom of a customer's badge to the tip of the selected-ticket arrow above it. */
export const TICKET_ARROW_GAP = 46
/** Half the size of the focus ring drawn around a customer, in tiles. */
const CUSTOMER_FOCUS_HALF = 0.42

/** A customer as the marks follow them: their body, and their badge for the arrow. */
export interface MarkedCustomer {
  body: Container
  badge: { root: Container }
}

/** What the marks need from the rest of the scene. */
export interface MarkScene {
  station(id: string): StationView | undefined
  customer(id: string): MarkedCustomer | undefined
  /** Where an arrow pointing at a customer goes (its tip, in world pixels). */
  markPoint(id: string, customer: MarkedCustomer): { x: number; y: number }
  /** Brightens the stock standing on a station (`null` for none). */
  highlightStock(stationId: string | null, filter: Filter): void
  /** Reduced motion, this frame: the marks hold still. */
  still(): boolean
  /** Whether the machines' gauges are built into the 3D store (not flat over it): arrows keep clear. */
  builtGauges(): boolean
}

export interface FocusViews {
  /** 6.1: the local player's focus (only where Interact would do something), or none. */
  updateFocus(focus: Focus | null, deltaMs: number): void
  /** Moves the ring and arrow to the selected ticket's customer, or hides them. */
  updateTicket(view: CustomerView | null, time: number): void
  /** An arrow over the can the selected ticket can have (`orderCan`), if any. */
  updateCanArrow(can: Sprite | undefined, time: number): void
  /**
   * The tutorial's targets for this player (`tutorialTargets`): a ring round each station or
   * under each customer, and an arrow over it (none over a station the focus arrow is already
   * on). Customers walk, so their marks follow them every frame.
   */
  updateTutorial(state: GameState, focus: Focus | null, time: number): void
  /** The layout changed: the focus is drawn again against it. */
  resetFocus(): void
  destroy(): void
}

/** A ring on the floor (in tiles), its corners rounded by `radius`. */
function drawRing(
  g: Graphics,
  [u0, v0, u1, v1]: readonly [number, number, number, number],
  radius: number,
  color: number,
  { alpha, width }: { alpha: number; width: number }
): void {
  g.poly(isoRoundedRect(u0, v0, u1, v1, 0, radius))
    .fill({ color, alpha })
    .stroke({ width, color, join: 'round' })
}

/** A station's tiles with `pad` round them. */
function aroundStation(station: Station, pad: number): [number, number, number, number] {
  return [
    station.x - pad,
    station.y - pad,
    station.x + station.width + pad,
    station.y + station.height + pad,
  ]
}

/** A chunky arrow pointing down at the focused slot, tip at (0, 0). */
export function drawFocusMarker(g: Graphics, color: number): void {
  const top = -FOCUS_MARKER_SIZE.height
  g.poly([0, 0, -13, -16, -6, -16, -6, top, 6, top, 6, -16, 13, -16])
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink, join: 'round' })
}

/**
 * The marks: rings go in `floorLayer` (under the store's objects), arrows in `markLayer` (over
 * everything, in world pixels).
 */
export function createFocusViews({
  floorLayer,
  markLayer,
  localId,
  scene,
}: {
  floorLayer: Container
  markLayer: Container
  localId: PlayerId
  scene: MarkScene
}): FocusViews {
  // The local player's focus: an outline on the floor around the station, a brighter station and
  // a marker bobbing above the slot. Redrawn only when the focus changes.
  const focusOutline = new Graphics()
  floorLayer.addChild(focusOutline)
  const focusMarker = new Graphics()
  focusMarker.zIndex = Number.MAX_SAFE_INTEGER
  markLayer.addChild(focusMarker)
  const focusFilter = new ColorMatrixFilter()
  focusFilter.brightness(1.18, false)
  // The selected ticket's customer: a ring on the floor and an arrow over their badge.
  const ticketRing = new Graphics()
    .poly(
      isoRoundedRect(
        -TICKET_RING_HALF,
        -TICKET_RING_HALF,
        TICKET_RING_HALF,
        TICKET_RING_HALF,
        0,
        TICKET_RING_HALF
      )
    )
    .fill({ color: PALETTE.ticketHighlight, alpha: 0.25 })
    .stroke({ width: 6, color: PALETTE.ticketHighlight })
  ticketRing.visible = false
  floorLayer.addChild(ticketRing)
  const ticketArrow = new Graphics()
  drawFocusMarker(ticketArrow, PALETTE.ticketHighlight)
  ticketArrow.visible = false
  ticketArrow.zIndex = Number.MAX_SAFE_INTEGER - 1
  markLayer.addChild(ticketArrow)
  // The selected ticket's paint, on the shelf or the counter: an arrow over the can.
  const canArrow = new Graphics()
  drawFocusMarker(canArrow, PALETTE.ticketHighlight)
  canArrow.visible = false
  canArrow.zIndex = Number.MAX_SAFE_INTEGER - 1
  markLayer.addChild(canArrow)
  // The tutorial (5.5): what its current step is about gets a ring and an arrow in its own colour.
  const tutorialMarks: { ring: Graphics; arrow: Graphics }[] = []
  let tutorialKey = ''
  let focusKey = ''
  let focusSprite: Sprite | null = null
  let focusFront: Sprite | null = null
  let focusTime = 0

  /** The `index`th tutorial mark (made the first time it's needed). */
  function tutorialMark(index: number) {
    let mark = tutorialMarks[index]
    if (!mark) {
      const ring = new Graphics()
      floorLayer.addChild(ring)
      const arrow = new Graphics()
      drawFocusMarker(arrow, PALETTE.tutorial)
      arrow.zIndex = Number.MAX_SAFE_INTEGER - 2
      markLayer.addChild(arrow)
      mark = { ring, arrow }
      tutorialMarks[index] = mark
    }
    return mark
  }

  /** 0..1 and back, or `rest` with reduced motion. */
  const pulseAt = (time: number, rest: number) =>
    scene.still() ? rest : (Math.sin(time * FOCUS_PULSE_SPEED) + 1) / 2

  return {
    updateFocus(focus, deltaMs) {
      const target = focus ? scene.station(focus.stationId) : undefined
      const customer = focus && !target ? scene.customer(focus.stationId) : undefined
      const built = scene.builtGauges()
      const key =
        focus && (target || customer)
          ? `${focus.stationId}/${focus.slot}/${focus.action}/${built}`
          : ''
      if (key !== focusKey) {
        focusKey = key
        focusOutline.clear()
        focusMarker.clear()
        if (focusSprite) focusSprite.filters = []
        if (focusFront) focusFront.filters = []
        scene.highlightStock(null, focusFilter)
        focusSprite = null
        focusFront = null
        if (focus && target) {
          const { station, sprite } = target
          const color = focus.action === 'confirmDispose' ? PALETTE.focusWarning : PALETTE.focus
          drawRing(focusOutline, aroundStation(station, 0.08), 0.18, color, {
            alpha: 0.25,
            width: 6,
          })
          drawFocusMarker(focusMarker, color)
          const spot = focusMarkerSpot(station, focus.slot, built)
          const p = worldToScreen(spot.x, spot.y, spot.z)
          focusMarker.position.set(p.x, p.y)
          sprite.filters = [focusFilter]
          if (target.front) target.front.filters = [focusFilter]
          scene.highlightStock(station.id, focusFilter)
          focusSprite = sprite
          focusFront = target.front
        } else if (focus && customer) {
          // A customer to deliver to: a ring at their feet and the arrow over their badge or
          // bubble, following them each frame below.
          const color = PALETTE.focus
          const h = CUSTOMER_FOCUS_HALF
          drawRing(focusOutline, [-h, -h, h, h], h, color, { alpha: 0.25, width: 6 })
          drawFocusMarker(focusMarker, color)
        }
      }
      if (customer) {
        // Customers walk: keep the ring under them and the arrow above their badge or bubble.
        const feet = customer.body.position
        const floor = worldToScreen(0, 0)
        focusOutline.position.set(feet.x - floor.x, feet.y - floor.y)
        const point = scene.markPoint(focus?.stationId ?? '', customer)
        focusMarker.position.set(point.x, point.y)
      } else {
        focusOutline.position.set(0, 0)
      }
      if (!focusKey) return
      focusTime += deltaMs
      // Reduced motion: a steady, fully lit highlight with the arrow at rest.
      const pulse = pulseAt(focusTime, 1)
      focusOutline.alpha = 0.55 + 0.45 * pulse
      focusMarker.pivot.y = scene.still() ? 0 : pulse * FOCUS_MARKER_BOB
    },

    updateTicket(view, time) {
      ticketRing.visible = view !== null
      ticketArrow.visible = view !== null
      if (!view) return
      const floor = worldToScreen(view.x, view.y)
      ticketRing.position.set(floor.x, floor.y)
      ticketRing.alpha = view.opacity
      ticketArrow.alpha = view.opacity
      // Above the mood badge or order bubble, bouncing gently unless motion is reduced.
      const entry = scene.customer(view.id)
      const mark = entry
        ? scene.markPoint(view.id, entry)
        : { x: floor.x, y: floor.y - ART_HEIGHTS.customerBadge - TICKET_ARROW_GAP }
      const pulse = pulseAt(time, 0)
      ticketArrow.position.set(mark.x, mark.y - pulse * FOCUS_MARKER_BOB)
    },

    updateCanArrow(can, time) {
      canArrow.visible = can !== undefined && can.visible
      if (!can || !canArrow.visible) return
      const pulse = pulseAt(time, 0)
      const top = can.y - ART_HEIGHTS.can - CAN_ARROW_GAP
      canArrow.position.set(can.x, top - pulse * FOCUS_MARKER_BOB)
    },

    updateTutorial(state, focus, time) {
      const targets = tutorialTargets(state, localId)
      const stationsShown = targets.stations.flatMap((id) => {
        const entry = scene.station(id)
        return entry ? [entry.station] : []
      })
      const people = targets.customers.flatMap((id) => {
        const entry = scene.customer(id)
        return entry ? [{ id, entry }] : []
      })
      const key = [...stationsShown.map((st) => st.id), ...people.map((p) => p.id)]
        .concat(String(scene.builtGauges()))
        .join('|')
      if (key !== tutorialKey) {
        tutorialKey = key
        const style = { alpha: 0.18, width: 5 }
        stationsShown.forEach((station, index) => {
          const { ring, arrow } = tutorialMark(index)
          ring.clear()
          drawRing(ring, aroundStation(station, 0.14), 0.2, PALETTE.tutorial, style)
          ring.position.set(0, 0)
          const spot = focusMarkerSpot(station, null, scene.builtGauges())
          const p = worldToScreen(spot.x, spot.y, spot.z)
          arrow.position.set(p.x, p.y)
        })
        people.forEach((_, i) => {
          const h = CUSTOMER_FOCUS_HALF + 0.08
          const { ring } = tutorialMark(stationsShown.length + i)
          ring.clear()
          drawRing(ring, [-h, -h, h, h], h, PALETTE.tutorial, style)
        })
      }
      const shown = stationsShown.length + people.length
      tutorialMarks.forEach((mark, index) => {
        mark.ring.visible = index < shown
        mark.arrow.visible = index < shown
      })
      stationsShown.forEach((station, index) => {
        // The focus arrow already points at it.
        if (focus?.stationId === station.id) tutorialMarks[index].arrow.visible = false
      })
      const floor = worldToScreen(0, 0)
      people.forEach(({ id, entry }, i) => {
        const mark = tutorialMarks[stationsShown.length + i]
        const feet = entry.body.position
        mark.ring.position.set(feet.x - floor.x, feet.y - floor.y)
        const point = scene.markPoint(id, entry)
        mark.arrow.position.set(point.x, point.y)
      })
      const pulse = pulseAt(time, 1)
      for (const mark of tutorialMarks.slice(0, shown)) {
        mark.ring.alpha = 0.6 + 0.4 * pulse
        mark.arrow.pivot.y = scene.still() ? 0 : pulse * FOCUS_MARKER_BOB
      }
    },

    resetFocus() {
      focusKey = ''
      focusSprite = null
      focusFront = null
    },

    destroy() {
      focusOutline.destroy()
      focusMarker.destroy()
      ticketRing.destroy()
      ticketArrow.destroy()
      canArrow.destroy()
      for (const { ring, arrow } of tutorialMarks) {
        ring.destroy()
        arrow.destroy()
      }
      focusFilter.destroy()
    },
  }
}
