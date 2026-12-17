import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  baseShakeTicks,
  canInSlot,
  holdTicksFor,
  materialCost,
  mixedBaseContents,
  mixerLockOf,
  pourUnitsPerTick,
  orderItemPrice,
  queueSpots,
  shakeTicks,
  spawnCustomer,
  type Config,
  type GameState,
} from '../../src/sim'
import { openDay, openGame, SIMULATION_TIMEOUT_MS } from './simHelpers'
import { netGamePair, positionOf } from './netGameHelpers'

/*
 * 2.11: the whole loop played with the one interact key (E) in networked play. The host takes
 * the order; the guest makes the can (can, base station, the shaker for the base, mixer, lid and
 * hammer in one hold, shaker)
 * and hands it to the customer, pressing nothing but Interact and the panels' buttons.
 */

const SCALE = CONFIG.positionScale
const TICK_MS = 1000 / CONFIG.tickRate
const center = (t: number) => t * SCALE + SCALE / 2
/** The row in front of the back wall's stations, which are worked from the south. */
const BACK_ROW = 2400

/** The whole loop, networked, a tick at a time. */
const WHOLE_LOOP = { timeout: SIMULATION_TIMEOUT_MS }

describe('the full loop with one interact key, networked', WHOLE_LOOP, () => {
  it('the guest makes and delivers a can with E only; the host takes the order', async () => {
    // Only White Matte can be ordered, so the order is known.
    const config: Config = { ...CONFIG, customers: { ...CONFIG.customers, arrivals: false } }
    let start = openGame(21, config)
    start = {
      ...start,
      unlocks: { ...start.unlocks, colors: ['WHT-01'], sheens: ['matte'] },
      day: openDay(),
    }
    const spawned = spawnCustomer(start, config)
    if (!spawned.ok) throw new Error(spawned.reason)
    const front = queueSpots(start.layout)[0]
    const initialState: GameState = {
      ...spawned.value,
      players: spawned.value.players.map((p) =>
        p.id === 'p1' ? { ...p, x: center(front.x), y: 5600 } : { ...p, x: 1500, y: BACK_ROW }
      ),
    }
    const pair = await netGamePair({ initialState, conditions: { latencyMs: 40 } })
    const guestHud = () => pair.guest.getHud()
    const host = () => pair.host.state
    const press = async (ms = 300) => {
      pair.guestKeys.press('interact')
      await pair.run(ms)
    }
    const walkTo = async (target: { x?: number; y?: number }) => {
      for (let i = 0; i < 400; i++) {
        const at = positionOf(host(), 'p2')
        const dx = target.x === undefined ? 0 : target.x - at.x
        const dy = target.y === undefined ? 0 : target.y - at.y
        if (Math.abs(dx) < 150 && Math.abs(dy) < 150) break
        pair.guestKeys.walk(
          Math.abs(dx) < 150 ? 0 : dx > 0 ? 1 : -1,
          Math.abs(dy) < 150 ? 0 : dy > 0 ? 1 : -1
        )
        await pair.run(25)
      }
      pair.guestKeys.walk(0, 0)
      await pair.run(200)
    }

    // The customer walks up; the host takes the order with E.
    await pair.run(5000)
    expect(pair.host.getHud().focus?.action).toBe('takeOrder')
    pair.hostKeys.press('interact')
    await pair.run(1500)
    expect(host().orders).toHaveLength(1)

    // Can supply: E takes an empty can.
    expect(guestHud().focus?.action).toBe('takeCan')
    await press()
    expect(guestHud().carrying?.state).toBe('empty')

    /** Holds a key at the open panel long enough to pour about `units` (tail included). */
    const pour = async (what: 'water' | 'resin' | 'white', units: number) => {
      pair.guest.setPour(what)
      await pair.run(holdTicksFor(units, pourUnitsPerTick()) * TICK_MS)
      pair.guest.setPour(null)
      await pair.run(400)
    }

    // Base station (8.1): one E puts the can in and opens the panel; holding Water and Resin
    // pours a full can's base, and four scoops make it Matte; Take the can.
    await walkTo({ x: 2500 })
    expect(guestHud().focus).toMatchObject({ stationId: 'base-station', action: 'place' })
    await press()
    expect(guestHud().mixer).toMatchObject({ kind: 'base' })
    await pour('water', 200)
    await pour('resin', 200)
    for (let i = 0; i < 4; i++) {
      pair.guest.sendPanel({ kind: 'baseScoop' })
      await pair.run(TICK_MS * 3)
    }
    pair.guest.sendPanel({ kind: 'mixerTake' })
    await pair.run(300)
    expect(guestHud().mixer).toBeNull()
    expect(guestHud().carrying).toMatchObject({ state: 'base', sheen: null })

    // Shaker: E puts the open base in for its short shake; E again once done takes it out mixed.
    await walkTo({ x: 7500 })
    expect(guestHud().focus).toMatchObject({ stationId: 'shaker-1', action: 'place' })
    await press()
    expect(canInSlot(host(), 'shaker-1', 0)?.state).toBe('baseShaking')
    await pair.run(baseShakeTicks() * TICK_MS + 300)
    expect(guestHud().focus).toMatchObject({ stationId: 'shaker-1', action: 'pickUp' })
    await press()
    expect(guestHud().carrying).toMatchObject({ state: 'baseMixed', sheen: 'matte' })

    // Mixer: one E puts the can in and opens the panel; holding White pours a full can's 4 oz of
    // pigments; Enter takes it.
    await walkTo({ x: 4500 })
    expect(guestHud().focus).toMatchObject({ stationId: 'mixer-1', action: 'place' })
    await press()
    expect(guestHud().mixer).toMatchObject({ kind: 'mixer' })
    await pour('white', 400)
    pair.guest.sendPanel({ kind: 'mixerTake' })
    await pair.run(300)
    expect(guestHud().mixer).toBeNull()
    expect(guestHud().carrying).toMatchObject({ state: 'mixing', sheen: 'matte' })

    // Lid station: one hold puts it down, lids it and hammers it shut.
    await walkTo({ x: 5500 })
    expect(guestHud().focus).toMatchObject({ stationId: 'lid-station-1', action: 'place' })
    pair.guestKeys.press('interact')
    pair.guestKeys.holdInteract(true)
    await pair.run(3500)
    expect(canInSlot(host(), 'lid-station-1', 0)?.state).toBe('sealed')
    // Still holding, the sealed can stays put; walking to the shaker holding E loads nothing.
    expect(guestHud().carrying).toBeNull()
    pair.guestKeys.holdInteract(false)
    await pair.run(200)
    expect(guestHud().focus).toMatchObject({ stationId: 'lid-station-1', action: 'pickUp' })
    await press()
    expect(guestHud().carrying?.state).toBe('sealed')
    pair.guestKeys.holdInteract(true)
    await walkTo({ x: 7500 })
    await pair.run(500)
    expect(guestHud().carrying?.state).toBe('sealed')
    expect(canInSlot(host(), 'shaker-1', 0)).toBeUndefined()
    pair.guestKeys.holdInteract(false)

    // Shaker: E puts it in and starts it; E again once done takes it out.
    expect(guestHud().focus).toMatchObject({ stationId: 'shaker-1', action: 'place' })
    await press()
    expect(canInSlot(host(), 'shaker-1', 0)?.state).toBe('shaking')
    await pair.run(shakeTicks() * TICK_MS + 300)
    expect(guestHud().focus).toMatchObject({ stationId: 'shaker-1', action: 'pickUp' })
    await press()
    expect(guestHud().carrying?.state).toBe('finished')

    // Out through the employee opening to the customer, and E hands it over.
    const customer = host().customers[0]
    const spot = customer.waitSpot!
    await walkTo({ x: center(12) })
    await walkTo({ y: center(7) })
    await walkTo({ y: center(spot.y) })
    // Along the customer's row until they're within reach.
    for (let i = 0; i < 200 && guestHud().focus?.action !== 'deliver'; i++) {
      pair.guestKeys.walk(spot.x > 12 ? 1 : -1, 0)
      await pair.run(25)
    }
    pair.guestKeys.walk(0, 0)
    await pair.run(200)
    expect(guestHud().focus).toMatchObject({ stationId: customer.id, action: 'deliver' })
    const before = host().cash
    const price = orderItemPrice(host().orders[0].items[0])
    await press(400)
    expect(host().cans).toEqual([])
    expect(host().stats).toMatchObject({ cansSold: 1, customersServed: 1 })
    expect(host().cash).toBe(before + price + host().stats.tips)
    expect(guestHud().cash).toBe(host().cash)
  })
})

