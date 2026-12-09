import { emptyStock, startingStock } from './cans'
import { CONFIG, type Config } from './config'
import { advanceCustomers } from './customers'
import { advanceDay, newDay, productionOpen, setDayReady, setEndDayVote } from './days'
import { advanceDepartures, emptyStats, expireMoneyEvents } from './delivery'
import { advanceAutoLids, advanceHammering, advanceShakers } from './finishing'
import {
  applyAction,
  expireDisposalConfirms,
  findFocus,
  isKeyCommand,
  seenFocusMatches,
} from './interaction'
import { noClosingValue } from './ledger'
import { log } from './log'
import { applyMixerCommand, expireMixerLocks, holdPour, movementInput, pourAtPanel } from './mixer'
import { IDLE_INPUT, isPlayerPlacementFree, movePlayer, sanitizeInput } from './movement'
import { claimOrder, refreshOrderStatuses } from './orders'
import { changeCart, restockCart } from './purchasing'
import { moveMachine } from './arrange'
import { reviewCan } from './review'
import { createRng } from './rng'
import { advanceCollection, collectFromDesk } from './serving'
import { createStoreLayout } from './store'
import { withExpansions } from './expansions'
import { emptyFront, fillFront } from './restocking'
import { advanceTutorial, applyTutorialCommand, startTutorial } from './tutorial'
import type { GameState, Player, PlayerId, TickInputs } from './types'
import { earnDayUnlocks, startingUnlocks } from './unlocks'
import { noUpgrades, upgradedConfig } from './upgrades'

export const PLAYER_IDS: readonly PlayerId[] = ['p1', 'p2']

/** Centre of a tile, in position units. */
export function tileCenter(tile: number, config: Config = CONFIG): number {
  return tile * config.positionScale + Math.floor(config.positionScale / 2)
}

/**
 * A new game in the starting store (with its warehouse, 5.10) with both players at their spawn
 * tiles, behind the desk, the front's supplies full and the rest of the stock in the warehouse,
 * before opening on day `config.debug.startDay` (normally day 1), with the starting unlocks (and,
 * for a later dev start day, everything the progression rules unlock up to it, whatever the
 * totals; see `unlocks.ts`).
 */
export function createGame(seed: number, config: Config = CONFIG): GameState {
  // 5.10: the warehouse (and any other starting expansion) is part of the store from day 1.
  const layout = withExpansions(createStoreLayout(config.store), config.startingExpansions, config)
  const players: Player[] = PLAYER_IDS.map((id, index) => {
    const spawn = config.store.spawns[index]
    if (!spawn) throw new Error(`Store has no spawn tile for player ${id}`)
    return {
      id,
      x: tileCenter(spawn.x, config),
      y: tileCenter(spawn.y, config),
      facingX: 0,
      facingY: 1,
      moving: false,
      disposalConfirm: null,
      mixerLock: null,
      carrying: null,
    }
  })
  players.forEach((p, index) => {
    if (!isPlayerPlacementFree(layout, p, players.slice(0, index), config)) {
      throw new Error(
        `Spawn tile for player ${p.id} is blocked: the player would overlap a wall, station or the other player`
      )
    }
  })
  const unlocks = startingUnlocks(config)
  // The starting supplies: the front full (5.10), the rest in the warehouse.
  const supplies = fillFront(
    config.debug.startBroke ? emptyStock() : startingStock(config),
    emptyFront(),
    layout,
    unlocks,
    config
  )
  const game: GameState = {
    tick: 0,
    rng: createRng(seed),
    layout,
    players,
    cans: [],
    nextCanId: 1,
    stock: supplies.stock,
    front: supplies.front,
    unlocks,
    upgrades: noUpgrades(),
    customers: [],
    orders: [],
    nextCustomerId: 1,
    nextOrderNumber: 1,
    day: newDay(config.debug.startDay, seed),
    cash: config.debug.startBroke ? 0 : config.pricing.startingCash,
    creditOwed: 0,
    stats: emptyStats(),
    closing: noClosingValue(),
    moneyEvents: [],
    nextMoneyEventId: 1,
    tutorial: null,
  }
  return game.day.number > 1 ? earnDayUnlocks(game, config, true) : game
}

/**
 * A new tutorial (5.5, see `tutorial.ts`) for `players` (both online; only the player at the
 * keyboard solo): the starting store on day 1, open, with only the tutorial's paint unlocked.
 */
