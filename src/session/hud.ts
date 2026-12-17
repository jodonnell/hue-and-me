import {
  CONFIG,
  POUR_FLOW_FULL,
  TUTORIAL_STEPS,
  tutorialPlayersDone,
  tutorialStepForEach,
  tutorialStepIndex,
  carriedCans,
  cansInSlot,
  sheenForScoops,
  stockUnits,
  pickupPlacement,
  planDelivery,
  customerMood,
  storedPaintMatches,
  deskClaims,
  upgradedConfig,
  stockWarnings,
  frontWarnings,
  canisterUnits,
  shelfProducts,
  frontLimit,
  expansionsOwned,
  orderItemPrice,
  orderTotal,
  ticketStatus,
  findFocus,
  pourLimits,
  matchItemsToCans,
  toUnits,
  unavailableReason,
  type Can,
  type Config,
  type Focus,
  type GameState,
  type PlayerId,
  orderVisibleTo,
} from '@/src/sim'
import { colorCode, selectDayHud } from './hudDay'
import type {
  FocusDetail,
  FocusHud,
  MixerPanelHud,
  MixerTargetHud,
  PlayerHud,
  TutorialHud,
  DayHud,
  MoveRefusal,
  TicketHud,
  HudOptions,
} from './hudTypes'

/*
 * What the HUD shows for one player, picked out of sim state. React reads it through a store
 * (`useSyncExternalStore`), so it's rebuilt every tick but only replaced, and only re-renders the
 * HUD, when something it shows changes (`playerHudEqual`). The replacement keeps the previous
 * value's parts that didn't change (`shareHud`), so memoized components (a ticket card, the day
 * panel) skip rendering when theirs is the same object.
 */

export * from './hudTypes'
export { selectArrangeOptions, selectDayHud, selectReview, selectShop, todayHud } from './hudDay'
export { playerHudEqual, shareHud } from './hudShare'

/** Most order items the mixer panel offers as targets. */
const MAX_MIXER_TARGETS = 4

/** The tutorial for `playerId`, or `null` outside one. */
export function selectTutorialHud(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): TutorialHud | null {
  const tutorial = state.tutorial
  if (!tutorial) return null
  const done = tutorialPlayersDone(tutorial, config)
  const partner = tutorial.players.find((id) => id !== playerId)
  return {
    step: tutorial.step,
    number: tutorialStepIndex(tutorial.step) + 1,
    count: TUTORIAL_STEPS.length,
    forEach: tutorialStepForEach(tutorial.step),
    selfTakesPart: tutorial.players.includes(playerId),
    partnerTakesPart: partner !== undefined,
    selfDone: done.includes(playerId),
    partnerDone: partner !== undefined && done.includes(partner),
    skipped: tutorial.skipped.length,
    skippedAll: tutorial.skippedAll,
  }
}

/** What a delivery, a pickup area action or taking paint off the shelf concerns, for the prompt. */
function focusDetail(
  state: GameState,
  playerId: PlayerId,
  focus: Focus,
  config: Config
): FocusDetail | null {
  const held = carriedCans(state, playerId)
  if (focus.action === 'deliver') {
    const customer = state.customers.find((c) => c.id === focus.stationId)
    const plan = customer && planDelivery(state, playerId, customer, config)
    if (!customer || !plan?.ok) return null
    const first = held.find((c) => c.id === plan.value[0]?.canId)
    return {
      orderNumber: customer.orderNumber,
      color: colorCode(first, config),
      cans: plan.value.length,
    }
  }
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  if (station?.type === 'shelf' && focus.action === 'pickUp' && focus.slot !== null) {
    // Paint kept on the shelf: its color, and the order it's kept for.
    const can = cansInSlot(state, station.id, focus.slot)[0]
    const match = can && storedPaintMatches(state, config).find((m) => m.canId === can.id)
    return { orderNumber: match?.orderNumber ?? null, color: colorCode(can, config), cans: 1 }
  }
  if (
    station?.type === 'frontCounter' &&
    focus.action === 'place' &&
    focus.slot !== null &&
    held.length === 1
  ) {
    // Paint set out on the counter: the waiting customer who would come and take it (4.4).
    const can = held[0]
    const slot = focus.slot
    const placed: GameState = {
      ...state,
      cans: state.cans.map((c) =>
        c.id === can.id ? { ...c, location: { kind: 'slot', stationId: station.id, slot } } : c
      ),
    }
    const claim = deskClaims(placed, config).find((c) => c.canId === can.id)
    if (!claim) return null
    return { orderNumber: claim.order, color: colorCode(can, config), cans: 1 }
  }
  if (station?.type !== 'pickupArea' || focus.slot === null) return null
  if (focus.action === 'pickUp' || focus.action === 'handOver') {
    const here = cansInSlot(state, station.id, focus.slot)
    const bundle = here.some((c) => c.assignment !== null)
    return {
      orderNumber: here[0]?.assignment?.order ?? null,
      color: colorCode(bundle ? here[0] : here[here.length - 1], config),
      cans: bundle ? here.length : Math.min(1, here.length),
    }
  }
  if (focus.action !== 'place' || held.length === 0) return null
  const placement = pickupPlacement(state, held, station, focus.slot, config)
  const order =
    placement.kind === 'assign'
      ? placement.assignment.order
      : (held.find((c) => c.assignment)?.assignment?.order ?? null)
  return { orderNumber: order, color: colorCode(held[0], config), cans: held.length }
}

