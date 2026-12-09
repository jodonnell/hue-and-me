import { canId, finishedCanContents } from './cans'
import { CONFIG, secondsToTicks, type Config } from './config'
import { spawnCustomer } from './customers'
import { openStore } from './days'
import { log } from './log'
import { releaseAllMixerLocks } from './mixer'
import { INGREDIENT_IDS, matchMix, recipeUnits } from './paint'
import type {
  Can,
  CanState,
  GameState,
  PlayerId,
  Stock,
  TutorialCommand,
  TutorialCustomer,
  TutorialMilestone,
  TutorialState,
  TutorialStepId,
} from './types'

/*
 * The scripted cooperative tutorial (5.5, the Tutorial spec): a game of its own, never saved, so
 * it can't touch a campaign's cash, stock or unlocks. It runs the normal game rules on a store
 * that's open with the clock stopped: only White in two sheens is unlocked, customers come only
 * when the script brings them (each orders exactly what the script says) and never run out of
 * patience.
 *
 * It's host-authoritative state like everything else (`GameState.tutorial`), so both screens show
 * the same step. Each step waits for something the sim can see (a milestone, noted once and kept,
 * so doing a step early counts when the tutorial gets there), except the color book, which is
 * local UI: opening it sends a `tutorial` command. Two steps are for "each of you" (walking, the
 * color book) and wait for every player taking part; the rest are shared, and whoever does them
 * moves the tutorial on. Either player can skip a step or the whole tutorial.
 *
 * The steps: walk; take the first customer's order (White, Matte); open the color book; take an
 * empty can to the base station and pour its base (8.5: water and resin to their marks, and the
 * scoops of matting powder for Matte), and put it in the shaker; take the mixed base out after its
 * short shake; pour White to the line; lid and hammer; shake; set it on the counter (or hand it
 * over); put a leftover can on the shelf; buy something in the shop (the store closes for it, as
 * before a day, and opens again when the host confirms); fetch a case of empty cans from the
 * warehouse for the short can supply, a bag of matting powder for the low powder hopper (8.5), and
 * a Yellow cartridge for the mixer (5.10); then a customer who wants Butter Up, which mixes White
 * and Yellow.
 */

/** The steps in order (`done` comes after the last). */
export const TUTORIAL_STEPS: readonly Exclude<TutorialStepId, 'done'>[] = [
  'move',
  'takeOrder',
  'colorBook',
  'base',
  'baseShake',
  'pour',
  'lid',
  'shake',
  'deliver',
  'storage',
  'shop',
  'case',
  'bag',
  'cartridge',
  'mixing',
]

const STEP_IDS: readonly TutorialStepId[] = [...TUTORIAL_STEPS, 'done']

/** Steps every player taking part must do themselves; any other step, either player does. */
const EACH_STEPS: readonly TutorialStepId[] = ['move', 'colorBook']

/** Whether `step` waits for every player ("each of you") rather than either. */
export function tutorialStepForEach(step: TutorialStepId): boolean {
  return EACH_STEPS.includes(step)
}

/** What each step waits for, if it's a milestone. */
const STEP_MILESTONES: Partial<Record<TutorialStepId, TutorialMilestone>> = {
  takeOrder: 'ordered',
  base: 'based',
  baseShake: 'sheen',
  pour: 'poured',
  lid: 'sealed',
  shake: 'shaken',
  deliver: 'served',
  storage: 'shelved',
  shop: 'bought',
  case: 'restocked',
  bag: 'powder',
  cartridge: 'cartridge',
  mixing: 'mixed',
}

const MILESTONES: readonly TutorialMilestone[] = [
  'ordered',
  'based',
  'sheen',
  'poured',
  'sealed',
  'shaken',
  'served',
  'shelved',
  'bought',
  'restocked',
  'powder',
  'cartridge',
  'mixed',
]

