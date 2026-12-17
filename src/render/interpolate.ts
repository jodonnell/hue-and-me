import {
  CONFIG,
  customerMood,
  patienceShare,
  type Axis,
  type CustomerMood,
  type Config,
  type Focus,
  type GameState,
  type PlayerId,
} from '@/src/sim'

/**
 * What the renderer reads each animation frame: the two latest simulation states and how far
 * (0..1) the current moment lies between them. The sim ticks at a fixed rate while the screen
 * refreshes faster, so drawing between `previous` and `current` keeps movement smooth.
 */
export interface RenderFrame {
  previous: GameState
  current: GameState
  alpha: number
  /**
   * Per-player alpha overriding `alpha`: an online guest draws itself between its own predicted
   * ticks but its partner between two older snapshots, which are at different points in time.
   */
  playerAlpha?: Partial<Record<PlayerId, number>>
  /**
   * Alpha for customers, overriding `alpha` (an online guest draws them between two older
   * snapshots, like its partner).
   */
  customerAlpha?: number
  /**
   * The moment the customers and orders are drawn at, in ticks (fractional): the guest draws
   * them between two older snapshots. Missing means `alpha` of the way from `previous` to
   * `current`.
   */
  ordersTick?: number
  /**
   * The local player's focus, when the frame's source works it out itself (the online guest acts
   * on a newer state than the cans it draws). Missing means `findFocus` on `current`.
   */
  focus?: Focus | null
  /**
   * The host's own state the cans are drawn as of, if `current` isn't one: a guest's puts its own
   * player, as predicted, among older snapshots, so it never was at any one moment. Missing means
   * `current`.
   */
  hostState?: GameState
}

/** Anything that can hand the renderer a frame (local play, the host loop, the guest loop). */
export interface FrameSource {
  getFrame(): RenderFrame
}

/** A player as drawn this frame. Positions are in tiles. */
export interface PlayerView {
  id: PlayerId
  x: number
  y: number
  facingX: Axis
  facingY: Axis
  moving: boolean
}

/** Moves further than this (in tiles) between two ticks are drawn as a jump, not a glide. */
export const SNAP_DISTANCE_TILES = 1

/** Players from `frame.current`, placed between their previous and current positions. */
export function interpolatePlayers(frame: RenderFrame, config: Config = CONFIG): PlayerView[] {
  const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1))
  const scale = config.positionScale
  return frame.current.players.map((curr) => {
    const alpha = clamp(frame.playerAlpha?.[curr.id] ?? frame.alpha)
    const prev = frame.previous.players.find((p) => p.id === curr.id)
    let x = curr.x
    let y = curr.y
    if (prev && Math.hypot(curr.x - prev.x, curr.y - prev.y) <= SNAP_DISTANCE_TILES * scale) {
      x = prev.x + (curr.x - prev.x) * alpha
      y = prev.y + (curr.y - prev.y) * alpha
    }
    return {
      id: curr.id,
      x: x / scale,
      y: y / scale,
      facingX: curr.facingX,
      facingY: curr.facingY,
      moving: curr.moving,
    }
  })
}

/** A customer as drawn this frame. Positions are in tiles. */
export interface CustomerView {
  id: string
  look: number
  x: number
  y: number
  facingX: Axis
  facingY: Axis
  moving: boolean
  mood: CustomerMood
  /** Share of patience left, 0..1, for the meter. */
  patience: number
  /** Order number shown above them once they've ordered, else `null`. */
  orderNumber: number | null
  /**
   * How visible they are, 0..1: customers fade in as they walk in from outside the store (they
   * start a tile beyond the entrance), so they don't pop up out of nowhere.
   */
  opacity: number
}

/** Customers fully fade in this many tiles before reaching the store's edge from outside. */
export const CUSTOMER_FADE_TILES = 0.5

/** Customers from `frame.current`, placed between their previous and current positions. */
export function interpolateCustomers(frame: RenderFrame, config: Config = CONFIG): CustomerView[] {
  const raw = frame.customerAlpha ?? frame.alpha
  const alpha = Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 1))
  const scale = config.positionScale
  return frame.current.customers.map((curr) => {
    const prev = frame.previous.customers.find((c) => c.id === curr.id)
    let x = curr.x
    let y = curr.y
    if (prev && Math.hypot(curr.x - prev.x, curr.y - prev.y) <= SNAP_DISTANCE_TILES * scale) {
      x = prev.x + (curr.x - prev.x) * alpha
      y = prev.y + (curr.y - prev.y) * alpha
    }
    const { width, height } = frame.current.layout
    const tx = x / scale
    const ty = y / scale
    const outside = Math.max(0, -tx, -ty, tx - width, ty - height)
    return {
      id: curr.id,
      look: curr.look,
      x: tx,
      y: ty,
      facingX: curr.facingX,
      facingY: curr.facingY,
      moving: curr.moving,
      mood: customerMood(curr, config),
      patience: patienceShare(curr),
      orderNumber: curr.orderNumber,
      opacity: Math.min(1, Math.max(0, 1 - outside / CUSTOMER_FADE_TILES)),
    }
  })
}