function focusHud(
  state: GameState,
  playerId: PlayerId,
  focus: Focus | null,
  config: Config
): FocusHud | null {
  if (!focus) return null
  const station = state.layout.stations.find((s) => s.id === focus.stationId)
  const customer = !station && state.customers.some((c) => c.id === focus.stationId)
  if (!station && !customer) return null
  return {
    stationId: focus.stationId,
    stationType: station ? station.type : 'customer',
    machine: station?.machine ?? null,
    slot: focus.slot,
    action: focus.action,
    reason: unavailableReason(state, playerId, focus, config),
    detail: focusDetail(state, playerId, focus, config),
  }
}

function mixerHud(state: GameState, playerId: PlayerId, config: Config): MixerPanelHud | null {
  const lock = state.players.find((p) => p.id === playerId)?.mixerLock
  if (!lock) return null
  const can = state.cans.find((c) => c.id === lock.canId)
  if (!can) return null
  const limits = pourLimits(state, can)
  const full = canisterUnits(config)
  const low = toUnits(config.front.low.canisterOunces)
  const base = state.layout.stations.some(
    (s) => s.id === lock.stationId && s.type === 'baseStation'
  )
  const resinLeft = state.front.resin
  const powderLeft = state.front.powder
  return {
    kind: base ? 'base' : 'mixer',
    stationId: lock.stationId,
    canId: can.id,
    sheen: can.sheen,
    state: can.state,
    ounces: { ...can.ounces },
    water: can.water,
    resin: can.resin,
    scoops: can.scoops,
    scoopSheen: sheenForScoops(can.scoops, config),
    resinLeft,
    powderLeft,
    resinCapacity: Math.max(resinLeft, frontLimit('resin', config)),
    powderCapacity: Math.max(powderLeft, frontLimit('powder', config)),
    resinLow: resinLeft > 0 && resinLeft <= toUnits(config.front.low.resinOunces),
    powderLow: powderLeft > 0 && powderLeft <= config.front.low.powderScoops,
    ingredients: (base ? [] : limits.ingredients).map((i) => ({
      id: i.id,
      available: i.available,
      capacity: Math.max(full, i.available),
      low: i.available > 0 && i.available <= low,
      inWarehouse: state.stock.ounces[i.id],
    })),
    pouring: lock.pouring,
    flow: lock.flow ? lock.flow.level / POUR_FLOW_FULL : 0,
    targets: base ? baseTargets(state, playerId) : mixerTargets(state, playerId, can, config),
  }
}

/** The order items a can at the mixer panel could be for (see `MixerPanelHud.targets`). */
function mixerTargets(
  state: GameState,
  playerId: PlayerId,
  can: Readonly<Can>,
  config: Config
): MixerTargetHud[] {
  if (can.sheen === null || state.orders.length === 0) return []
  const matched = new Set(
    matchItemsToCans(state, config)
      .filter((m) => m.canId === can.id)
      .map((m) => `${m.orderNumber}/${m.item}`)
  )
  const targets: MixerTargetHud[] = []
  for (const order of state.orders) {
    if (order.status !== 'open' || !orderVisibleTo(order, playerId)) continue
    order.items.forEach((item, index) => {
      if (item.sheen !== can.sheen) return
      if (item.status === 'ready' || item.status === 'delivered') return
      const isMatched = matched.has(`${order.number}/${index}`)
      // An item another can is already on is left to that can.
      if (item.status === 'inProgress' && !isMatched) return
      targets.push({
        orderNumber: order.number,
        item: index,
        color: item.color,
        amount: item.amount,
        sheen: item.sheen,
        matched: isMatched,
        mine: order.claims.includes(playerId),
      })
    })
  }
  return rankTargets(targets)
}

/**
 * The order items a base at the base station could be for (8.2): every open item no can is on
 * yet on an order this player sees (`orderVisibleTo`), the player's own orders first, then oldest first.
 */