/** The step's number, 0 for the first (`done` is one past the last). */
export function tutorialStepIndex(step: TutorialStepId): number {
  return STEP_IDS.indexOf(step)
}

/** A step id from untrusted input, or `null`. */
export function toTutorialStep(value: unknown): TutorialStepId | null {
  return STEP_IDS.find((s) => s === value) ?? null
}

/** A milestone from untrusted input, or `null`. */
export function toTutorialMilestone(value: unknown): TutorialMilestone | null {
  return MILESTONES.find((m) => m === value) ?? null
}

/** A tutorial command from untrusted input, or `null` if malformed. */
export function toTutorialCommand(value: unknown): TutorialCommand | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const kind = Object.hasOwn(record, 'kind') ? record.kind : undefined
  const step = toTutorialStep(Object.hasOwn(record, 'step') ? record.step : undefined)
  if (kind !== 'book' && kind !== 'skip' && kind !== 'skipAll') return null
  return step ? { kind, step } : null
}

/** Ticks each player walks for the move step. */
export function tutorialMoveTicks(config: Config = CONFIG): number {
  return Math.max(1, secondsToTicks(config.tutorial.moveSeconds, config))
}

/**
 * Turns a new game (see `createGame`) into the tutorial for `players` (both online; only the
 * player at the keyboard solo): only the tutorial's White and sheens unlocked, the store open
 * with no customers due, at the first step.
 */
export function startTutorial(
  game: GameState,
  players: readonly PlayerId[],
  config: Config = CONFIG
): GameState {
  const taking = game.players.map((p) => p.id).filter((id) => players.includes(id))
  const tutorial: TutorialState = {
    step: 'move',
    stepTick: game.tick,
    players: taking,
    moveTicks: taking.map(() => 0),
    booked: [],
    reached: [],
    skipped: [],
    skippedAll: false,
    customers: [],
    leftoverPlaced: false,
  }
  const t = config.tutorial
  const unlocks = {
    ...game.unlocks,
    ingredients: INGREDIENT_IDS.filter((id) => t.ingredients.includes(id)),
    sheens: config.sheens.map((s) => s.id).filter((id) => t.sheens.includes(id)),
    colors: config.colors.map((c) => c.code).filter((code) => t.colors.includes(code)),
    orderSize: 1,
  }
  // 5.10: a short can supply (the case step refills it), and only White in the mixer's canisters
  // (the cartridge step fetches Yellow); the rest stays in the warehouse.
  const back: Stock = { ...game.stock, ounces: { ...game.stock.ounces } }
  const cans = Math.min(game.front.emptyCans, t.frontCans)
  back.emptyCans += game.front.emptyCans - cans
  const canisters = game.front.canisters.map((c) => {
    const ounces = { ...c.ounces }
    for (const id of INGREDIENT_IDS) {
      if (unlocks.ingredients.includes(id)) continue
      back.ounces[id] += ounces[id]
      ounces[id] = 0
    }
    return { stationId: c.stationId, ounces }
  })
  // 8.5: and a powder hopper short of full (`tutorial.frontPowder`, the bag step tops it up).
  const powder = Math.min(game.front.powder, t.frontPowder)
  back.powder += game.front.powder - powder
  const front = { ...game.front, emptyCans: cans, canisters, powder }
  log.info('Tutorial started', { players: taking.length })
  return openStore({ ...game, unlocks, tutorial, stock: back, front }, config)
}

/** How far along production a can is (empty 0 … finished 6). */
const CAN_PROGRESS: Record<CanState, number> = {
  empty: 0,
  base: 0,
  baseShaking: 0,
  baseMixed: 0,
  mixing: 1,
  looseLid: 2,
  hammering: 3,
  sealed: 4,
  shaking: 5,
  finished: 6,
  ready: 6,
  stored: 6,
}

function stationType(state: GameState, stationId: string) {
  return state.layout.stations.find((s) => s.id === stationId)?.type
}

