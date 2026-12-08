import { PROTOCOL_VERSION } from '../../src/net/config'
import { decodeSnapshotState } from '../../src/net/gameCodec'
import { decodeGuestMessage, encodeMessage, type GuestInput } from '../../src/net/protocol'
import { mixerIcons } from '../../src/render/machineIcons'
import { createGuestInputQueue, poursForGuestFrame } from '../../src/session'
import {
  CONFIG,
  emptyCanContents,
  materialCost,
  mixerLockOf,
  pourTicks,
  toOunces,
  type Can,
  type GameState,
} from '../../src/sim'
import { netGamePair, positionOf } from './netGameHelpers'
import { openGame } from './simHelpers'

const TICK_MS = 1000 / CONFIG.tickRate
const AT_MIXER = { x: 4500, y: 2400 }
const AT_SHEENS = { x: 2500, y: 2400 }
const ASIDE = { x: 5500, y: 4500 }

function mixerCan(): Can {
  return {
    id: 'can-1',
    ...emptyCanContents(),
    sheen: 'matte',
    cost: materialCost(toOunces({}), 'matte'),
    location: { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    assignment: null,
  }
}

function withPlayers(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  cans: Can[]
): GameState {
  const game = openGame(1)
  return {
    ...game,
    players: game.players.map((p) => ({ ...p, ...(p.id === 'p1' ? p1 : p2) })),
    cans,
    nextCanId: cans.length + 1,
  }
}

function decodeInput(input: unknown) {
  return decodeGuestMessage(JSON.stringify({ t: 'input', input }))
}

describe('mixer messages', () => {
  it('uses protocol 7 or later', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(7)
  })

  it('round-trip panel commands and a chosen sheen', () => {
    const inputs: GuestInput[] = [
      { seq: 1, moveX: 0, moveY: 0, action: 'mixerCancel', seenFocus: null },
      { seq: 2, moveX: 0, moveY: 0, action: 'mixerEmpty', seenFocus: null },
      { seq: 5, moveX: 0, moveY: 0, action: 'mixerTake', seenFocus: null },
      {
        seq: 3,
        moveX: 0,
        moveY: 0,
        action: 'mixerDispense',
        seenFocus: null,
        pours: ['white', 'blue'],
      },
      {
        seq: 4,
        moveX: 0,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'sheen-supply', slot: null, action: 'chooseSheen' },
        sheen: 'matte',
      },
    ]
    for (const input of inputs) {
      expect(decodeGuestMessage(encodeMessage({ t: 'input', input }))).toEqual({
        t: 'input',
        input,
      })
    }
  })

  it.each([
    ['dispense without pours', { action: 'mixerDispense', seenFocus: null }],
    ['dispense with no pours', { action: 'mixerDispense', seenFocus: null, pours: [] }],
    ['an unknown ingredient', { action: 'mixerDispense', seenFocus: null, pours: ['gold'] }],
    [
      'more than a can',
      {
        action: 'mixerDispense',
        seenFocus: null,
        pours: Array(CONFIG.canSizeOunces + 1).fill('white'),
      },
    ],
    [
      'a panel command with a focus',
      { action: 'mixerCancel', seenFocus: { stationId: 'mixer-1', slot: 0, action: 'openMixer' } },
    ],
    [
      'Take the can with a focus',
      { action: 'mixerTake', seenFocus: { stationId: 'mixer-1', slot: 0, action: 'pickUp' } },
    ],
    [
      'choosing without a sheen',
      {
        action: 'interact',
        seenFocus: { stationId: 'sheen-supply', slot: null, action: 'chooseSheen' },
      },
    ],
    [
      'an unknown sheen',
      {
        action: 'interact',
        seenFocus: { stationId: 'sheen-supply', slot: null, action: 'chooseSheen' },
        sheen: 'velvet',
      },
    ],
    [
      'an unavailable focus',
      {
        action: 'interact',
        seenFocus: { stationId: 'can-supply', slot: null, action: 'unavailable' },
      },
    ],
  ])('refuses %s', (_, fields) => {
    expect(decodeInput({ seq: 5, moveX: 0, moveY: 0, ...fields })).toBeNull()
  })

  it('carries a mixer lock and pours in snapshots, and refuses broken ones', () => {
    const game = openGame(1)
    const state: GameState = {
      ...game,
      players: game.players.map((p) =>
        p.id === 'p1' ? { ...p, mixerLock: { stationId: 'mixer-1', slot: 0, canId: 'can-1' } } : p
      ),
      cans: [mixerCan()],
      nextCanId: 2,
      pours: [{ stationId: 'mixer-1', slot: 0, canId: 'can-1', queue: ['white'], nextPourTick: 9 }],
    }
    const { layout, ...rest } = state
    const json = (value: unknown) => JSON.parse(JSON.stringify(value))
    expect(decodeSnapshotState(json(rest), layout)).toEqual(rest)
    const broken = [
      { ...rest, pours: undefined },
      { ...rest, pours: [{ ...rest.pours[0], stationId: 'shaker-1' }] },
      { ...rest, pours: [{ ...rest.pours[0], canId: 'can-7' }] },
      { ...rest, pours: [{ ...rest.pours[0], queue: [] }] },
      { ...rest, pours: [rest.pours[0], rest.pours[0]] },
      {
        ...rest,
        players: rest.players.map((p) => ({
          ...p,
          mixerLock: { stationId: 'shelf-1', slot: 0, canId: 'can-1' },
        })),
      },
    ]
    for (const bad of broken) expect(decodeSnapshotState(json(bad), layout)).toBeNull()
  })

  it('keeps pours and sheens with commands when the input queue catches up', () => {
    const queue = createGuestInputQueue({
      holdTicks: 3,
      maxQueued: 10,
      drainAfterTicks: 1,
      maxHeld: 64,
    })
    queue.push({
      seq: 1,
      moveX: 0,
      moveY: 0,
      action: 'mixerDispense',
      seenFocus: null,
      pours: ['white'],
    })
    queue.push({ seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    queue.push({ seq: 3, moveX: 1, moveY: 0, action: 'none', seenFocus: null })
    // Backed up: the first two inputs are used together, keeping the first one's command.
    expect(queue.next()).toMatchObject({ moveX: 1, action: 'mixerDispense', pours: ['white'] })
  })
})

describe('the mixer in networked play', () => {
  it('lets the guest choose a sheen through the picker', async () => {
    const state = withPlayers(ASIDE, AT_SHEENS, [
      {
        id: 'can-1',
        ...emptyCanContents(),
        location: { kind: 'player', playerId: 'p2' },
        assignment: null,
      },
    ])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 40 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus?.action).toBe('chooseSheen')
    pair.guestKeys.press('interact')
    await pair.run(TICK_MS * 2)
    expect(pair.guest.getHud().sheenPicker).not.toBeNull()
    pair.guest.sendPanel({ kind: 'chooseSheen', sheen: 'semiGloss' })
    await pair.run(300)
    expect(pair.guest.getHud().sheenPicker).toBeNull()
    expect(pair.host.getFrame().current.cans[0].sheen).toBe('semiGloss')
    expect(pair.host.getFrame().current.stock.sheens.semiGloss).toBe(
      state.stock.sheens.semiGloss - 1
    )
    expect(pair.guest.getHud().carrying?.sheen).toBe('semiGloss')
  })

  it('holds the guest in place at the panel, keeps its entries off the wire until Dispense, and pours', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 50 } })
    await pair.run(200)
    expect(pair.guest.getHud().focus?.action).toBe('openMixer')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    expect(pair.guest.getHud().mixer).toMatchObject({ canId: 'can-1', sheen: 'matte' })
    // Held in place, on the host and in the guest's own prediction.
    const before = positionOf(pair.guest.getFrame().current, 'p2')
    pair.guestKeys.walk(0, 1)
    await pair.run(300)
    expect(positionOf(pair.guest.getFrame().current, 'p2')).toEqual(before)
    expect(positionOf(pair.host.state, 'p2')).toEqual(before)
    pair.guestKeys.walk(0, 0)
    // The partner (host) sees the mixer taken, never the entries: nothing about them is sent.
    expect(pair.host.getHud().mixer).toBeNull()
    const sentBefore = pair.hostSent.length
    await pair.run(200)
    expect(pair.host.state.pours).toEqual([])
    expect(pair.hostSent.length).toBeGreaterThan(sentBefore)
    // Dispense: one command; the guest walks at once and the host pours.
    pair.guest.sendPanel({ kind: 'mixerDispense', pours: ['white', 'white', 'yellow', 'white'] })
    await pair.run(TICK_MS * 2)
    expect(pair.guest.getHud().mixer).toBeNull()
    pair.guestKeys.walk(0, 1)
    await pair.run(TICK_MS * 4)
    pair.guestKeys.walk(0, 0)
    expect(positionOf(pair.guest.getFrame().current, 'p2').y).toBeGreaterThan(before.y)
    await pair.run(pourTicks() * 4 * TICK_MS + 300)
    for (const side of [pair.host.getFrame().current, pair.guest.getFrame().current]) {
      expect(side.cans[0].ounces).toEqual(toOunces({ white: 3, yellow: 1 }))
      expect(side.pours).toEqual([])
    }
    expect(positionOf(pair.guest.getFrame().current, 'p2')).toEqual(
      positionOf(pair.host.state, 'p2')
    )
  })

  it('lets both players use the mixer, one at a time', async () => {
    const state = withPlayers(AT_MIXER, { x: 4500, y: 3100 }, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 40 } })
    await pair.run(200)
    // The host opens it; the guest is told it's in use.
    pair.hostKeys.press('interact')
    await pair.run(200)
    expect(pair.host.getHud().mixer).not.toBeNull()
    pair.guestKeys.walk(0, -1)
    await pair.run(150)
    pair.guestKeys.walk(0, 0)
    await pair.run(150)
    expect(pair.guest.getHud().focus).toMatchObject({
      action: 'unavailable',
      reason: 'Your partner is using the mixer.',
    })
    pair.guestKeys.press('interact')
    await pair.run(200)
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
    // The host pours two ounces and walks off; the guest tops the can up.
    pair.host.sendPanel({ kind: 'mixerDispense', pours: ['white', 'white'] })
    await pair.run(TICK_MS * 2)
    pair.hostKeys.walk(1, 0)
    await pair.run(400)
    pair.hostKeys.walk(0, 0)
    await pair.run(pourTicks() * 2 * TICK_MS + 200)
    expect(pair.host.state.cans[0].ounces).toEqual(toOunces({ white: 2 }))
    pair.guestKeys.walk(0, -1)
    await pair.run(150)
    pair.guestKeys.walk(0, 0)
    await pair.run(150)
    expect(pair.guest.getHud().focus?.action).toBe('openMixer')
    pair.guestKeys.press('interact')
    await pair.run(300)
    expect(pair.guest.getHud().mixer?.ounces).toEqual(toOunces({ white: 2 }))
    pair.guest.sendPanel({ kind: 'mixerDispense', pours: ['blue', 'blue'] })
    await pair.run(pourTicks() * 2 * TICK_MS + 400)
    expect(pair.host.state.cans[0].ounces).toEqual(toOunces({ white: 2, blue: 2 }))
    expect(pair.guest.getFrame().current.cans[0].ounces).toEqual(toOunces({ white: 2, blue: 2 }))
  })

  it('tells the guest when the host poured nothing for its Dispense', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 100 } })
    await pair.run(300)
    pair.guestKeys.press('interact')
    await pair.run(400)
    expect(pair.guest.getHud().mixer).not.toBeNull()
    pair.guest.sendPanel({ kind: 'mixerDispense', pours: ['blue', 'blue'] })
    await pair.run(TICK_MS * 2)
    expect(pair.guest.getHud().notice).toBeNull()
    // Meanwhile the host's state changed (the stock went): it used the Dispense and poured nothing.
    const { layout, ...host } = pair.host.state
    expect(layout).toEqual(pair.guest.layout)
    pair.guest.receive({
      ack: 1_000_000,
      layout: null,
      state: {
        ...host,
        tick: host.tick + 100,
        stock: { ...host.stock, ounces: { ...host.stock.ounces, blue: 1 } },
      },
    })
    expect(pair.guest.getHud().notice).toBe('Nothing poured: Not enough Blue left.')
  })

  it('draws each pour with the can it pours into, so the icon never comes up short', async () => {
    const state = withPlayers(AT_MIXER, ASIDE, [mixerCan()])
    const pair = await netGamePair({ initialState: state, conditions: { latencyMs: 60 } })
    await pair.run(200)
    pair.hostKeys.press('interact')
    await pair.run(100)
    pair.host.sendPanel({ kind: 'mixerDispense', pours: ['white', 'white', 'white', 'blue'] })
    const seen = new Set<string>()
    await pair.run(pourTicks() * 4 * TICK_MS + 400, 5, () => {
      for (const icon of mixerIcons(pair.guest.getFrame().current)) seen.add(icon.text)
    })
    expect([...seen]).toEqual(['BLU-02 Sky Blue'])
  })

  it('lets go of a guest who drops while at the panel', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const pair = await netGamePair({ initialState: state })
    await pair.run(200)
    pair.guestKeys.press('interact')
    await pair.run(200)
    expect(mixerLockOf(pair.host.state, 'p2')).not.toBeNull()
    pair.host.detach()
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
  })

  it('starts a continued game with nobody at a panel', async () => {
    const state = withPlayers(ASIDE, AT_MIXER, [mixerCan()])
    const locked: GameState = {
      ...state,
      players: state.players.map((p) => ({
        ...p,
        mixerLock: p.id === 'p2' ? { stationId: 'mixer-1', slot: 0, canId: 'can-1' } : null,
      })),
    }
    const pair = await netGamePair({ initialState: locked })
    expect(mixerLockOf(pair.host.state, 'p2')).toBeNull()
  })
})

describe('poursForGuestFrame', () => {
  it('takes each pour from the state its drawn can came from', () => {
    const can = mixerCan()
    const older = { cans: [can], pours: [] }
    const newer = {
      cans: [{ ...can }],
      pours: [
        {
          stationId: 'mixer-1',
          slot: 0,
          canId: 'can-1',
          queue: ['white' as const],
          nextPourTick: 5,
        },
      ],
    }
    expect(poursForGuestFrame(older.cans, older, newer)).toEqual([])
    expect(poursForGuestFrame(newer.cans, older, newer)).toEqual(newer.pours)
  })
})
