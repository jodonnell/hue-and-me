import {
  CONFIG,
  findFocus,
  moveMachine,
  pourProblem,
  stationLabel,
  type Config,
  type DayStep,
  type GameState,
  type IngredientId,
  type PlayerId,
  type PlayerInput,
  type CartProduct,
  type MachineMove,
  type ProductId,
  type SheenId,
  type TutorialCommand,
} from '@/src/sim'
import type { MixerPanelHud, MoveRefusal } from './hud'

/*
 * The production panels on this player's machine: the sheen picker and the mixer panel.
 *
 * The sheen picker is local only (and so is the warehouse shelves' picker, 5.10: Interact at the
 * sheen cases or the cartridge rack asks which case or cartridge, then sends `interact` with it):
 * Interact at the sheen supply (holding an empty can) opens it instead of reaching the sim, and
 * choosing a sheen sends one `interact` command with that sheen.
 * The mixer panel is open while the sim holds the player at the mixer (`Player.mixerLock`).
 * Holding a canister's key (or the mouse on it) pours (5.4): the panel tells this module which
 * canister is held (`setPour`), and every tick it stays held the game loop's input carries it
 * (`PlayerInput.pour`), like a held movement key; a press shorter than a tick still pours one
 * tick. Letting go, or the panel closing, stops it.
 *
 * Panel commands wait in a small queue and go to the sim one per tick, like key presses, through
 * the game loop's input (`next`).
 *
 * A station move from the arrange plan (6.8) is waited for: from the press until the game loop
 * says the sim made or refused it (`settleMove`: at once for the host and local play, at the
 * snapshot that acknowledges it for a guest), `moveWaiting` holds the plan back, so the next move
 * is checked against the layout this one makes. A refused one says why (`moveRefusal`, and the
 * HUD's notice).
 */

/** A button pressed in a production panel (or on an order ticket). */
export type PanelCommand =
  | { kind: 'chooseSheen'; sheen: SheenId }
  /** The warehouse shelf's picker (5.10): take a case of this sheen, or this cartridge. */
  | { kind: 'takeSupply'; supply: ProductId }
  | { kind: 'mixerCancel' }
  | { kind: 'mixerEmpty' }
  /** "Take the can": close the panel and take its can out of the mixer. */
  | { kind: 'mixerTake' }
  /** A ticket's "mine" button: claim the order, or drop the claim. */
  | { kind: 'claimOrder'; orderNumber: number; mine: boolean }
  /**
   * The day panel's Ready button: ready (or not) to open, or to go on to the next day, for the
   * step the panel showed (`readyFor`, see `dayStep`), so a late press can't count for the next.
   */
  | { kind: 'dayReady'; ready: boolean; readyFor: DayStep }
  /** The results' review: keep a can or throw it away (see `reviewCan` in the sim). */
  | { kind: 'reviewCan'; day: number; canId: string; keep: boolean }
  /** The shop: add packages to the shared cart or take them out (see `changeCart` in the sim). */
  | { kind: 'cartChange'; step: DayStep; product: CartProduct; pack: number; delta: number }
  /** The shop's "Restock": top the shared cart up for the day it buys for (`restockCart`). */
  | { kind: 'restock'; step: DayStep }
  /** The arrange plan: move or turn a station (see `moveMachine` in the sim). */
  | { kind: 'moveMachine'; move: MachineMove }
  /** After hours, "End day": choose (or unchoose) to end day `day` early (`setEndDayVote`). */
  | { kind: 'endDay'; day: number; vote: boolean }
  /** The tutorial: this player opened the color book, or skips a step or the whole tutorial. */
  | { kind: 'tutorial'; command: TutorialCommand }

/** At most this many panel presses wait for the sim. */
const MAX_QUEUED_PANEL_COMMANDS = 3

/** How long a panel notice stays on the HUD, in seconds. */
export const PANEL_NOTICE_SECONDS = 3