function inMixer(state: GameState, can: Readonly<Can>): boolean {
  return can.location.kind === 'slot' && stationType(state, can.location.stationId) === 'mixer'
}

/** Whether the scripted customer at `index` has left happy (served). */
function customerServed(state: GameState, tutorial: TutorialState, index: number): boolean {
  const scripted = tutorial.customers[index]
  if (!scripted) return false
  const customer = state.customers.find((c) => c.id === scripted.customerId)
  return customer?.phase === 'leaving' && customer.exit === 'happy'
}

/** Whether the scripted customer at `index` has given their order. */
function customerOrdered(state: GameState, tutorial: TutorialState, index: number): boolean {
  const scripted = tutorial.customers[index]
  if (!scripted) return false
  const customer = state.customers.find((c) => c.id === scripted.customerId)
  return customer !== undefined && customer.orderNumber !== null
}

function purchases(state: GameState): number {
  const s = state.stats
  return (
    s.spentOnCans + s.spentOnBase + s.spentOnIngredients + s.spentOnStorage + s.spentOnEquipment
  )
}

/** Whether `milestone` shows in `state` now. */
function milestoneShows(
  state: GameState,
  tutorial: TutorialState,
  milestone: TutorialMilestone,
  config: Config
): boolean {
  const sold = state.stats.cansSold > 0
  switch (milestone) {
    case 'ordered':
      return customerOrdered(state, tutorial, 0) || customerServed(state, tutorial, 0)
    case 'based':
      // 8.5: a base poured and in the shaker (or further on).
      return (
        sold ||
        state.cans.some(
          (c) => c.state === 'baseShaking' || c.sheen !== null || CAN_PROGRESS[c.state] > 0
        )
      )
    case 'sheen':
      return state.cans.some((c) => c.sheen !== null) || sold
    case 'poured':
      return (
        sold ||
        state.cans.some(
          (c) =>
            CAN_PROGRESS[c.state] >= CAN_PROGRESS.looseLid ||
            (c.state === 'mixing' &&
              !inMixer(state, c) &&
              // 7.2: the tutorial's customers ask for full cans.
              matchMix(c, config, [recipeUnits(config)]).kind === 'color')
        )
      )
    case 'sealed':
      return sold || state.cans.some((c) => CAN_PROGRESS[c.state] >= CAN_PROGRESS.sealed)
    case 'shaken':
      return sold || state.cans.some((c) => CAN_PROGRESS[c.state] >= CAN_PROGRESS.finished)
    case 'served':
      return customerServed(state, tutorial, 0)
    case 'shelved':
      return state.cans.some(
        (c) => c.location.kind === 'slot' && stationType(state, c.location.stationId) === 'shelf'
      )
    case 'bought':
      return purchases(state) > 0
    case 'restocked':
      // The can supply starts short (`tutorial.frontCans`), so a full one was refilled.
      return state.front.emptyCans >= config.front.emptyCans
    case 'powder':
      // The hopper starts low (`tutorial.frontPowder`), so a full one was topped up.
      return state.front.powder >= config.front.powderScoops
    case 'cartridge':
      return state.front.canisters.some((c) => c.ounces[config.tutorial.mixIngredient] > 0)
    case 'mixed':
      return customerServed(state, tutorial, 1)
  }
}

/** Whether the tutorial's current step has been done. */
export function tutorialStepDone(tutorial: Readonly<TutorialState>, config: Config = CONFIG) {
  switch (tutorial.step) {
    case 'move': {
      const need = tutorialMoveTicks(config)
      return tutorial.moveTicks.every((ticks) => ticks >= need)
    }
    case 'colorBook':
      return tutorial.players.every((id) => tutorial.booked.includes(id))
    case 'done':
      return false
    default: {
      const milestone = STEP_MILESTONES[tutorial.step]
      return milestone !== undefined && tutorial.reached.includes(milestone)
    }
  }
}

