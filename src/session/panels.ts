import {
  CONFIG,
  dispenseProblem,
  findFocus,
  poursProblem,
  totalOunces,
  type Config,
  type DayStep,
  type GameState,
  type IngredientId,
  type PlayerId,
  type PlayerInput,
  type CartProduct,
  type MachineMove,
  type SheenId,
} from '@/src/sim'
import type { MixerPanelHud } from './hud'

/*
 * The production panels on this player's machine: the sheen picker and the mixer panel.
 *
 * The sheen picker is local only: Interact at the sheen supply (holding an empty can) opens it
 * instead of reaching the sim, and choosing a sheen sends one `interact` command with that sheen.
 * The mixer panel is open while the sim holds the player at the mixer (`Player.mixerLock`); the
 * pours entered in it stay here (in the UI) until Dispense sends them all in one command, so the
 * partner never sees them.
 *
 * Panel commands wait in a small queue and go to the sim one per tick, like key presses, through
 * the game loop's input (`next`).
 */

/** A button pressed in a production panel (or on an order ticket). */
export type PanelCommand =
  | { kind: 'chooseSheen'; sheen: SheenId }
  | { kind: 'mixerCancel' }
  | { kind: 'mixerEmpty' }
  | { kind: 'mixerDispense'; pours: IngredientId[] }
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
  /** The arrange grid: move or turn a bought machine (see `moveMachine` in the sim). */
  | { kind: 'moveMachine'; move: MachineMove }
  /** After hours, "End day": choose (or unchoose) to end day `day` early (`setEndDayVote`). */
  | { kind: 'endDay'; day: number; vote: boolean }

/** At most this many panel presses wait for the sim. */
const MAX_QUEUED_PANEL_COMMANDS = 3

/** How long a panel notice (e.g. a refused Dispense) stays on the HUD, in seconds. */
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
  /** Closes the sheen picker with nothing chosen. */
  closeSheenPicker(): void
  readonly sheenPickerOpen: boolean
  /** Forgets waiting panel commands (e.g. pressed while paused). */
  discard(): void
  /** Shows a short-lived message on this player's HUD (`PANEL_NOTICE_SECONDS`). */
  notify(message: string): void
  /** The message showing now, or `null`. */
  readonly notice: string | null
}

/** The sim input for a panel command (movement comes from the keys). */
export function panelCommandInput(command: PanelCommand): Omit<PlayerInput, 'moveX' | 'moveY'> {
  switch (command.kind) {
    case 'chooseSheen':
      return { action: 'interact', sheen: command.sheen }
    case 'mixerDispense':
      return { action: 'mixerDispense', pours: [...command.pours] }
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
    case 'moveMachine':
      return {
        action: 'moveMachine',
        machine: { ...command.move, step: { ...command.move.step } },
      }
    case 'endDay':
      return { action: 'endDay', endDay: { day: command.day, vote: command.vote } }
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
  let queue: PanelCommand[] = []
  let notice: string | null = null
  let noticeTicks = 0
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
  return {
    next(read, state) {
      if (notice !== null && --noticeTicks <= 0) {
        notice = null
        onChange()
      }
      const interactFocus = findFocus(state, selfId, config)
      const canChoose = interactFocus?.action === 'chooseSheen'
      // Nothing left to choose for (stock ran out, the can changed): the picker closes.
      if (pickerOpen && !canChoose) setPicker(false)
      // A claim ("mine") never swallows a key press: it waits for a tick without one.
      const keyPressed = (read.action ?? 'none') !== 'none'
      const noFocus = (c: PanelCommand | undefined) =>
        c?.kind === 'claimOrder' ||
        c?.kind === 'dayReady' ||
        c?.kind === 'reviewCan' ||
        c?.kind === 'cartChange' ||
        c?.kind === 'moveMachine' ||
        c?.kind === 'endDay'
      let command = noFocus(queue[0]) && keyPressed ? undefined : queue.shift()
      if (noFocus(command) && command) {
        // Holding interact (hammering) goes on while the claim is sent.
        const hold = read.hold ? { hold: true } : {}
        return { moveX: read.moveX, moveY: read.moveY, ...panelCommandInput(command), ...hold }
      }
      if (command?.kind === 'chooseSheen') {
        setPicker(false)
        // Only for the sheen supply's can: never an interact at whatever is in focus now.
        if (!canChoose) command = undefined
      }
      if (command) {
        if (command.kind === 'mixerDispense') {
          // The sim lets the player go either way; say why if nothing will be poured.
          const problem = dispenseProblem(state, selfId, command.pours, config)
          if (problem) notify(refusedDispenseNotice(problem))
        }
        return { moveX: read.moveX, moveY: read.moveY, ...panelCommandInput(command) }
      }
      if (read.action === 'interact' && canChoose && read.sheen === undefined) {
        setPicker(true)
        return { moveX: read.moveX, moveY: read.moveY, action: 'none' }
      }
      return read
    },
    send(command) {
      queue.push(command)
      if (queue.length > MAX_QUEUED_PANEL_COMMANDS) queue.shift()
    },
    closeSheenPicker() {
      setPicker(false)
    },
    get sheenPickerOpen() {
      return pickerOpen
    },
    discard() {
      queue = []
    },
    notify,
    get notice() {
      return notice
    },
  }
}

/** The HUD notice for a Dispense the sim refused. */
export function refusedDispenseNotice(reason: string): string {
  return `Nothing poured: ${reason}`
}

/** Ounces per ingredient in a list of pours. */
export function countPours(pours: readonly IngredientId[]): Partial<Record<IngredientId, number>> {
  const counts: Partial<Record<IngredientId, number>> = {}
  for (const id of pours) counts[id] = (counts[id] ?? 0) + 1
  return counts
}

/** Ounces still free in the can once the entered pours go in. */
export function ouncesLeft(
  panel: Readonly<MixerPanelHud>,
  pours: readonly IngredientId[],
  config: Config = CONFIG
): number {
  return Math.max(0, config.canSizeOunces - totalOunces(panel.ounces) - pours.length)
}

/**
 * Why another ounce of `ingredient` can't be entered (the can would overflow, not enough in
 * stock, locked), or `null` if it can. Uses the sim's own check, which runs again on Dispense.
 */
export function addPourProblem(
  panel: Readonly<MixerPanelHud>,
  pours: readonly IngredientId[],
  ingredient: IngredientId,
  config: Config = CONFIG
): string | null {
  return poursProblem(panel, [...pours, ingredient], config)
}

/** Why Dispense is off for these pours (the sim's own check), or `null` if it can go. */
export function dispensePanelProblem(
  panel: Readonly<MixerPanelHud>,
  pours: readonly IngredientId[],
  config: Config = CONFIG
): string | null {
  return poursProblem(panel, pours, config)
}