export function createTutorialGame(
  seed: number,
  players: readonly PlayerId[],
  config: Config = CONFIG
): GameState {
  return startTutorial(
    createGame(seed, { ...config, debug: { ...config.debug, startDay: 1 } }),
    players,
    config
  )
}

/**
 * Runs one fixed simulation step and returns the new state; the input state is not modified.
 * Every input is validated here (see `sanitizeInput`), so untrusted guest input can be passed
 * straight in; a player without input stands still and does nothing.
 *
 * Order within a tick:
 * 1. Each player's focus for the interact they pressed is found from the state as it was before
 *    the tick (what they saw). A command that carries the focus its player saw (`seenFocus`, sent by
 *    a networked guest) is dropped unless that still matches (see `seenFocusMatches`). Mixer
 *    panel commands have no focus: they act on the mixer the player is held at.
 * 2. Commands run one at a time in player order (p1, then p2), each re-checked against the state
 *    left by the one before, so two players can never take the same can.
 * 3. Players holding interact (`hold`) or pressing it with a lid to hammer in focus (as they
 *    saw it before the tick) hammer it, re-checked against the state the commands left; a can
 *    gets one tick of hammering per tick however many players hammer it. Holding does nothing
 *    else: putting a can down on the lid station (which lids it) takes a press, and hammering
 *    starts on the next tick the key is still held. Every other action needs a fresh press.
 *    Then each player at a mixer panel pours one tick: easing up while a canister's key
 *    (`pour`) is held, easing to a stop after it's let go (see `pourAtPanel`).
 * 4. Players move in array order, each seeing the others' latest positions. A player at the
 *    mixer panel (after the commands) stays put.
 * 5. Shakers that were already running shake one more tick.
 * 6. Customers: those whose paint is ready to hand over are sent to a collection spot at the
 *    desk (or back to their wait spot once it isn't, see `serving.ts`), patience runs down, taken
 *    orders are revealed, a due customer arrives, and every customer walks a step (around the
 *    players' new positions); those who have walked out are gone. Customers standing at their
 *    collection spot take the paint set out on the desk for them (`collectFromDesk`). Customers
 *    whose patience ran out give up and leave (their order is lost), and floating payment
 *    amounts that have had their time are dropped.
 * 7. Started disposals that can no longer be confirmed are dropped, and players whose mixer
 *    panel's can is gone are let go.
 * 8. Order items' to do / in progress statuses are brought up to date with the cans.
 *
 * 9. The day's clock runs (see `days.ts`): the countdown, open and after-hours timers count
 *    down and move the day on, and lights out ends once everyone has walked out.
 * 10. In a tutorial, its step and script move on (see `advanceTutorial`).
 *
 * A `claimOrder` command (a ticket's "mine" button) runs with the other commands in step 2, as
 * do deliveries to customers (interact on a customer, paid at once), `dayReady` marks,
 * round-end review marks (`reviewCan`, at the results only; see `review.ts`) and shopping cart
 * changes (`cartChange`, and `restock`, before opening and at the results; see `purchasing.ts`), and so do
 * machine moves (`moveMachine`, at the same times; see `arrange.ts`) and end-day votes (`endDay`,
 * after hours; see `days.ts`), and tutorial commands (`tutorial`: the color book opened, or a
 * skip; see `tutorial.ts`).
 *
 * Outside working hours (before opening, lights out, results; see `productionOpen`) nobody can
 * work: key, mixer panel and claim commands are refused (players have no focus then), nobody
 * hammers, mixers don't pour and shakers don't run.
 * Players can still walk and mark themselves ready.
 *
 * Every rule runs with the config as the store's upgrades make it (6.9, `upgradedConfig`), from
 * the upgrades owned when the tick starts.
 */
