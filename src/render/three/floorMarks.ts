import {
  tutorialTargets,
  type Config,
  type Focus,
  type GameState,
  type PlayerId,
  type Station,
} from '@/src/sim'
import type { CustomerView } from '../interpolate'
import { PALETTE } from '../palette'
import { PING_RING_HALF, pingFloorPoint, pingRingPulse, type PingMarker } from '../pingPlacement'
import { TICKET_RING_HALF } from '../ticketHighlight'

/*
 * The rings on the floor in 3D, worked out from sim state (pure, no three.js): under the customer in
 * the player's focus (and round the station in focus in high contrast: otherwise the station glows,
 * `focusGlow.ts`), under the selected ticket's customer, round what the tutorial is about, and under
 * pings. The same rings as the 2D view's (`focusViews.ts`, `pingViews.ts`), whose
 * arrows and pins are still drawn over the store.
 */

/** A rounded ring lying on the floor, in tiles. */
export interface FloorMark {
  /** Its middle. */
  x: number
  y: number
  width: number
  height: number
  radius: number
  color: number
  /** How strongly the floor inside it is tinted (0..1). */
  fill: number
  alpha: number
  scale: number
}

export interface FloorMarkInput {
  state: GameState
  customers: readonly CustomerView[]
  /** The player's focus, where Interact would do something (`markedFocus`). */
  focus: Readonly<Focus> | null
  /** The selected ticket's customer. */
  ticket: CustomerView | null
  pings: readonly PingMarker[]
  pingColor: (from: PlayerId) => number
  localId: PlayerId
  /** Whether the station in focus has a ring too (high contrast), rather than only its glow. */
  stationRing: boolean
  nowMs: number
  still: boolean
  config: Config
}

/** Half the size of the ring round a customer in focus (tiles), and the pulse's speed (per ms). */
const CUSTOMER_HALF = 0.42
const PULSE_SPEED = 0.006

export function planFloorMarks(input: FloorMarkInput): FloorMark[] {
  const { state, customers, focus, ticket, nowMs, still } = input
  const marks: FloorMark[] = []
  const pulse = still ? 1 : (Math.sin(nowMs * PULSE_SPEED) + 1) / 2
  const station = (id: string) => state.layout.stations.find((s) => s.id === id)
  const around = (s: Readonly<Station>, pad: number) => ({
    x: s.x + s.width / 2,
    y: s.y + s.height / 2,
    width: s.width + 2 * pad,
    height: s.height + 2 * pad,
    scale: 1,
  })
  const under = (at: { x: number; y: number }, half: number) => ({
    x: at.x,
    y: at.y,
    width: 2 * half,
    height: 2 * half,
    radius: half,
    scale: 1,
  })

  const targets = tutorialTargets(state, input.localId)
  const lesson = { color: PALETTE.tutorial, fill: 0.18, alpha: 0.6 + 0.4 * pulse }
  for (const id of targets.stations) {
    const s = station(id)
    if (s) marks.push({ ...around(s, 0.14), radius: 0.2, ...lesson })
  }
  for (const id of targets.customers) {
    const view = customers.find((c) => c.id === id)
    if (view) marks.push({ ...under(view, CUSTOMER_HALF + 0.08), ...lesson })
  }
  if (ticket) {
    marks.push({
      ...under(ticket, TICKET_RING_HALF),
      color: PALETTE.ticketHighlight,
      fill: 0.25,
      alpha: ticket.opacity,
    })
  }
  for (const ping of input.pings) {
    const at = pingFloorPoint(ping, state, customers, input.config)
    if (!at) continue
    marks.push({
      ...under(at.floor, PING_RING_HALF),
      color: input.pingColor(ping.from),
      fill: 0.22,
      alpha: ping.alpha,
      scale: pingRingPulse(nowMs, still),
    })
  }
  if (focus) {
    const s = station(focus.stationId)
    const customer = s ? undefined : customers.find((c) => c.id === focus.stationId)
    const warn = focus.action === 'confirmDispose'
    const look = {
      color: warn ? PALETTE.focusWarning : PALETTE.focus,
      fill: 0.25,
      alpha: 0.55 + 0.45 * pulse,
    }
    if (s && input.stationRing) marks.push({ ...around(s, 0.08), radius: 0.18, ...look })
    else if (customer) marks.push({ ...under(customer, CUSTOMER_HALF), ...look })
  }
  return marks
}