/**
 * For "each of you" steps: the players taking part who have done it (`move` and `colorBook`);
 * for the other steps, everyone once it's done and nobody before.
 */
export function tutorialPlayersDone(
  tutorial: Readonly<TutorialState>,
  config: Config = CONFIG
): PlayerId[] {
  if (tutorial.step === 'move') {
    const need = tutorialMoveTicks(config)
    return tutorial.players.filter((_, i) => (tutorial.moveTicks[i] ?? 0) >= need)
  }
  if (tutorial.step === 'colorBook') {
    return tutorial.players.filter((id) => tutorial.booked.includes(id))
  }
  return tutorialStepDone(tutorial, config) ? [...tutorial.players] : []
}

/** Unlocks `ingredient` and `color` (keeping config order). */
function unlockMix(state: GameState, config: Config): GameState {
  const t = config.tutorial
  const ingredients = new Set([...state.unlocks.ingredients, t.mixIngredient])
  const colors = new Set([...state.unlocks.colors, t.mixOrder.color])
  return {
    ...state,
    unlocks: {
      ...state.unlocks,
      ingredients: INGREDIENT_IDS.filter((id) => ingredients.has(id)),
      colors: config.colors.map((c) => c.code).filter((code) => colors.has(code)),
    },
  }
}

/**
 * The shop step closes the store as before a day: nobody at a mixer panel, every customer gone
 * (paint set aside for them goes back to plain finished paint), and the day panel up with the
 * shop. The host's confirm buys the cart and opens the store again, as on any day.
 */
function closeForShop(state: GameState): GameState {
  const released = releaseAllMixerLocks(state)
  return {
    ...released,
    customers: [],
    orders: [],
    cans: released.cans.map((c) =>
      c.assignment ? { ...c, state: 'finished' as const, assignment: null } : c
    ),
    players: released.players.map((p) => (p.disposalConfirm ? { ...p, disposalConfirm: null } : p)),
    day: {
      ...released.day,
      phase: 'beforeOpening',
      ticksLeft: null,
      ready: [],
      endVotes: [],
      arrivals: [],
      discard: [],
      cart: [],
    },
  }
}

/** The store open again (after the shop step, or when the tutorial ends there). */
function reopen(state: GameState, config: Config): GameState {
  const { day } = state
  return day.phase === 'beforeOpening' && day.ticksLeft === null ? openStore(state, config) : state
}

/** Moves the tutorial on to `step` and sets it up. */
function enterStep(state: GameState, step: TutorialStepId, config: Config): GameState {
  const tutorial = state.tutorial
  if (!tutorial) return state
  log.info('Tutorial step', { step })
  let next: GameState = { ...state, tutorial: { ...tutorial, step, stepTick: state.tick } }
  if (step === 'shop') next = closeForShop(next)
  if (step === 'case') next = reopen(next, config)
  if (step === 'cartridge') next = reopen(unlockMix(next, config), config)
  if (step === 'mixing') next = reopen(unlockMix(next, config), config)
  if (step === 'done') next = reopen(next, config)
  return next
}

function withTutorial(state: GameState, tutorial: TutorialState): GameState {
  return { ...state, tutorial }
}

/**
 * A player's tutorial command (`PlayerInput.tutorial`): opening the color book at that step, or a
 * skip. Ignored outside a tutorial, from a player not taking part (`book`), or for any step but
 * the current one.
 */
