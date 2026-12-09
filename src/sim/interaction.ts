import { applySheen, canInSlot, carriedCan, takeEmptyCan } from './cans'
import { CONFIG, disposalConfirmTicks, type Config } from './config'
import { upgradedConfig } from './upgrades'
import { productionOpen } from './days'
import { throwAwayCans } from './ledger'
import { log } from './log'
import {
  lidAction,
  lidCanAt,
  placeCanIn,
  placeProblem,
  slotLockedReason,
  slotUnavailableReason,
  takeCanFrom,
} from './finishing'
import {
  collectionSpotOf,
  registerStatus,
  registerUnavailableReason,
  startTakingOrder,
} from './customers'
import {
  BUNDLE_PLACE_REASON,
  bundleCustomerAt,
  carriedCans,
  deliver,
  handOverFromSlot,
  deliverableOrder,
  isBundle,
  pickupPlacement,
  placeInPickup,
  planDelivery,
  takeFromPickup,
} from './delivery'
import { canTakeMorePaint, openMixer } from './mixer'
import { slotPlace } from './shelfTiers'
import {
  deliverSupply,
  deliverSupplyProblem,
  isCartridge,
  isWarehouseShelf,
  returnSupply,
  shelfProducts,
  shelfTypeFor,
  supplyDestination,
  takeSupply,
  takeSupplyProblem,
} from './restocking'
import type {
  Can,
  Customer,
  Focus,
  FocusAction,
  GameState,
  KeyCommand,
  Player,
  PlayerAction,
  PlayerId,
  ProductId,
  SheenId,
  Station,
} from './types'

/*
 * Cans, carrying and station interaction.
 *
 * Commands never name their target. The sim works out each player's focus, the nearest thing
 * within reach that the player can act on right now (`findFocus`), and a command acts on that
 * focus only. The renderer highlights the same focus and the HUD describes it, so the prompt and
 * the action never disagree, and a guest can't act on anything out of reach.
 *
 * Within a tick, every player's focus is worked out from the state they were looking at (the
 * state before the tick), then commands run one at a time in player order, each re-checked
 * against the cans as they are by then. So when two players grab the same can in the same tick,
 * the first gets it and the second's command is rejected.
 */

/** True for the one command bound to a key, interact (the rest are the mixer panel's and tickets'). */
export function isKeyCommand(action: PlayerAction): action is KeyCommand {
  return action === 'interact'
}

/** Every focus action. */
export const FOCUS_ACTIONS: readonly FocusAction[] = [
  'takeCan',
  'pickUp',
  'place',
  'chooseSheen',
  'openMixer',
  'putLid',
  'takeOrder',
  'hammer',
  'unavailable',
  'dispose',
  'confirmDispose',
  'deliver',
  'handOver',
  'takeSupply',
  'unloadCase',
  'installCartridge',
  'returnSupply',
]

/**
 * True if Interact does something at `focus` (6.1): any focus but one that only says why not
 * (`unavailable`: a slot or machine that won't take what the player holds, a customer it doesn't
 * match, an empty supply, ...). This is the one rule for "can act here": the renderer marks only
 * these (outline, brightened station, arrow), a guest only sends a command for these, and
 * `applyAction` refuses everything else. The HUD still shows an `unavailable` focus's reason.
 */
export function focusActs(
  focus: Readonly<Focus> | null
): focus is Readonly<Focus> & { action: Exclude<FocusAction, 'unavailable'> } {
  return focus !== null && focus.action !== 'unavailable'
}

/** True if two focuses name the same station, slot and action (`null` matches only `null`). */
export function sameFocus(a: Readonly<Focus> | null, b: Readonly<Focus> | null): boolean {
  if (a === null || b === null) return a === b
  return a.stationId === b.stationId && a.slot === b.slot && a.action === b.action
}

/**
 * True if a command made with `seen` in focus may act on `actual`, the sim's focus now: the same
 * focus, or one exception. A quick second interact at the disposal bin was pressed while the
 * player still saw `dispose` (the confirm hadn't come back from the host yet), but the host now
 * has `confirmDispose` at that same bin; that is exactly the double press the confirm asks for.
 */
