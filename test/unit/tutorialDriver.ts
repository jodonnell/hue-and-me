import {
  CONFIG,
  changeCart,
  confirmDay,
  findFocus,
  hammerTicks,
  setDayReady,
  shakeTicks,
  tick,
  type Config,
  type Direction,
  type FocusAction,
  type GameState,
  type IngredientId,
  type PlayerId,
  type PlayerInput,
  type SheenId,
  type Station,
  type TickInputs,
  type TutorialCommand,
  type TutorialStepId,
  TUTORIAL_STEPS,
  createTutorialGame,
  holdTicksFor,
  amountParts,
  baseShakeTicks,
  recipeUnits,
  scoopsForSheen,
  pourUnitsPerTick,
  toUnits,
  tutorialMoveTicks,
} from '@/src/sim'

/*
 * A scripted player for the tutorial (5.5): it plays every step through the real sim (`tick`)
 * with the same inputs a keyboard player sends, except that it doesn't walk between stations: it
 * steps straight onto the tile in front of the one it uses next (walking is covered by the
 * movement tests). Each helper ticks until what it did shows in the state, and throws if it never
 * does, so a test fails where the tutorial got stuck.
 */

const IDLE: PlayerInput = { moveX: 0, moveY: 0 }

export interface Driver {
  state: GameState
  /** Ticks with these inputs (the other player idle). */
  step(inputs?: TickInputs): void
  /** Ticks idle until `done` holds (at most `limit` ticks). */
  until(done: (state: GameState) => boolean, what: string, limit?: number): void
  /** Puts `id` on the tile in front of the first station of `type` (or slot `slot` of it). */
  standAt(id: PlayerId, type: Station['type'], slot?: number): void
  /** Presses interact, expecting the focus to be `action`. */
  interact(id: PlayerId, action: FocusAction, extra?: Partial<PlayerInput>): void
  /** Walks for `ticks` ticks (somewhere free: east, then west). */
  walk(id: PlayerId, ticks: number): void
  tutorial(id: PlayerId, command: TutorialCommand): void
  /** Takes the first queueing customer's order at the register. */
  takeOrder(id: PlayerId): void
  /**
   * Prepares a full can's base for `sheen` (8.1: water, resin and its scoops at the base station,
   * mixed in the shaker), ending with the mixed base in `id`'s hands.
   */
  prepareBase(id: PlayerId, sheen: SheenId): void
  /** The first half of `prepareBase` (8.5): the base poured and put in the shaker. */
  pourBase(id: PlayerId, sheen: SheenId): void
  /**
   * Makes a can with `ounces` of pigments on a base for `sheen` and shakes it, ending with it in
   * `id`'s hands.
   */
  makePaint(id: PlayerId, sheen: SheenId, ounces: Partial<Record<IngredientId, number>>): void
  /** Sets the carried can on the front counter and waits for its customer to take it. */
  setOnCounter(id: PlayerId): void
  /** Puts something in the cart, marks everyone ready and confirms: the store opens again. */
  shop(): void
}

function stationOf(state: GameState, type: Station['type']): Station {
  const found = state.layout.stations.find((s) => s.type === type)
  if (!found) throw new Error(`No ${type} in the store`)
  return found
}

const FACING: Record<Direction, { dx: number; dy: number }> = {
  north: { dx: 0, dy: -1 },
  south: { dx: 0, dy: 1 },
  west: { dx: -1, dy: 0 },
  east: { dx: 1, dy: 0 },
}