export function tick(state: GameState, inputs: TickInputs, base: Config = CONFIG): GameState {
  // 6.9: the rules run with the numbers the store's upgrades give (see `upgrades.ts`).
  const config = upgradedConfig(base, state.upgrades)
  // Anything other than a plain object (null, an array, a primitive) counts as no input.
  const valid = typeof inputs === 'object' && inputs !== null && !Array.isArray(inputs)
  const playerInputs = state.players.map(({ id }) =>
    valid && Object.hasOwn(inputs, id) ? sanitizeInput(inputs[id], config) : IDLE_INPUT
  )
  const focuses = state.players.map(({ id }, index) => {
    const action = playerInputs[index].action ?? 'none'
    return isKeyCommand(action) ? findFocus(state, id, config) : null
  })

  // What a held (or pressed) interact would hammer, as each player saw it before the tick. A
  // press whose seen focus no longer matches is refused below, so it doesn't hammer either.
  const hammering = state.players.map(({ id }, index) => {
    const input = playerInputs[index]
    const pressed =
      input.action === 'interact' &&
      (input.seenFocus === undefined || seenFocusMatches(input.seenFocus, focuses[index]))
    const pressing = input.hold === true || pressed
    const focus = pressing ? findFocus(state, id, config) : null
    return { playerId: id, focus: focus?.action === 'hammer' ? focus : null }
  })

  const working = productionOpen(state)
  let next = state
  state.players.forEach(({ id }, index) => {
    const input = playerInputs[index]
    let action = input.action ?? 'none'
    if (action === 'none') return
    if (action === 'dayReady') {
      // Only a mark made for this step counts (see `setDayReady`).
      if (input.readyFor) next = setDayReady(next, id, input.ready === true, input.readyFor)
      return
    }
    if (action === 'reviewCan') {
      if (!input.review) return
      const reviewed = reviewCan(next, id, input.review, config)
      if (reviewed.ok) next = reviewed.value
      else log.debug('Command rejected', { playerId: id, action, reason: reviewed.reason })
      return
    }
    if (action === 'cartChange') {
      if (!input.cart) return
      const changed = changeCart(next, id, input.cart, config)
      if (changed.ok) next = changed.value
      else log.debug('Command rejected', { playerId: id, action, reason: changed.reason })
      return
    }
    if (action === 'restock') {
      if (!input.restock) return
      const restocked = restockCart(next, id, input.restock, config)
      if (restocked.ok) next = restocked.value
      else log.debug('Command rejected', { playerId: id, action, reason: restocked.reason })
      return
    }
    if (action === 'moveMachine') {
      if (!input.machine) return
      const moved = moveMachine(next, id, input.machine, config)
      if (moved.ok) next = moved.value
      else log.debug('Command rejected', { playerId: id, action, reason: moved.reason })
      return
    }
    if (action === 'endDay') {
      if (input.endDay) next = setEndDayVote(next, id, input.endDay.vote, input.endDay.day)
      return
    }
    if (action === 'tutorial') {
      if (input.tutorial) next = applyTutorialCommand(next, id, input.tutorial, config)
      return
    }
    if (!working) {
      log.debug('Command rejected', { playerId: id, action, reason: 'store closed' })
      return
    }
    if (action === 'claimOrder') {
      if (!input.claim) return
      const claimed = claimOrder(next, id, input.claim.orderNumber, input.claim.mine)
      if (claimed.ok) next = claimed.value
      else log.debug('Command rejected', { playerId: id, action, reason: claimed.reason })
      return
    }
    if (!isKeyCommand(action)) {
      next = applyMixerCommand(next, id, input, config)
      return
    }
    if (input.seenFocus !== undefined && !seenFocusMatches(input.seenFocus, focuses[index])) {
      log.debug('Command rejected', { playerId: id, action, reason: 'focus changed' })
      action = 'none'
    }
    next = applyAction(next, id, action, focuses[index], config, {
      sheen: input.sheen,
      supply: input.supply,
    })
  })

  if (working) next = advanceHammering(next, hammering, config)
  // Held canister keys pour (5.4), after the commands: a panel just closed pours nothing. The
  // flow eases up and down (5.11); it stops dead when production stops, and waits for a player's
  // next input when none came this tick.
  state.players.forEach(({ id }, index) => {
    const input = playerInputs[index]
    next =
      !working || input.missing
        ? holdPour(next, id, !working)
        : pourAtPanel(next, id, input.pour ?? null, config)
  })

  let players = next.players
  state.players.forEach(({ id }, index) => {
    const self = players.find((p) => p.id === id)
    if (!self) return
    const move = movementInput(self, playerInputs[index])
    const moved = movePlayer(next.layout, players, id, move, config)
    players = players.map((p) => (p.id === id ? moved : p))
  })
  const stepped: GameState = { ...next, tick: state.tick + 1, players }
  const moved = working
    ? advanceAutoLids(state, advanceShakers(state, stepped, config), config)
    : stepped
  const visited = expireMoneyEvents(
    advanceDepartures(
      collectFromDesk(advanceCustomers(advanceCollection(moved, config), config), config)
    ),
    config
  )
  const settled = expireMixerLocks(expireDisposalConfirms(visited, config))
  return advanceTutorial(advanceDay(refreshOrderStatuses(settled, config), config), config)
}