export function seenFocusMatches(seen: Readonly<Focus> | null, actual: Readonly<Focus> | null) {
  if (sameFocus(seen, actual)) return true
  return (
    seen !== null &&
    actual !== null &&
    seen.action === 'dispose' &&
    actual.action === 'confirmDispose' &&
    seen.stationId === actual.stationId &&
    seen.slot === actual.slot
  )
}

// Re-exported here, where they were first, for existing importers; they live in `cans.ts` so the
// mixer and the finishing stations can use them without importing this module (a cycle).
export { canInSlot, carriedCan }

/**
 * Where a player reaches to use a slot (or, with `slot` null, the station itself): a point on the
 * edge of the station's working side, in position units. Slots are spread evenly along that edge
 * in reach order (`slotPlace`: slot order, except on a two-tier shelf), from the west (or north)
 * end.
 */
export function interactionPoint(
  station: Readonly<Station>,
  slot: number | null,
  config: Config = CONFIG
): { x: number; y: number } {
  const scale = config.positionScale
  const count = slot === null ? 1 : Math.max(1, station.slots)
  const index = slot === null ? 0 : slotPlace(station, slot, config).reach
  const along = (start: number, length: number) =>
    start * scale + Math.floor(((2 * index + 1) * length * scale) / (2 * count))
  switch (station.facing) {
    case 'north':
      return { x: along(station.x, station.width), y: station.y * scale }
    case 'south':
      return { x: along(station.x, station.width), y: (station.y + station.height) * scale }
    case 'west':
      return { x: station.x * scale, y: along(station.y, station.height) }
    case 'east':
      return { x: (station.x + station.width) * scale, y: along(station.y, station.height) }
  }
}

/** True if the player's centre is within the station's span along its working side. */
function inFrontOf(station: Readonly<Station>, player: Readonly<Player>, config: Config) {
  const scale = config.positionScale
  return station.facing === 'north' || station.facing === 'south'
    ? player.x >= station.x * scale && player.x < (station.x + station.width) * scale
    : player.y >= station.y * scale && player.y < (station.y + station.height) * scale
}

/** True if the player stands on the station's working side (not behind or beside it). */
function onWorkingSide(station: Readonly<Station>, player: Readonly<Player>, config: Config) {
  const scale = config.positionScale
  switch (station.facing) {
    case 'north':
      return player.y < station.y * scale
    case 'south':
      return player.y > (station.y + station.height) * scale
    case 'west':
      return player.x < station.x * scale
    case 'east':
      return player.x > (station.x + station.width) * scale
  }
}

/** True if the player has started throwing `can` away at `station` and may still confirm. */
function disposalArmed(state: GameState, player: Readonly<Player>, can: Can, station: Station) {
  const confirm = player.disposalConfirm
  return (
    confirm !== null &&
    confirm.canId === can.id &&
    confirm.stationId === station.id &&
    state.tick <= confirm.untilTick
  )
}

/** A thing a player could do at a station: the slot (or `null` for the station) and the action. */
interface FocusOption {
  slot: number | null
  action: FocusAction
}

/** True if any unlocked sheen is still in stock. */
function sheenInStock(state: GameState): boolean {
  return state.unlocks.sheens.some((s) => state.front.sheens[s] > 0)
}

/**
 * What a player's interact would do at a station right now, per slot (or `null` for the station
 * itself): at most one action for each slot, so one key always means one thing.
 *
 * Carrying a can, an empty slot takes it (`place`), unless the station won't (the mixer, lid
 * station and shaker are choosy) and says why (`unavailable`); a full shaker says it's busy.
 * Empty-handed, a can in a slot is picked up, except: at the mixer, a can still being mixed opens
 * the panel (`openMixer`: any can with room for more), and a full one is picked up; at the lid station, a loose
 * lid is hammered (a sealed can is picked up); a can that's pouring, in the partner's panel or
 * still shaking can't be touched (`unavailable`).
 */