export function applyTutorialCommand(
  state: GameState,
  playerId: PlayerId,
  command: TutorialCommand,
  config: Config = CONFIG
): GameState {
  const tutorial = state.tutorial
  if (!tutorial || tutorial.step === 'done' || command.step !== tutorial.step) return state
  switch (command.kind) {
    case 'book':
      if (!tutorial.players.includes(playerId) || tutorial.booked.includes(playerId)) return state
      return withTutorial(state, {
        ...tutorial,
        booked: tutorial.players.filter((id) => id === playerId || tutorial.booked.includes(id)),
      })
    case 'skip': {
      log.info('Tutorial step skipped', { playerId, step: tutorial.step })
      const skipped = withTutorial(state, {
        ...tutorial,
        skipped: [...tutorial.skipped, tutorial.step],
      })
      return enterStep(skipped, STEP_IDS[tutorialStepIndex(tutorial.step) + 1], config)
    }
    case 'skipAll':
      log.info('Tutorial skipped', { playerId, step: tutorial.step })
      return enterStep(withTutorial(state, { ...tutorial, skippedAll: true }), 'done', config)
  }
}

/** The can a scripted customer at `index` orders. */
function scriptedOrder(index: number, config: Config) {
  return index === 0 ? config.tutorial.firstOrder : config.tutorial.mixOrder
}

/** How many scripted customers the current step wants to have come in. */
function customersWanted(step: TutorialStepId): number {
  if (step === 'done') return 0
  const at = tutorialStepIndex(step)
  if (at >= tutorialStepIndex('mixing')) return 2
  return at >= tutorialStepIndex('takeOrder') ? 1 : 0
}

/** Brings in the next scripted customer if one is due and there's room. */
function bringCustomer(state: GameState, config: Config): GameState {
  const tutorial = state.tutorial
  if (!tutorial || state.day.phase !== 'open') return state
  const index = tutorial.customers.length
  if (index >= customersWanted(tutorial.step)) return state
  const customerId = `customer-${state.nextCustomerId}`
  const arrived = spawnCustomer(state, config, 1)
  if (!arrived.ok) return state
  const order = scriptedOrder(index, config)
  const scripted: TutorialCustomer = { customerId, color: order.color, sheen: order.sheen }
  return withTutorial(arrived.value, { ...tutorial, customers: [...tutorial.customers, scripted] })
}

/** Puts the storage step's leftover can on a free front counter slot (once). */
function placeLeftover(state: GameState, config: Config): GameState {
  const tutorial = state.tutorial
  if (!tutorial || tutorial.step !== 'storage' || tutorial.leftoverPlaced) return state
  if (state.day.phase !== 'open') return state
  for (const station of state.layout.stations) {
    if (station.type !== 'frontCounter') continue
    for (let slot = 0; slot < station.slots; slot++) {
      const taken = state.cans.some(
        (c) =>
          c.location.kind === 'slot' &&
          c.location.stationId === station.id &&
          c.location.slot === slot
      )
      if (taken) continue
      const { color, sheen } = config.tutorial.leftover
      const can: Can = {
        ...finishedCanContents(color, sheen, config),
        id: canId(state.nextCanId),
        location: { kind: 'slot', stationId: station.id, slot },
        assignment: null,
      }
      return {
        ...state,
        cans: [...state.cans, can],
        nextCanId: state.nextCanId + 1,
        tutorial: { ...tutorial, leftoverPlaced: true },
      }
    }
  }
  return state
}

/** Scripted customers never run out of patience: the tutorial has no time pressure. */
function keepPatient(state: GameState): GameState {
  if (!state.customers.some((c) => c.phase !== 'leaving' && c.patience < c.patienceTotal)) {
    return state
  }
  return {
    ...state,
    customers: state.customers.map((c) =>
      c.phase !== 'leaving' && c.patience < c.patienceTotal
        ? { ...c, patience: c.patienceTotal }
        : c
    ),
  }
}

/**
 * One tick of the tutorial, run at the end of `tick`: each walking player's walk counts, new
 * milestones are noted, the step moves on (at most one step a tick) once it's done, and the
 * script runs: its customers come in, the leftover can goes out, and nobody runs out of patience.
 * Outside a tutorial it changes nothing.
 */
