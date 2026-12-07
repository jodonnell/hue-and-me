import {
  CONFIG,
  type Axis,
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
   * The local player's focus, when the frame's source works it out itself (the online guest acts
   * on a newer state than the cans it draws). Missing means `findFocus` on `current`.
   */
  focus?: Focus | null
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