function actionsAt(
  state: GameState,
  player: Readonly<Player>,
  carried: Can | undefined,
  station: Station,
  config: Config
): FocusOption[] {
  if (player.carrying) return supplyActionsAt(state, player.carrying, station, config)
  if (isWarehouseShelf(station.type)) {
    // Empty-handed: take a case or cartridge (5.10), if the warehouse has any of what's kept here.
    if (carried) return []
    const any = shelfProducts(station.type, state.unlocks).some(
      (product) => takeSupplyProblem(state, player.id, station, product, config) === null
    )
    return [{ slot: null, action: any ? 'takeSupply' : 'unavailable' }]
  }
  const held = carried ? carriedCans(state, player.id) : []
  if (station.type === 'pickupArea') return pickupActions(state, held, station, config)
  if (station.slots > 0) {
    const result: FocusOption[] = []
    for (let slot = 0; slot < station.slots; slot++) {
      const inSlot = canInSlot(state, station.id, slot)
      if (carried && isBundle(held)) {
        // A bundle only goes back into the pickup area (or to a customer, or in the bin).
        if (!inSlot) result.push({ slot, action: 'unavailable' })
        continue
      }
      if (carried) {
        if (!inSlot) {
          const refused = placeProblem(station, carried) !== null
          result.push({ slot, action: refused ? 'unavailable' : 'place' })
        } else if (station.type === 'shaker') {
          result.push({ slot, action: 'unavailable' })
        }
        continue
      }
      if (!inSlot) continue
      // Pouring, the partner has the panel open, or still shaking: hands off, and say why.
      if (slotLockedReason(state, station, slot, player.id, config) !== null) {
        result.push({ slot, action: 'unavailable' })
      } else if (station.type === 'mixer' && canTakeMorePaint(inSlot, config)) {
        result.push({ slot, action: 'openMixer' })
      } else if (station.type === 'lidStation') {
        result.push({ slot, action: lidAction(inSlot) })
      } else {
        result.push({ slot, action: 'pickUp' })
      }
    }
    return result
  }
  switch (station.type) {
    case 'canSupply':
      if (carried) return []
      return [{ slot: null, action: state.front.emptyCans > 0 ? 'takeCan' : 'unavailable' }]
    case 'sheenSupply': {
      const ready = carried?.state === 'empty' && carried.sheen === null && sheenInStock(state)
      return [{ slot: null, action: ready ? 'chooseSheen' : 'unavailable' }]
    }
    case 'register': {
      // Only the first customer in the queue can be served, once they're at the register.
      const status = registerStatus(state, config)
      if (status.kind === 'none') return []
      return [{ slot: null, action: status.kind === 'ready' ? 'takeOrder' : 'unavailable' }]
    }
    case 'disposalBin': {
      if (!carried) return []
      const action = disposalArmed(state, player, carried, station) ? 'confirmDispose' : 'dispose'
      return [{ slot: null, action }]
    }
    default:
      return []
  }
}

/**
 * What a player carrying a case or cartridge (5.10) could do at a station: unload the case at its
 * front supply or install the cartridge in a mixer (or hear why not, e.g. it's full), put it back
 * on its warehouse shelf, or take an order at the register. Nothing else: their hands are full.
 */
function supplyActionsAt(
  state: GameState,
  carrying: ProductId,
  station: Station,
  config: Config
): FocusOption[] {
  if (station.type === shelfTypeFor(carrying)) return [{ slot: null, action: 'returnSupply' }]
  if (station.type === supplyDestination(carrying)) {
    const refused = deliverSupplyProblem(state, carrying, station, config) !== null
    const action = isCartridge(carrying) ? 'installCartridge' : 'unloadCase'
    return [{ slot: null, action: refused ? 'unavailable' : action }]
  }
  if (station.type === 'register') {
    const status = registerStatus(state, config)
    if (status.kind === 'none') return []
    return [{ slot: null, action: status.kind === 'ready' ? 'takeOrder' : 'unavailable' }]
  }
  if (station.type === 'canSupply' || station.type === 'sheenSupply' || station.type === 'mixer') {
    return [{ slot: null, action: 'unavailable' }]
  }
  return []
}

/**
 * What a player could do at each pickup area slot: put a bundle down in an empty slot, set a
 * finished can aside for an order (`pickupPlacement`), or, empty-handed, hand a bundle across
 * the desk to its customer if they're at this pickup area's collection spot (`handOver`), else
 * pick up what's there.
 */
