import type { PourId, Focus, GameState, PlayerId } from '@/src/sim'
import type { PlayerHud } from './hud'
import type { KeyboardInput } from './keyboard'
import type { PanelCommand } from './panels'
import type { SignalBoard, SignalRequest } from './signals'

/**
 * What the renderer draws each animation frame: the two latest states and how far (0..1) the
 * present lies between them. `playerAlpha` gives some players their own fraction: the guest draws
 * itself between its own predicted ticks, but its partner between two (older) snapshots.
 *
 * Must stay structurally identical to `RenderFrame` in `src/render/interpolate.ts`: session may
 * not import render, so the UI hands a game to the renderer as its `FrameSource` by shape.
 * `test/unit/frameTypes.test.ts` fails the type check if the two drift apart.
 */
export interface GameFrame {
  previous: GameState
  current: GameState
  alpha: number
  /** Per-player alpha overriding `alpha` (same 0..1 meaning). */
  playerAlpha?: Partial<Record<PlayerId, number>>
  /** Alpha for customers overriding `alpha` (the guest draws them between two snapshots). */
  customerAlpha?: number
  /**
   * The moment the customers and orders are drawn at, in ticks (fractional): the guest draws
   * them between two older snapshots. Missing means `alpha` of the way from `previous` to
   * `current`.
   */
  ordersTick?: number
  /**
   * The local player's focus, if the frame's source works it out itself. The guest draws cans as
   * of an older snapshot, but acts on the newest one, so the highlight must come from there.
   * Missing means `findFocus` on `current`.
   */
  focus?: Focus | null
  /**
   * The host's own state the cans are drawn as of, if `current` isn't one: a guest's puts its own
   * player, as predicted, among older snapshots, so it never was at any one moment. Missing means
   * `current`.
   */
  hostState?: GameState
}

/** A game one player plays in this browser: local test play, or either side of an online game. */
export interface PlayableGame {
  /** The player this browser controls. */
  readonly selfId: PlayerId
  getFrame(): GameFrame
  /**
   * The newest state this browser has: the sim's own on the host and in local play, the newest
   * snapshot (with the predicted self) on the guest. Unlike `getFrame()` it is never drawn from
   * older states, so sounds follow it (see `sounds.ts`).
   */
  latestState(): GameState
  /** The controlled player's HUD. The same object until something on it changes. */
  getHud(): PlayerHud
  /** Calls `listener` whenever `getHud()` changes; returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void
  /** A production panel's button (sheen picker, mixer panel): sent to the sim next tick. */
  sendPanel(command: PanelCommand): void
  /**
   * The mixer panel's canister held down (5.4: hold to pour), or `null` when let go: it pours each
   * tick until let go (at least one tick).
   */
  setPour(ingredient: PourId | null): void
  /** Closes the warehouse shelf picker (5.10) with nothing chosen. */
  closeSupplyPicker(): void
  /** Pings and quick messages, this player's and the partner's (see `signals.ts`). */
  readonly signals: SignalBoard
  /**
   * Pings something or sends a quick message: shown on this player's board at once and sent to
   * the partner, unless the rate limit refuses it (the board's note says so).
   */
  sendSignal(request: SignalRequest): void
  /**
   * The host's confirmation (before opening: start the countdown; from the results: go on to the
   * next day), once both players are ready. Returns why not, or `null`. Only the host's game and
   * local play have it; the guest's game doesn't.
   */
  confirmDay?(): string | null
}

/** One side of an online game. Created and started by the online lobby when the game starts. */
export interface NetGame extends PlayableGame {
  readonly role: 'host' | 'guest'
  /** Plug a keyboard tracker in here (and `null` back in when the screen goes away). */
  readonly input: KeyboardInput
  /** False once stopped (left, or the connection closed). */
  readonly running: boolean
  /** Stops the loop for good; the last frame stays readable. */
  stop(): void
}