function baseTargets(state: GameState, playerId: PlayerId): MixerTargetHud[] {
  const targets: MixerTargetHud[] = []
  for (const order of state.orders) {
    if (order.status !== 'open' || !orderVisibleTo(order, playerId)) continue
    order.items.forEach((item, index) => {
      if (item.status !== 'toDo') return
      targets.push({
        orderNumber: order.number,
        item: index,
        color: item.color,
        amount: item.amount,
        sheen: item.sheen,
        matched: false,
        mine: order.claims.includes(playerId),
      })
    })
  }
  return rankTargets(targets)
}

/** The can's own item first, then the player's own, then oldest; at most `MAX_MIXER_TARGETS`. */
function rankTargets(targets: readonly MixerTargetHud[]): MixerTargetHud[] {
  const rank = (t: MixerTargetHud) => (t.matched ? 0 : t.mine ? 1 : 2)
  return targets
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .slice(0, MAX_MIXER_TARGETS)
    .map(({ t }) => t)
}

/**
 * The tickets this player sees (from the user: only the orders they took at the register, and
 * any nobody took, `orderVisibleTo`), oldest first, with its items' prices and statuses,
 * the customer's patience in whole seconds (so the HUD changes once a second, not every tick)
 * and who claimed it.
 */
export function selectTickets(
  state: GameState,
  playerId: PlayerId,
  config: Config = CONFIG
): TicketHud[] {
  const stored = new Set(storedPaintMatches(state, config).map((m) => `${m.orderNumber}/${m.item}`))
  return state.orders
    .filter((order) => orderVisibleTo(order, playerId))
    .map((order): TicketHud => {
      const customer = state.customers.find((c) => c.id === order.customerId)
      const seconds = (ticks: number) => Math.ceil(ticks / config.tickRate)
      return {
        orderNumber: order.number,
        customerId: order.customerId,
        items: order.items.map((item, index) => ({
          color: item.color,
          sheen: item.sheen,
          amount: item.amount,
          price: orderItemPrice(item, config),
          status: item.status,
          onShelf: stored.has(`${order.number}/${index}`),
        })),
        total: orderTotal(order, config),
        status: ticketStatus(order),
        patienceSeconds: customer ? seconds(customer.patience) : null,
        patienceTotalSeconds: customer ? Math.max(1, seconds(customer.patienceTotal)) : 1,
        mood: customer ? customerMood(customer, config) : null,
        mine: order.claims.includes(playerId),
        partners: order.claims.some((id) => id !== playerId),
      }
    })
}

/** The day's arrange grid with this player's own moves on their way or refused (6.8). */
function withMoves(day: DayHud, waiting: boolean, refused: MoveRefusal | null): DayHud {
  if (!day.arrange || (!waiting && refused === null)) return day
  return { ...day, arrange: { ...day.arrange, waiting, refused } }
}

export function selectPlayerHud(
  state: GameState,
  playerId: PlayerId,
  base: Config = CONFIG,
  {
    supplyPickerFor = null,
    notice = null,
    moveWaiting = false,
    moveRefusal = null,
  }: HudOptions = {}
): PlayerHud {
  // 6.9: the numbers the store's upgrades give (front limits, machine times, ...).
  const config = upgradedConfig(base, state.upgrades)
  const held = carriedCans(state, playerId)
  const can = held[0]
  const focus = findFocus(state, playerId, config)
  const pickShelf =
    supplyPickerFor !== null &&
    focus?.action === 'takeSupply' &&
    focus.stationId === supplyPickerFor
      ? state.layout.stations.find((s) => s.id === supplyPickerFor)
      : undefined
  return {
    playerId,
    carryingSupply: state.players.find((p) => p.id === playerId)?.carrying ?? null,
    carrying: can
      ? {
          id: can.id,
          sheen: can.sheen,
          ounces: { ...can.ounces },
          water: can.water,
          resin: can.resin,
          state: can.state,
          count: held.length,
          orderNumber: can.assignment?.order ?? null,
        }
      : null,
    focus: focusHud(state, playerId, focus, config),
    mixer: mixerHud(state, playerId, config),
    supplyPicker:
      pickShelf && (pickShelf.type === 'cartridgeRack' || pickShelf.type === 'baseShelf')
        ? {
            stationId: pickShelf.id,
            kind: pickShelf.type,
            options: shelfProducts(pickShelf.type, state.unlocks).map((id) => ({
              id,
              stock: stockUnits(state.stock, id),
              fillsTo: frontLimit(id, config),
            })),
          }
        : null,
    notice,
    unlocks: { colors: [...state.unlocks.colors], sheens: [...state.unlocks.sheens] },
    tickets: selectTickets(state, playerId, config),
    cash: state.cash,
    day: withMoves(selectDayHud(state, playerId, config), moveWaiting, moveRefusal),
    stockWarnings: stockWarnings(state, config),
    frontWarnings: frontWarnings(state, config),
    storeExpanded: expansionsOwned(state.layout, config) > 0,
    tutorial: selectTutorialHud(state, playerId, config),
  }
}