export function createDriver(start: GameState, config: Config = CONFIG): Driver {
  const driver: Driver = {
    state: start,
    step(inputs = {}) {
      driver.state = tick(driver.state, inputs, config)
    },
    until(done, what, limit = 2000) {
      for (let i = 0; i < limit; i++) {
        if (done(driver.state)) return
        driver.step()
      }
      if (!done(driver.state)) throw new Error(`Never happened: ${what}`)
    },
    standAt(id, type, slot) {
      const station = stationOf(driver.state, type)
      const { dx, dy } = FACING[station.facing]
      const along = (size: number) =>
        slot === undefined
          ? Math.floor((size - 1) / 2)
          : Math.min(size - 1, Math.floor(((slot + 0.5) * size) / station.slots))
      const x =
        dx < 0
          ? station.x - 1
          : dx > 0
            ? station.x + station.width
            : station.x + along(station.width)
      const y =
        dy < 0
          ? station.y - 1
          : dy > 0
            ? station.y + station.height
            : station.y + along(station.height)
      const scale = config.positionScale
      driver.state = {
        ...driver.state,
        players: driver.state.players.map((p) =>
          p.id === id
            ? {
                ...p,
                x: x * scale + scale / 2,
                y: y * scale + scale / 2,
                facingX: (dx === 0 ? 0 : -dx) as -1 | 0 | 1,
                facingY: (dy === 0 ? 0 : -dy) as -1 | 0 | 1,
              }
            : p
        ),
      }
    },
    interact(id, action, extra = {}) {
      const focus = findFocus(driver.state, id, config)
      if (focus?.action !== action) {
        throw new Error(`Expected ${id} to ${action}, but the focus is ${JSON.stringify(focus)}`)
      }
      driver.step({ [id]: { ...IDLE, action: 'interact', ...extra } })
    },
    walk(id, ticks) {
      for (let i = 0; i < ticks; i++) {
        const moveX = i < ticks / 2 ? 1 : -1
        driver.step({ [id]: { moveX, moveY: 0 } })
      }
    },
    tutorial(id, command) {
      driver.step({ [id]: { ...IDLE, action: 'tutorial', tutorial: command } })
    },
    takeOrder(id) {
      driver.standAt(id, 'register')
      driver.until(
        (s) => findFocus(s, id, config)?.action === 'takeOrder',
        'a customer at the register'
      )
      const before = driver.state.nextOrderNumber
      driver.interact(id, 'takeOrder')
      driver.until((s) => s.nextOrderNumber > before, 'the order revealed')
    },
    prepareBase(id, sheen) {
      const held = () =>
        driver.state.cans.find((c) => c.location.kind === 'player' && c.location.playerId === id)
      driver.pourBase(id, sheen)
      for (let i = 0; i < baseShakeTicks(config) + 2; i++) driver.step()
      driver.interact(id, 'pickUp')
      if (held()?.state !== 'baseMixed' || held()?.sheen !== sheen) {
        throw new Error(`Base not mixed: ${held()?.state} ${held()?.sheen}`)
      }
    },
    pourBase(id, sheen) {
      const held = () =>
        driver.state.cans.find((c) => c.location.kind === 'player' && c.location.playerId === id)
      const me = () => driver.state.players.find((p) => p.id === id)
      driver.standAt(id, 'baseStation')
      driver.interact(id, 'place')
      if (!me()?.mixerLock) throw new Error('The base station panel did not open')
      const parts = amountParts(recipeUnits(config), config)
      for (const liquid of ['water', 'resin'] as const) {
        const ticks = holdTicksFor(parts[liquid], pourUnitsPerTick(config), config)
        for (let i = 0; i < ticks; i++) driver.step({ [id]: { ...IDLE, pour: liquid } })
        while (me()?.mixerLock?.flow) driver.step({ [id]: IDLE })
      }
      for (let i = 0; i < scoopsForSheen(sheen, config); i++) {
        driver.step({ [id]: { ...IDLE, action: 'baseScoop' } })
      }
      driver.step({ [id]: { ...IDLE, action: 'mixerTake' } })
      if (held()?.state !== 'base') throw new Error(`No base: ${held()?.state}`)
      driver.standAt(id, 'shaker')
      driver.interact(id, 'place')
    },
    makePaint(id, sheen, ounces) {
      const held = () =>
        driver.state.cans.find((c) => c.location.kind === 'player' && c.location.playerId === id)
      driver.standAt(id, 'canSupply')
      driver.interact(id, 'takeCan')
      driver.prepareBase(id, sheen)
      driver.standAt(id, 'mixer')
      driver.interact(id, 'place')
      const me = () => driver.state.players.find((p) => p.id === id)
      if (!me()?.mixerLock) throw new Error('The mixer panel did not open')
      for (const [ingredient, oz] of Object.entries(ounces) as [IngredientId, number][]) {
        // Held for as long as the eased pour takes, letting go early by its tail (5.11).
        const ticks = holdTicksFor(toUnits(oz), pourUnitsPerTick(config), config)
        for (let i = 0; i < ticks; i++) driver.step({ [id]: { ...IDLE, pour: ingredient } })
        while (me()?.mixerLock?.flow) driver.step({ [id]: IDLE })
      }
      driver.step({ [id]: { ...IDLE, action: 'mixerTake' } })
      if (!held()) throw new Error('The can was not taken out of the mixer')
      driver.standAt(id, 'lidStation')
      driver.interact(id, 'place')
      for (let i = 0; i < hammerTicks(config) + 2; i++)
        driver.step({ [id]: { ...IDLE, hold: true } })
      driver.interact(id, 'pickUp')
      if (held()?.state !== 'sealed') throw new Error(`Not sealed: ${held()?.state}`)
      driver.standAt(id, 'shaker')
      driver.interact(id, 'place')
      for (let i = 0; i < shakeTicks(config) + 2; i++) driver.step()
      driver.interact(id, 'pickUp')
      if (held()?.state !== 'finished') throw new Error(`Not finished: ${held()?.state}`)
    },
    setOnCounter(id) {
      driver.standAt(id, 'frontCounter', 1)
      driver.interact(id, 'place')
      const sold = driver.state.stats.cansSold
      driver.until((s) => s.stats.cansSold > sold, 'the customer collecting the can')
    },
    shop() {
      const step = { day: driver.state.day.number, step: 'open' as const }
      const changed = changeCart(
        driver.state,
        'p1',
        { step, product: 'emptyCans', pack: 0, delta: 1 },
        config
      )
      if (!changed.ok) throw new Error(changed.reason)
      let ready = changed.value
      for (const p of ready.players) ready = setDayReady(ready, p.id, true, step)
      const confirmed = confirmDay(ready, config)
      if (!confirmed.ok) throw new Error(confirmed.reason)
      driver.state = confirmed.value
    },
  }
  return driver
}