function pickupActions(
  state: GameState,
  held: readonly Can[],
  station: Station,
  config: Config
): FocusOption[] {
  const result: FocusOption[] = []
  for (let slot = 0; slot < station.slots; slot++) {
    const occupied = canInSlot(state, station.id, slot) !== undefined
    if (held.length === 0) {
      if (!occupied) continue
      const customer = bundleCustomerAt(state, station, slot, config)
      result.push({ slot, action: customer ? 'handOver' : 'pickUp' })
      continue
    }
    const placement = pickupPlacement(state, held, station, slot, config)
    if (placement.kind === 'none') continue
    result.push({ slot, action: placement.kind === 'refused' ? 'unavailable' : 'place' })
  }
  return result
}

/**
 * The point on a desk station's working-side edge straight across from one of its customer
 * tiles: where a player behind the desk reaches to hand paint over to a customer standing there.
 */
export function acrossDeskPoint(
  station: Readonly<Station>,
  tile: Readonly<{ x: number; y: number }>,
  config: Config = CONFIG
): { x: number; y: number } {
  const scale = config.positionScale
  const half = Math.floor(scale / 2)
  const clamp = (value: number, start: number, length: number) =>
    Math.min((start + length) * scale, Math.max(start * scale, value))
  const alongX = clamp(tile.x * scale + half, station.x, station.width)
  const alongY = clamp(tile.y * scale + half, station.y, station.height)
  switch (station.facing) {
    case 'north':
      return { x: alongX, y: station.y * scale }
    case 'south':
      return { x: alongX, y: (station.y + station.height) * scale }
    case 'west':
      return { x: station.x * scale, y: alongY }
    case 'east':
      return { x: (station.x + station.width) * scale, y: alongY }
  }
}

/**
 * How far (squared) a player is from handing paint to a customer: next to them, or across the
 * desk if the customer stands at a collection spot and the player is on that station's working
 * side (measured to `acrossDeskPoint`). The nearer of the two, and the desk station when it's
 * across the desk (else `null`).
 */
function serveDistance(
  state: GameState,
  player: Readonly<Player>,
  customer: Readonly<Customer>,
  config: Config
): { distance: number; stationId: string | null } {
  const dx = customer.x - player.x
  const dy = customer.y - player.y
  const direct = dx * dx + dy * dy
  const spot = collectionSpotOf(state.layout, customer, config)
  const station = spot && state.layout.stations.find((s) => s.id === spot.stationId)
  if (spot && station?.interactive && onWorkingSide(station, player, config)) {
    const point = acrossDeskPoint(station, spot.tile, config)
    const ax = point.x - player.x
    const ay = point.y - player.y
    const across = ax * ax + ay * ay
    if (across < direct) return { distance: across, stationId: station.id }
  }
  return { distance: direct, stationId: null }
}

/**
 * What a player carrying paint could do for each waiting customer within reach (next to them,
 * or across the desk at a collection spot): deliver, or hear why not. Customers are targets like
 * stations, by distance from the player to them.
 */
function customerOptions(
  state: GameState,
  player: Readonly<Player>,
  config: Config
): { focus: Focus; distance: number; deskId: string | null }[] {
  const result: { focus: Focus; distance: number; deskId: string | null }[] = []
  for (const customer of state.customers) {
    if (!deliverableOrder(state, customer)) continue
    const { distance, stationId } = serveDistance(state, player, customer, config)
    if (distance > config.interactionReach * config.interactionReach) continue
    const action = planDelivery(state, player.id, customer, config).ok ? 'deliver' : 'unavailable'
    result.push({
      focus: { stationId: customer.id, slot: null, action },
      distance,
      deskId: stationId,
    })
  }
  return result
}

/**
 * The player's focus: what their interact would act on, the nearest slot, station or customer
 * within `interactionReach` that offers an action with what they're holding (an empty slot when
 * carrying, an occupied one when not, the can supply when empty-handed, the sheen supply, the
 * mixer, the disposal bin when carrying, a waiting customer when carrying paint). The player
 * must stand on a station's working side. Each spot offers one action (see `actionsAt`).
 * Serving a customer (`deliver`, `handOver`) wins over another action at the same station
 * (e.g. setting the can aside or picking the bundle up at the pickup area), since they came to
 * the desk to be served, and over anything farther away; otherwise the nearer action does. Any
 * real action wins over a nearer spot that only says why not (`unavailable`). Ties go to the
 * earlier station in the layout, then the lower slot, then stations before customers. `null` if
 * there's nothing here, while the player is at the mixer panel, and outside working hours
 * (`productionOpen`). The renderer highlights it and the HUD describes it.
 */