describe("the mixer panel's Take the can, networked", () => {
  it('hands the guest its partly filled can and lets it walk at once', async () => {
    const start = openGame(22)
    const ounces = { white: 100, yellow: 0, blue: 0, red: 0, black: 0 }
    const contents = { ...mixedBaseContents('matte'), ounces, state: 'mixing' as const }
    const initialState: GameState = {
      ...start,
      players: start.players.map((p) =>
        p.id === 'p2' ? { ...p, x: 4500, y: BACK_ROW } : { ...p, x: 11500, y: 4500 }
      ),
      cans: [
        {
          id: 'can-1',
          ...contents,
          cost: materialCost(contents),
          location: { kind: 'slot', stationId: 'mixer-1', slot: 0 },
          assignment: null,
        },
      ],
      nextCanId: 2,
    }
    const pair = await netGamePair({ initialState, conditions: { latencyMs: 40 } })
    await pair.run(200)
    // Not full: E opens the panel again (a top-up), it doesn't pick the can up.
    expect(pair.guest.getHud().focus).toMatchObject({ stationId: 'mixer-1', action: 'openMixer' })
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    pair.guest.sendPanel({ kind: 'mixerTake' })
    await pair.run(TICK_MS * 2)
    // The guest lets itself go at once, like Cancel and Dispense.
    expect(pair.guest.getHud().mixer).toBeNull()
    await pair.run(300)
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
    expect(pair.host.state.cans[0]).toMatchObject({
      location: { kind: 'player', playerId: 'p2' },
      ounces,
    })
    expect(pair.guest.getHud().carrying).toMatchObject({ state: 'mixing', sheen: 'matte' })
    expect(pair.host.state.cans).toHaveLength(1)
  })
})
