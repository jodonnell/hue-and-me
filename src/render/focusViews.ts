import { Graphics, type Container } from 'pixi.js'
import { tutorialTargets, type Focus, type GameState, type PlayerId, type Station } from '@/src/sim'
import { ART_HEIGHTS } from './artHeights'
import type { CustomerView } from './interpolate'
import { worldToScreen, type ScreenPoint } from './iso'
import { PALETTE } from './palette'
import { FOCUS_MARKER_SIZE, focusMarkerSpot } from './scene'

/*
 * The arrows pointing things out in the store, drawn from sim state each frame: over the slot or
 * customer in the local player's focus, the selected ticket's customer and its paint kept on the
 * shelf, and the tutorial's targets (5.5), in their own colour. (`three/floorMarks.ts` has the rings
 * on the floor that go with them, and `three/focusGlow.ts` the glow round the station in focus.)
 */

/** Focus highlight: pulse speed (radians per millisecond) and marker bob height (world pixels). */
const FOCUS_PULSE_SPEED = 0.006
const FOCUS_MARKER_BOB = FOCUS_MARKER_SIZE.bob
/** Gap between the top of the selected ticket's can and its arrow, in world pixels. */
const CAN_ARROW_GAP = 8

/** What the arrows need from the rest of the scene. */
export interface MarkScene {
  station(id: string): Station | undefined
  /** Where an arrow pointing at a customer goes (its tip, in world pixels), if they're in. */
  customerTop(id: string): ScreenPoint | null
  /** Reduced motion. */
  still(): boolean
  /** Whether the machines' gauges are built into the 3D store (not flat over it): arrows keep clear. */
  builtGauges(): boolean
}

export interface FocusViews {
  /** 6.1: the local player's focus (only where Interact would do something), or none. */
  updateFocus(focus: Focus | null, deltaMs: number): void
  /** Moves the arrow to the selected ticket's customer, or hides it. */
  updateTicket(view: CustomerView | null, time: number): void
  /** An arrow over the can the selected ticket can have (`orderCan`), if any. */
  updateCanArrow(can: ScreenPoint | undefined, time: number): void
  /**
   * An arrow over each of the tutorial's targets for this player (`tutorialTargets`), but none
   * over a station the focus arrow is already on. Customers walk, so theirs follow them.
   */
  updateTutorial(state: GameState, focus: Focus | null, time: number): void
  destroy(): void
}

/** Which arrow goes over which where they meet (all over the pings' pins, `pingViews.ts`). */
const ORDER = {
  focus: Number.MAX_SAFE_INTEGER,
  ticket: Number.MAX_SAFE_INTEGER - 1,
  tutorial: Number.MAX_SAFE_INTEGER - 2,
}

/** An arrow of `color`, as `drawFocusMarker`, in `layer`. */
function createArrow(layer: Container, color: number, order: number): Graphics {
  const arrow = new Graphics()
  drawFocusMarker(arrow, color)
  arrow.visible = false
  arrow.zIndex = order
  layer.addChild(arrow)
  return arrow
}

/** A chunky arrow pointing down at the focused slot, tip at (0, 0). */
function drawFocusMarker(g: Graphics, color: number): void {
  const top = -FOCUS_MARKER_SIZE.height
  g.poly([0, 0, -13, -16, -6, -16, -6, top, 6, top, 6, -16, 13, -16])
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink, join: 'round' })
}

/**
 * The arrow's tip over a station's slot (or the middle of its top), in world pixels: clear of the
 * gauges when they're `built` into the machines (`focusMarkerSpot`).
 */
function overSlot(station: Station, slot: number | null, built: boolean): ScreenPoint {
  const spot = focusMarkerSpot(station, slot, built)
  return worldToScreen(spot.x, spot.y, spot.z)
}

/** The arrows go in `layer` (over everything, in world pixels). */
export function createFocusViews({
  layer,
  localId,
  scene,
}: {
  layer: Container
  localId: PlayerId
  scene: MarkScene
}): FocusViews {
  // Redrawn only when its colour changes.
  const focusArrow = createArrow(layer, PALETTE.focus, ORDER.focus)
  let focusColor: number = PALETTE.focus
  let focusTime = 0
  const ticketArrow = createArrow(layer, PALETTE.ticketHighlight, ORDER.ticket)
  const canArrow = createArrow(layer, PALETTE.ticketHighlight, ORDER.ticket)
  const tutorialArrows: Graphics[] = []

  /** 0..1 and back, or `rest` with reduced motion. */
  const pulseAt = (time: number, rest: number) =>
    scene.still() ? rest : (Math.sin(time * FOCUS_PULSE_SPEED) + 1) / 2
  /** Raises an arrow by the pulse (at rest with reduced motion). */
  const bob = (arrow: Graphics, time: number) => {
    arrow.pivot.y = pulseAt(time, 0) * FOCUS_MARKER_BOB
  }

  return {
    updateFocus(focus, deltaMs) {
      const station = focus ? scene.station(focus.stationId) : undefined
      const tip =
        focus &&
        (station
          ? overSlot(station, focus.slot, scene.builtGauges())
          : scene.customerTop(focus.stationId))
      focusArrow.visible = Boolean(tip)
      if (!focus || !tip) return
      const color = focus.action === 'confirmDispose' ? PALETTE.focusWarning : PALETTE.focus
      if (color !== focusColor) {
        focusColor = color
        drawFocusMarker(focusArrow.clear(), color)
      }
      focusArrow.position.set(tip.x, tip.y)
      focusTime += deltaMs
      bob(focusArrow, focusTime)
    },

    updateTicket(view, time) {
      const tip = view && scene.customerTop(view.id)
      ticketArrow.visible = Boolean(tip)
      if (!view || !tip) return
      ticketArrow.alpha = view.opacity
      ticketArrow.position.set(tip.x, tip.y)
      bob(ticketArrow, time)
    },

    updateCanArrow(can, time) {
      canArrow.visible = can !== undefined
      if (!can) return
      canArrow.position.set(can.x, can.y - ART_HEIGHTS.can - CAN_ARROW_GAP)
      bob(canArrow, time)
    },

    updateTutorial(state, focus, time) {
      const targets = tutorialTargets(state, localId)
      const tips = [
        ...targets.stations.map((id) => {
          const station = scene.station(id)
          // The focus arrow may already point at it.
          return station && focus?.stationId !== id
            ? overSlot(station, null, scene.builtGauges())
            : null
        }),
        ...targets.customers.map((id) => scene.customerTop(id)),
      ].filter((tip) => tip !== null)
      while (tutorialArrows.length < tips.length) {
        tutorialArrows.push(createArrow(layer, PALETTE.tutorial, ORDER.tutorial))
      }
      tutorialArrows.forEach((arrow, i) => {
        const tip = tips[i]
        arrow.visible = tip !== undefined
        if (!tip) return
        arrow.position.set(tip.x, tip.y)
        bob(arrow, time)
      })
    },

    destroy() {
      for (const arrow of [focusArrow, ticketArrow, canArrow, ...tutorialArrows]) arrow.destroy()
    },
  }
}