export function findFocus(
  state: GameState,
  playerId: PlayerId,
  base: Config = CONFIG
): Focus | null {
  // 6.9: what the store's upgrades make the limits (a bigger can supply takes a case sooner).
  const config = upgradedConfig(base, state.upgrades)
  const player = state.players.find((p) => p.id === playerId)
  if (!player || player.mixerLock || !productionOpen(state)) return null
  const carried = carriedCan(state, playerId)
  const reachSquared = config.interactionReach * config.interactionReach
  const best = {
    serve: null as Focus | null,
    real: null as Focus | null,
    unavailable: null as Focus | null,
  }
  const bestDistance = { serve: Infinity, real: Infinity, unavailable: Infinity }
  // The station each best option is at (a desk station for serving across it), if any.
  const bestStation = { serve: null as string | null, real: null as string | null }
  const consider = (focus: Focus, distance: number, stationId: string | null) => {
    if (distance > reachSquared) return
    const kind =
      focus.action === 'unavailable'
        ? 'unavailable'
        : focus.action === 'deliver' || focus.action === 'handOver'
          ? 'serve'
          : 'real'
    if (distance < bestDistance[kind]) {
      best[kind] = focus
      bestDistance[kind] = distance
      if (kind !== 'unavailable') bestStation[kind] = stationId
    }
  }
  for (const station of state.layout.stations) {
    if (!station.interactive || !onWorkingSide(station, player, config)) continue
    // Shelves (two slots a tile) reach the next station's spot: they're used from in front only.
    if (station.type === 'shelf' && !inFrontOf(station, player, config)) continue
    for (const { slot, action } of actionsAt(state, player, carried, station, config)) {
      const point = interactionPoint(station, slot, config)
      const dx = point.x - player.x
      const dy = point.y - player.y
      consider({ stationId: station.id, slot, action }, dx * dx + dy * dy, station.id)
    }
  }
  if (carried) {
    for (const { focus, distance, deskId } of customerOptions(state, player, config)) {
      consider(focus, distance, deskId)
    }
  }
  // Serving wins at its own station, or when it's no farther than the alternative; otherwise
  // the nearer action does (the register still takes orders beside a collecting customer).
  if (
    best.serve &&
    (!best.real ||
      bestDistance.serve <= bestDistance.real ||
      (bestStation.serve !== null && bestStation.serve === bestStation.real))
  ) {
    return best.serve
  }
  return best.real ?? best.serve ?? best.unavailable
}

/**
 * Why nothing can be done at an `unavailable` focus, in words a player can read ("Out of empty
 * cans."), or `null` for any other focus.
 */
export function unavailableReason(
  state: GameState,
  playerId: PlayerId,
  focus: Readonly<Focus> | null,
  config: Config = CONFIG
): string | null {
  if (!focus || focus.action !== 'unavailable') return null
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (!station) {
    const customer = state.customers.find((c) => c.id === focus.stationId)
    if (!customer) return null
    const plan = planDelivery(state, playerId, customer, config)
    return plan.ok ? null : plan.reason
  }
  const carrying = state.players.find((p) => p.id === playerId)?.carrying ?? null
  if (carrying && station.type !== 'register') {
    if (station.type === supplyDestination(carrying)) {
      return deliverSupplyProblem(state, carrying, station, config)
    }
    return deliverSupplyProblem(state, carrying, station, config) ?? 'Your hands are full.'
  }
  if (isWarehouseShelf(station.type)) {
    if (carriedCan(state, playerId)) return 'Your hands are full.'
    const [first] = shelfProducts(station.type, state.unlocks)
    if (!first) return 'Nothing here is unlocked yet.'
    if (station.type !== 'canCases') return 'The warehouse is out of these. Buy more between days.'
    return takeSupplyProblem(state, playerId, station, first, config)
  }
  if (focus.slot !== null) {
    const held = carriedCans(state, playerId)
    if (station.type === 'pickupArea' && held.length > 0) {
      const placement = pickupPlacement(state, held, station, focus.slot, config)
      return placement.kind === 'refused' ? placement.reason : null
    }
    if (isBundle(held) && !canInSlot(state, station.id, focus.slot)) return BUNDLE_PLACE_REASON
    return slotUnavailableReason(state, station, focus.slot, playerId, config)
  }
  switch (station.type) {
    case 'canSupply':
      return 'Out of empty cans.'
    case 'sheenSupply': {
      const carried = carriedCan(state, playerId)
      if (!carried) return 'Bring an empty can to choose its sheen.'
      if (carried.state !== 'empty') return 'Sheen goes in before the paint.'
      if (carried.sheen !== null) return 'This can already has a sheen.'
      return 'Out of sheens.'
    }
    case 'register':
      return registerUnavailableReason(state, playerId, config)
    default:
      return null
  }
}

