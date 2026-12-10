import { useCallback } from 'react'
import {
  selectArrangeOptions,
  type HostGame,
  type NetGame,
  type PlayableGame,
  type SignalRequest,
} from '@/src/session'
import {
  CONFIG,
  type Config,
  type DayStep,
  type MachineMove,
  type ProductId,
  type QuickMessageId,
  type TutorialCommand,
} from '@/src/sim'
import type { CartChangeHandler } from './ShopView'

/*
 * What the game screens (local play and online) share: the HUD's commands to the game, and the
 * debug buttons' switches.
 */

/** The debug restock button: in `vite dev`, or with `CONFIG.debug.restock`. */
export const SHOW_RESTOCK = import.meta.env.DEV || CONFIG.debug.restock
/** The debug "Spawn customer" button: in `vite dev`, or with `CONFIG.debug.spawnCustomer`. */
export const SHOW_SPAWN_CUSTOMER = import.meta.env.DEV || CONFIG.debug.spawnCustomer

/** The host's game (it runs the sim, so it has the debug buttons). */
export function isHostGame(game: NetGame): game is HostGame {
  return game.role === 'host'
}

/**
 * The HUD's commands, sent to the game as panel commands and signals: claiming an order, the
 * day's steps (ready, reviewing cans, the cart, restocking, arranging machines, ending the day),
 * the tutorial's buttons, and pings and quick messages. `config` is the game's (for the arrange
 * options).
 */
export function useGameHandlers(game: PlayableGame, config: Config = CONFIG) {
  const claim = useCallback(
    (orderNumber: number, mine: boolean) =>
      game.sendPanel({ kind: 'claimOrder', orderNumber, mine }),
    [game]
  )
  const readyForDay = useCallback(
    (ready: boolean, readyFor: DayStep) => game.sendPanel({ kind: 'dayReady', ready, readyFor }),
    [game]
  )
  const reviewCan = useCallback(
    (canId: string, keep: boolean, day: number) =>
      game.sendPanel({ kind: 'reviewCan', canId, keep, day }),
    [game]
  )
  const changeCart = useCallback<CartChangeHandler>(
    (step, product, pack, delta) =>
      game.sendPanel({ kind: 'cartChange', step, product, pack, delta }),
    [game]
  )
  const restock = useCallback((step: DayStep) => game.sendPanel({ kind: 'restock', step }), [game])
  const arrangeOptions = useCallback(
    (stationId: string) => selectArrangeOptions(game.latestState(), stationId, config),
    [game, config]
  )
  const moveMachine = useCallback(
    (move: MachineMove) => game.sendPanel({ kind: 'moveMachine', move }),
    [game]
  )
  const voteEndDay = useCallback(
    (day: number, vote: boolean) => game.sendPanel({ kind: 'endDay', day, vote }),
    [game]
  )
  const tutorialCommand = useCallback(
    (command: TutorialCommand) => game.sendPanel({ kind: 'tutorial', command }),
    [game]
  )
  const signal = useCallback((request: SignalRequest) => game.sendSignal(request), [game])
  const ping = useCallback(() => signal({ kind: 'ping' }), [signal])
  const pingOrder = useCallback(
    (orderNumber: number) => signal({ kind: 'pingOrder', orderNumber }),
    [signal]
  )
  const pingShortage = useCallback(
    (product: ProductId) => signal({ kind: 'pingShortage', product }),
    [signal]
  )
  const sendMessage = useCallback(
    (message: QuickMessageId) => signal({ kind: 'message', message }),
    [signal]
  )
  return {
    claim,
    readyForDay,
    reviewCan,
    changeCart,
    restock,
    arrangeOptions,
    moveMachine,
    voteEndDay,
    tutorialCommand,
    ping,
    pingOrder,
    pingShortage,
    sendMessage,
  }
}

/** The commands `useGameHandlers` gives. */
export type GameHandlers = ReturnType<typeof useGameHandlers>