const step = (state: GameState) => state.tutorial?.step

/** Plays the tutorial solo from the start up to (not into) `until`, doing every step. */
export function playTutorialUntil(
  until: TutorialStepId,
  players: ('p1' | 'p2')[] = ['p1']
): Driver {
  const d = createDriver(createTutorialGame(3, players))
  const order = [...TUTORIAL_STEPS, 'done'] as TutorialStepId[]
  for (const id of order) {
    if (id === until) return d
    doTutorialStep(d, id, players)
    // The step moves on at the end of a tick.
    d.until((s) => step(s) !== id, `leaving ${id}`, 20)
  }
  return d
}

export function doTutorialStep(d: Driver, id: TutorialStepId, players: ('p1' | 'p2')[]) {
  const c = CONFIG.tutorial
  switch (id) {
    case 'move':
      for (const p of players) d.walk(p, tutorialMoveTicks() * 2)
      return
    case 'takeOrder':
      d.takeOrder('p1')
      return
    case 'colorBook':
      for (const p of players) d.tutorial(p, { kind: 'book', step: 'colorBook' })
      return
    case 'base':
      d.standAt('p1', 'canSupply')
      d.interact('p1', 'takeCan')
      d.pourBase('p1', c.firstOrder.sheen)
      return
    case 'baseShake':
      for (let i = 0; i < baseShakeTicks() + 2; i++) d.step()
      d.standAt('p1', 'shaker')
      d.interact('p1', 'pickUp')
      return
    case 'pour':
      d.standAt('p1', 'mixer')
      d.interact('p1', 'place')
      // 8.1: a full can's pigments are 2 oz (on its 2 oz base).
      for (let i = 0; i < holdTicksFor(200, pourUnitsPerTick()); i++) {
        d.step({ p1: { moveX: 0, moveY: 0, pour: 'white' } })
      }
      // The tail after letting go (5.11).
      for (let i = 0; i < 10; i++) d.step({ p1: { moveX: 0, moveY: 0 } })
      d.step({ p1: { moveX: 0, moveY: 0, action: 'mixerTake' } })
      return
    case 'lid':
      d.standAt('p1', 'lidStation')
      d.interact('p1', 'place')
      for (let i = 0; i < 60; i++) d.step({ p1: { moveX: 0, moveY: 0, hold: true } })
      d.interact('p1', 'pickUp')
      return
    case 'shake':
      d.standAt('p1', 'shaker')
      d.interact('p1', 'place')
      for (let i = 0; i < 302; i++) d.step()
      d.interact('p1', 'pickUp')
      return
    case 'deliver':
      d.setOnCounter('p1')
      d.until((s) => step(s) !== 'deliver', 'the customer leaving happy')
      return
    case 'storage': {
      d.until((s) => s.tutorial?.leftoverPlaced === true, 'the leftover can')
      const leftover = d.state.cans.find((can) => can.location.kind === 'slot')
      if (leftover?.location.kind !== 'slot') throw new Error('no leftover')
      d.standAt('p1', 'frontCounter', leftover.location.slot)
      d.interact('p1', 'pickUp')
      d.standAt('p1', 'shelf')
      d.interact('p1', 'place')
      return
    }
    case 'shop':
      d.shop()
      return
    case 'case':
      // 5.10: a case of empty cans from the warehouse fills the can supply.
      d.until((s) => s.day.phase === 'open', 'the store open again')
      d.standAt('p1', 'canCases')
      d.interact('p1', 'takeSupply')
      d.standAt('p1', 'canSupply')
      d.interact('p1', 'unloadCase')
      return
    case 'bag':
      // 8.5: a bag of matting powder from the base shelf tops up the base station's hopper.
      d.until((s) => s.day.phase === 'open', 'the store open again')
      d.standAt('p1', 'baseShelf')
      d.interact('p1', 'takeSupply', { supply: 'powder' })
      d.standAt('p1', 'baseStation')
      d.interact('p1', 'unloadCase')
      return
    case 'cartridge':
      // A Yellow cartridge from the rack into the mixer.
      d.until((s) => s.day.phase === 'open', 'the store open again')
      d.standAt('p1', 'cartridgeRack')
      d.interact('p1', 'takeSupply', { supply: c.mixIngredient })
      d.standAt('p1', 'mixer')
      d.interact('p1', 'installCartridge')
      return
    case 'mixing':
      d.until((s) => s.day.phase === 'open', 'the store open again')
      d.takeOrder('p1')
      d.makePaint('p1', c.mixOrder.sheen, { white: 1.5, yellow: 0.5 })
      d.setOnCounter('p1')
      d.until((s) => step(s) === 'done', 'the mixing customer leaving happy')
      return
    case 'done':
      return
  }
}