export interface ProductionPanels {
  /**
   * This tick's input for the sim from the keyboard's: a waiting panel command replaces the key
   * command, and Interact on the sheen supply's `chooseSheen` opens the picker instead. `state`
   * is what the player sees (their focus is worked out from it).
   */
  next(read: PlayerInput, state: GameState): PlayerInput
  /** Queues a panel button's command for the next tick. */
  send(command: PanelCommand): void
  /**
   * The canister held down at the mixer panel (`null`: none): it pours every tick until set back
   * to `null`, and at least one tick however short the press.
   */
  setPour(ingredient: IngredientId | null): void
  /** The canister held down now, or `null`. */
  readonly pouring: IngredientId | null
  /** Closes the sheen picker with nothing chosen. */
  closeSheenPicker(): void
  readonly sheenPickerOpen: boolean
  /** Closes the warehouse shelf's picker (5.10) with nothing chosen. */
  closeSupplyPicker(): void
  /** The warehouse shelf whose picker is open (5.10), or `null`. */
  readonly supplyPickerFor: string | null
  /** Forgets waiting panel commands (e.g. pressed while paused). */
  discard(): void
  /** Shows a short-lived message on this player's HUD (`PANEL_NOTICE_SECONDS`). */
  notify(message: string): void
  /** The message showing now, or `null`. */
  readonly notice: string | null
  /** A station move of this player's is queued or on its way to the sim (see the top). */
  readonly moveWaiting: boolean
  /** This player's latest station move the sim refused, or `null`. */
  readonly moveRefusal: MoveRefusal | null
  /**
   * The sim has had a station move this player sent (`next` gave it out): made, or refused if
   * the station isn't where it was sent in `after` (the state the game loop has once the sim had
   * it), and then it says why the move is refused there.
   */
  settleMove(move: MachineMove, after: GameState): void
}

/** The sim input for a panel command (movement comes from the keys). */
export function panelCommandInput(command: PanelCommand): Omit<PlayerInput, 'moveX' | 'moveY'> {
  switch (command.kind) {
    case 'chooseSheen':
      return { action: 'interact', sheen: command.sheen }
    case 'takeSupply':
      return { action: 'interact', supply: command.supply }
    case 'dayReady':
      return { action: 'dayReady', ready: command.ready, readyFor: { ...command.readyFor } }
    case 'reviewCan':
      return {
        action: 'reviewCan',
        review: { day: command.day, canId: command.canId, keep: command.keep },
      }
    case 'cartChange':
      return {
        action: 'cartChange',
        cart: {
          step: { ...command.step },
          product: command.product,
          pack: command.pack,
          delta: command.delta,
        },
      }
    case 'restock':
      return { action: 'restock', restock: { ...command.step } }
    case 'moveMachine':
      return {
        action: 'moveMachine',
        machine: { ...command.move, step: { ...command.move.step } },
      }
    case 'endDay':
      return { action: 'endDay', endDay: { day: command.day, vote: command.vote } }
    case 'tutorial':
      return { action: 'tutorial', tutorial: { ...command.command } }
    case 'claimOrder':
      return {
        action: 'claimOrder',
        claim: { orderNumber: command.orderNumber, mine: command.mine },
      }
    default:
      return { action: command.kind }
  }
}