export function advanceTutorial(state: GameState, config: Config = CONFIG): GameState {
  const tutorial = state.tutorial
  if (!tutorial) return state
  let next = state
  if (tutorial.step !== 'done') {
    const need = tutorialMoveTicks(config)
    const moveTicks = tutorial.players.map((id, i) => {
      const ticks = tutorial.moveTicks[i] ?? 0
      const walking = state.players.some((p) => p.id === id && p.moving)
      return walking && ticks < need ? ticks + 1 : ticks
    })
    const reached = [
      ...tutorial.reached,
      ...MILESTONES.filter(
        (m) => !tutorial.reached.includes(m) && milestoneShows(state, tutorial, m, config)
      ),
    ]
    const changed =
      reached.length !== tutorial.reached.length ||
      moveTicks.some((ticks, i) => ticks !== tutorial.moveTicks[i])
    const updated = changed ? { ...tutorial, moveTicks, reached } : tutorial
    next = changed ? withTutorial(state, updated) : state
    if (tutorialStepDone(updated, config)) {
      next = enterStep(next, STEP_IDS[tutorialStepIndex(updated.step) + 1], config)
    }
  }
  return keepPatient(placeLeftover(bringCustomer(next, config), config))
}

/** What the tutorial points at in the store for a player: stations and customers, by id. */
export interface TutorialTargets {
  stations: string[]
  customers: string[]
}

const NO_TARGETS: TutorialTargets = { stations: [], customers: [] }

/**
 * What to highlight in the store for `playerId` at the current step (the renderer draws a marker
 * over each): the register while an order waits to be taken, the supply or machine for the next
 * production step, the counter and the customer for delivering, the shelf for storage.
 */
export function tutorialTargets(state: GameState, playerId: PlayerId): TutorialTargets {
  const tutorial = state.tutorial
  if (!tutorial || state.day.phase !== 'open') return NO_TARGETS
  const of = (...types: string[]) =>
    state.layout.stations.filter((s) => types.includes(s.type)).map((s) => s.id)
  const scripted = (index: number) => {
    const id = tutorial.customers[index]?.customerId
    return id && state.customers.some((c) => c.id === id && c.phase !== 'leaving') ? [id] : []
  }
  const held = state.cans.find(
    (c) => c.location.kind === 'player' && c.location.playerId === playerId
  )
  const carrying = state.players.find((p) => p.id === playerId)?.carrying ?? null
  switch (tutorial.step) {
    case 'case':
      return { stations: carrying ? of('canSupply') : of('canCases'), customers: [] }
    case 'bag':
      return { stations: carrying ? of('baseStation') : of('baseShelf'), customers: [] }
    case 'cartridge':
      return { stations: carrying ? of('mixer') : of('cartridgeRack'), customers: [] }
    case 'takeOrder':
      return { stations: of('register'), customers: scripted(0) }
    case 'base': {
      // 8.5: an empty can to the base station, then the poured base to the shaker.
      const atStation = state.cans.some(
        (c) =>
          c.location.kind === 'slot' && stationType(state, c.location.stationId) === 'baseStation'
      )
      const station =
        held?.state === 'base' ? 'shaker' : held || atStation ? 'baseStation' : 'canSupply'
      return { stations: of(station), customers: [] }
    }
    case 'baseShake':
      return { stations: of('shaker'), customers: [] }
    case 'pour':
      return { stations: of('mixer'), customers: [] }
    case 'lid':
      return { stations: of('lidStation'), customers: [] }
    case 'shake':
      return { stations: of('shaker'), customers: [] }
    case 'deliver':
      return { stations: of('frontCounter', 'pickupArea'), customers: scripted(0) }
    case 'storage':
      return {
        stations: held && held.state === 'finished' ? of('shelf') : of('frontCounter', 'shelf'),
        customers: [],
      }
    case 'mixing':
      return customerOrdered(state, tutorial, 1)
        ? { stations: [], customers: scripted(1) }
        : { stations: of('register'), customers: scripted(1) }
    default:
      return NO_TARGETS
  }
}