function reject(playerId: PlayerId, action: PlayerAction, reason: string): void {
  log.debug('Command rejected', { playerId, action, reason })
}

function setDisposalConfirm(
  state: GameState,
  playerId: PlayerId,
  disposalConfirm: Player['disposalConfirm']
): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, disposalConfirm } : p)),
  }
}

/**
 * Applies one player's command to `focus`, the focus that player had when the tick began, and
 * returns the new state (or `state` itself if the command is rejected). Everything is checked
 * against `state` as it is now, since an earlier command this tick may have changed it: the
 * command must be interact, the player must (not) be holding a can, and a slot must still be
 * occupied (or empty).
 */
export function applyAction(
  state: GameState,
  playerId: PlayerId,
  action: PlayerAction,
  focus: Focus | null,
  config: Config = CONFIG,
  { sheen, supply }: { sheen?: SheenId; supply?: ProductId } = {}
): GameState {
  if (action === 'none') return state
  if (!isKeyCommand(action)) {
    reject(playerId, action, 'not a key command')
    return state
  }
  if (state.players.some((p) => p.id === playerId && p.mixerLock !== null)) {
    reject(playerId, action, 'at the mixer panel')
    return state
  }
  if (!focus) {
    reject(playerId, action, 'nothing in reach')
    return state
  }
  if (!focusActs(focus)) {
    reject(playerId, action, 'nothing to do here')
    return state
  }
  const player = state.players.find((p) => p.id === playerId)
  if (player && focus.action === 'deliver') {
    const result = deliver(state, playerId, focus.stationId, config)
    if (!result.ok) {
      reject(playerId, action, result.reason)
      return state
    }
    return result.value
  }
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (!player || !station) {
    reject(playerId, action, 'unknown player or station')
    return state
  }
  const carried = carriedCan(state, playerId)

  switch (focus.action) {
    case 'takeSupply': {
      const product = supply ?? (station.type === 'canCases' ? 'emptyCans' : undefined)
      if (product === undefined) {
        reject(playerId, action, 'nothing chosen')
        return state
      }
      const result = takeSupply(state, playerId, station, product, config)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'unloadCase':
    case 'installCartridge': {
      const result = deliverSupply(state, playerId, station, config)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'returnSupply': {
      const result = returnSupply(state, playerId)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'takeCan': {
      if (carried || player.carrying) {
        reject(playerId, action, 'hands full')
        return state
      }
      const taken = takeEmptyCan(state, { kind: 'player', playerId }, config)
      if (!taken.ok) {
        reject(playerId, action, taken.reason)
        return state
      }
      log.info('Can created', { playerId, canId: taken.value.can.id })
      return taken.value.state
    }
    case 'chooseSheen': {
      if (station.type !== 'sheenSupply' || !carried || sheen === undefined) {
        reject(playerId, action, !carried ? 'no can' : 'no sheen chosen')
        return state
      }
      const result = applySheen(state, carried.id, sheen, config)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'openMixer': {
      if (focus.slot === null) {
        reject(playerId, action, 'no such slot')
        return state
      }
      const result = openMixer(state, playerId, station.id, focus.slot)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'putLid': {
      if (carried || focus.slot === null) {
        reject(playerId, action, carried ? 'hands full' : 'no such slot')
        return state
      }
      const result = lidCanAt(state, station, focus.slot)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'takeOrder': {
      if (station.type !== 'register') {
        reject(playerId, action, 'not a register')
        return state
      }
      const result = startTakingOrder(state, playerId, config)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'hammer':
      // Hammering is done by holding interact (see `advanceHammering`, run by `tick`).
      return state
    case 'deliver':
      // Handled above: a customer isn't a station.
      return state
    case 'handOver': {
      const slot = focus.slot
      if (slot === null) {
        reject(playerId, action, 'no such slot')
        return state
      }
      const result = handOverFromSlot(state, playerId, station, slot, config)
      if (!result.ok) {
        reject(playerId, action, result.reason)
        return state
      }
      return result.value
    }
    case 'pickUp':
    case 'place': {
      const slot = focus.slot
      if (slot === null || !Number.isInteger(slot) || slot < 0 || slot >= station.slots) {
        reject(playerId, action, 'no such slot')
        return state
      }
      if (station.type === 'pickupArea') {
        // 5.10: hands holding a case or cartridge can't take a bundle either.
        if (focus.action === 'pickUp' && player.carrying) {
          reject(playerId, action, 'hands full')
          return state
        }
        const result =
          focus.action === 'pickUp'
            ? takeFromPickup(state, playerId, station, slot)
            : placeInPickup(state, playerId, station, slot, config)
        if (!result.ok) {
          reject(playerId, action, result.reason)
          return state
        }
        return result.value
      }
      const inSlot = canInSlot(state, station.id, slot)
      if (focus.action === 'pickUp') {
        if (carried || player.carrying || !inSlot) {
          reject(playerId, action, carried ? 'hands full' : 'slot is empty')
          return state
        }
        const taken = takeCanFrom(state, playerId, station, slot, config)
        if (!taken.ok) {
          reject(playerId, action, taken.reason)
          return state
        }
        return taken.value
      }
      if (!carried || inSlot) {
        reject(playerId, action, carried ? 'slot is taken' : 'nothing to place')
        return state
      }
      if (isBundle(carriedCans(state, playerId))) {
        reject(playerId, action, BUNDLE_PLACE_REASON)
        return state
      }
      const placed = placeCanIn(state, carried, station, slot)
      if (!placed.ok) {
        reject(playerId, action, placed.reason)
        return state
      }
      // Into the mixer, a can that can still take paint opens the panel at once.
      const can = canInSlot(placed.value, station.id, slot)
      if (station.type === 'mixer' && can && canTakeMorePaint(can, config)) {
        const opened = openMixer(placed.value, playerId, station.id, slot)
        if (opened.ok) return opened.value
        reject(playerId, action, opened.reason)
      }
      return placed.value
    }
    case 'dispose':
    case 'confirmDispose': {
      if (!carried) {
        reject(playerId, action, 'nothing to throw away')
        return state
      }
      if (disposalArmed(state, player, carried, station)) {
        // Everything in the player's hands goes: one can, or a whole bundle.
        const thrown = carriedCans(state, playerId).map((c) => c.id)
        log.info('Can thrown away', { playerId, canId: carried.id, cans: thrown.length })
        return setDisposalConfirm(throwAwayCans(state, thrown).state, playerId, null)
      }
      return setDisposalConfirm(state, playerId, {
        canId: carried.id,
        stationId: station.id,
        untilTick: state.tick + disposalConfirmTicks(config),
      })
    }
  }
}

/**
 * Drops started disposals that can no longer be confirmed: the window ran out (`state.tick` is
 * the tick about to run), the player no longer holds that can, or the bin is out of focus.
 */
export function expireDisposalConfirms(state: GameState, config: Config = CONFIG): GameState {
  if (state.players.every((p) => p.disposalConfirm === null)) return state
  const players = state.players.map((p) => {
    const confirm = p.disposalConfirm
    if (!confirm) return p
    const stillValid =
      state.tick <= confirm.untilTick &&
      carriedCan(state, p.id)?.id === confirm.canId &&
      findFocus(state, p.id, config)?.stationId === confirm.stationId
    return stillValid ? p : { ...p, disposalConfirm: null }
  })
  return { ...state, players }
}