/** Panel state for one player; `onChange` runs when the picker opens or closes. */
export function createProductionPanels({
  selfId,
  config = CONFIG,
  onChange,
}: {
  selfId: PlayerId
  config?: Config
  onChange: () => void
}): ProductionPanels {
  let pickerOpen = false
  let supplyPicker: string | null = null
  let pouring: IngredientId | null = null
  /** A canister pressed since the last tick (a tap shorter than a tick still pours once). */
  let tapped: IngredientId | null = null
  let queue: PanelCommand[] = []
  let notice: string | null = null
  let noticeTicks = 0
  /** Station moves given out by `next` and not yet settled. */
  let movesOut = 0
  let moveRefusal: MoveRefusal | null = null
  let refusals = 0
  const notify = (message: string) => {
    notice = message
    noticeTicks = Math.max(1, Math.round(PANEL_NOTICE_SECONDS * config.tickRate))
    onChange()
  }
  const setPicker = (open: boolean) => {
    if (open === pickerOpen) return
    pickerOpen = open
    onChange()
  }
  const setSupplyPicker = (stationId: string | null) => {
    if (stationId === supplyPicker) return
    supplyPicker = stationId
    onChange()
  }
  /** `input` with this tick's held canister, if the player is at the mixer panel. */
  const withPour = (input: PlayerInput, state: GameState): PlayerInput => {
    const atPanel = state.players.some((p) => p.id === selfId && p.mixerLock !== null)
    const pour = pouring ?? tapped
    tapped = null
    if (!atPanel) {
      // The panel closed (taken, cancelled, the day ended): the key no longer pours.
      pouring = null
      return input
    }
    return pour ? { ...input, pour } : input
  }
  return {
    next(read, state) {
      return withPour(nextInput(read, state), state)
    },
    send(command) {
      queue.push(command)
      if (queue.length > MAX_QUEUED_PANEL_COMMANDS) queue.shift()
      if (command.kind === 'moveMachine') onChange()
    },
    setPour(ingredient) {
      if (ingredient !== null) tapped = ingredient
      pouring = ingredient
    },
    get pouring() {
      return pouring
    },
    closeSheenPicker() {
      setPicker(false)
    },
    get sheenPickerOpen() {
      return pickerOpen
    },
    closeSupplyPicker() {
      setSupplyPicker(null)
    },
    get supplyPickerFor() {
      return supplyPicker
    },
    discard() {
      const moving = queue.some((c) => c.kind === 'moveMachine')
      queue = []
      pouring = null
      tapped = null
      if (moving) onChange()
    },
    notify,
    get notice() {
      return notice
    },
    get moveWaiting() {
      return movesOut > 0 || queue.some((c) => c.kind === 'moveMachine')
    },
    get moveRefusal() {
      return moveRefusal
    },
    settleMove(move, after) {
      movesOut = Math.max(0, movesOut - 1)
      const now = after.layout.stations.find((s) => s.id === move.stationId)
      if (now && now.x === move.x && now.y === move.y && now.facing === move.facing) {
        onChange()
        return
      }
      const tried = moveMachine(after, selfId, move, config)
      const name = now ? stationLabel(now, config) : 'that'
      // Allowed now (whatever stood in its way has gone): it just wasn't made.
      const text = tried.ok
        ? `${name.charAt(0).toUpperCase()}${name.slice(1)} wasn't moved; try again.`
        : `Couldn't move ${name}: ${tried.reason.charAt(0).toLowerCase()}${tried.reason.slice(1)}`
      moveRefusal = {
        id: ++refusals,
        stationId: move.stationId,
        x: move.x,
        y: move.y,
        facing: move.facing,
        text,
      }
      notify(text)
    },
  }

  function nextInput(read: PlayerInput, state: GameState): PlayerInput {
    if (notice !== null && --noticeTicks <= 0) {
      notice = null
      onChange()
    }
    const interactFocus = findFocus(state, selfId, config)
    const canChoose = interactFocus?.action === 'chooseSheen'
    // Nothing left to choose for (stock ran out, the can changed): the picker closes.
    if (pickerOpen && !canChoose) setPicker(false)
    // A warehouse shelf's picker (5.10) closes once its shelf is out of focus (or out of stock).
    const canTake = interactFocus?.action === 'takeSupply' ? interactFocus.stationId : null
    if (supplyPicker !== null && canTake !== supplyPicker) setSupplyPicker(null)
    // A claim ("mine") never swallows a key press: it waits for a tick without one.
    const keyPressed = (read.action ?? 'none') !== 'none'
    const noFocus = (c: PanelCommand | undefined) =>
      c?.kind === 'claimOrder' ||
      c?.kind === 'dayReady' ||
      c?.kind === 'reviewCan' ||
      c?.kind === 'cartChange' ||
      c?.kind === 'restock' ||
      c?.kind === 'moveMachine' ||
      c?.kind === 'endDay' ||
      c?.kind === 'tutorial'
    let command = noFocus(queue[0]) && keyPressed ? undefined : queue.shift()
    if (noFocus(command) && command) {
      if (command.kind === 'moveMachine') movesOut++
      // Holding interact (hammering) goes on while the claim is sent.
      const hold = read.hold ? { hold: true } : {}
      return { moveX: read.moveX, moveY: read.moveY, ...panelCommandInput(command), ...hold }
    }
    if (command?.kind === 'chooseSheen') {
      setPicker(false)
      // Only for the sheen supply's can: never an interact at whatever is in focus now.
      if (!canChoose) command = undefined
    }
    if (command?.kind === 'takeSupply') {
      setSupplyPicker(null)
      // Only at the warehouse shelf the picker was for.
      if (canTake === null) command = undefined
    }
    if (command) {
      return { moveX: read.moveX, moveY: read.moveY, ...panelCommandInput(command) }
    }
    if (read.action === 'interact' && canChoose && read.sheen === undefined) {
      setPicker(true)
      return { moveX: read.moveX, moveY: read.moveY, action: 'none' }
    }
    // The sheen cases and the cartridge rack ask which (5.10); the can cases hold one thing.
    const pickAt = canTake && state.layout.stations.find((s) => s.id === canTake)
    if (
      read.action === 'interact' &&
      pickAt &&
      pickAt.type !== 'canCases' &&
      read.supply === undefined
    ) {
      setSupplyPicker(pickAt.id)
      return { moveX: read.moveX, moveY: read.moveY, action: 'none' }
    }
    return read
  }
}

/**
 * Why holding `ingredient`'s canister would pour nothing now (the sim's own check), or `null` if
 * it would pour.
 */
export function canisterProblem(
  panel: Readonly<MixerPanelHud>,
  ingredient: IngredientId,
  config: Config = CONFIG
): string | null {
  return pourProblem(panel, ingredient, config)
}
