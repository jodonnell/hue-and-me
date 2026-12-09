import { NET_CONFIG } from '../../src/net/config'
import { decodeLayout, decodeSnapshotState } from '../../src/net/gameCodec'
import {
  decodeGuestMessage,
  decodeHostMessage,
  encodeMessage,
  type GuestInput,
} from '../../src/net/protocol'
import {
  CONFIG,
  allUnlocks,
  createGame,
  emptyCanContents,
  finishedCanContents,
  tick,
  type GameState,
} from '../../src/sim'

const FOCUS = { stationId: 'front-counter', slot: 2, action: 'pickUp' } as const

/** A game with a can in a player's hands and one in a slot, and a started disposal. */
function busyGame(): GameState {
  const game = createGame(5)
  return {
    ...tick(game, { p1: { moveX: 1, moveY: 0 } }),
    players: game.players.map((p) =>
      p.id === 'p2'
        ? { ...p, disposalConfirm: { canId: 'can-2', stationId: 'disposal-bin', untilTick: 30 } }
        : p
    ),
    cans: [
      {
        id: 'can-1',
        ...finishedCanContents('GRN-02', 'satin'),
        state: 'stored',
        location: { kind: 'slot', stationId: 'shelf-1', slot: 1 },
        assignment: null,
      },
      {
        id: 'can-2',
        ...emptyCanContents(),
        location: { kind: 'player', playerId: 'p2' },
        assignment: null,
      },
    ],
    nextCanId: 3,
    stock: { ...game.stock, emptyCans: 5 },
    unlocks: allUnlocks(),
  }
}

function snapshotJson(state: GameState, withLayout = true, ack = 4) {
  const { layout, ...rest } = state
  return JSON.stringify({ t: 'snapshot', ack, layout: withLayout ? layout : null, state: rest })
}

describe('guest input messages', () => {
  it('round-trip, with and without a command', () => {
    const inputs: GuestInput[] = [
      { seq: 1, moveX: 0, moveY: 0, action: 'none', seenFocus: null },
      { seq: 99, moveX: -1, moveY: 1, action: 'interact', seenFocus: FOCUS },
      {
        seq: 7,
        moveX: 1,
        moveY: 0,
        action: 'interact',
        seenFocus: { stationId: 'can-supply', slot: null, action: 'takeCan' },
      },
    ]
    for (const input of inputs) {
      expect(decodeGuestMessage(encodeMessage({ t: 'input', input }))).toEqual({
        t: 'input',
        input,
      })
    }
  })

  it('drop a seen focus sent without a command', () => {
    const data = JSON.stringify({
      t: 'input',
      input: { seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: FOCUS },
    })
    expect(decodeGuestMessage(data)).toEqual({
      t: 'input',
      input: { seq: 2, moveX: 1, moveY: 0, action: 'none', seenFocus: null },
    })
  })

  it('reject malformed input without throwing', () => {
    const ok = { seq: 3, moveX: 1, moveY: 0, action: 'interact', seenFocus: FOCUS }
    const bad: unknown[] = [
      { ...ok, seq: 0 },
      { ...ok, seq: -1 },
      { ...ok, seq: 1.5 },
      { ...ok, seq: '3' },
      { ...ok, seq: 2 ** 60 },
      { ...ok, moveX: 2 },
      { ...ok, moveX: 0.5 },
      { ...ok, moveY: '1' },
      { ...ok, moveY: undefined },
      { ...ok, action: 'explode' },
      { ...ok, action: 'toString' },
      { ...ok, seenFocus: null }, // a command needs the focus it was meant for
      { ...ok, action: 'pickUpPlace' }, // the old second key command is gone (protocol 11)
      { ...ok, seenFocus: { ...FOCUS, action: 'explode' } },
      { ...ok, seenFocus: { ...FOCUS, slot: -1 } },
      { ...ok, seenFocus: { ...FOCUS, slot: NET_CONFIG.maxStationSlots } },
      { ...ok, seenFocus: { ...FOCUS, slot: '1' } },
      { ...ok, seenFocus: { ...FOCUS, stationId: 7 } },
      { ...ok, seenFocus: { ...FOCUS, stationId: 'x'.repeat(NET_CONFIG.maxFieldChars + 1) } },
      { ...ok, seenFocus: 'front-counter' },
      null,
      [ok],
    ]
    for (const input of bad) {
      expect(decodeGuestMessage(JSON.stringify({ t: 'input', input }))).toBeNull()
    }
    expect(decodeGuestMessage('{"t":"input"}')).toBeNull()
  })
})

describe('snapshot messages', () => {
  it('round-trip a game state, with the layout or against the one the guest has', () => {
    const game = busyGame()
    const { layout, ...state } = game
    const first = decodeHostMessage(snapshotJson(game))
    expect(first).toEqual({ t: 'snapshot', ack: 4, layout, state })
    const later = decodeHostMessage(snapshotJson(game, false), CONFIG, layout)
    expect(later).toEqual({ t: 'snapshot', ack: 4, layout: null, state })
  })

  it('refuse a snapshot without a layout to check it against', () => {
    expect(decodeHostMessage(snapshotJson(busyGame(), false))).toBeNull()
  })

  it('refuse inconsistent states', () => {
    const game = busyGame()
    const [p1, p2] = game.players
    const [inSlot, carried] = game.cans
    const bad: Partial<GameState>[] = [
      { players: [p1] },
      { players: [p2, p1] },
      { players: [p1, { ...p2, id: 'p1' }] },
      { players: [p1, { ...p2, x: -1 }] },
      { players: [p1, { ...p2, x: game.layout.width * CONFIG.positionScale + 1 }] },
      { players: [p1, { ...p2, y: 1.5 }] },
      { players: [p1, { ...p2, facingX: 2 as never }] },
      { players: [p1, { ...p2, moving: 'yes' as never }] },
      {
        players: [
          p1,
          { ...p2, disposalConfirm: { canId: 'can-2', stationId: 'nowhere', untilTick: 3 } },
        ],
      },
      { cans: [inSlot, { ...carried, location: inSlot.location }] }, // two cans in one slot
      { cans: [carried, { ...inSlot, location: carried.location }] }, // two cans in one pair of hands
      { cans: [inSlot, { ...carried, id: 'can-1' }] }, // same id twice
      { cans: [{ ...inSlot, id: 'can-3' }] }, // not below nextCanId
      { cans: [{ ...inSlot, id: 'can-0' }] },
      { cans: [{ ...inSlot, id: 'tin-1' }] },
      { cans: [{ ...inSlot, location: { kind: 'slot', stationId: 'shelf-1', slot: 2 } }] },
      { cans: [{ ...inSlot, location: { kind: 'slot', stationId: 'can-supply', slot: 0 } }] },
      { cans: [{ ...inSlot, location: { kind: 'slot', stationId: 'ghost', slot: 0 } }] },
      { cans: [{ ...inSlot, location: { kind: 'player', playerId: 'p3' as never } }] },
      { cans: [{ ...inSlot, location: { kind: 'floor' } as never }] },
      { cans: [{ ...inSlot, state: 'wet' as never }] },
      { cans: [{ ...inSlot, sheen: 'glitter' as never }] },
      { cans: [{ ...inSlot, sheen: undefined as never }] },
      { cans: [{ ...inSlot, state: 'sealed' }] }, // sealed but already shaken
      { cans: [{ ...inSlot, ounces: { ...inSlot.ounces, red: 101 } }] }, // over the can (5 oz)
      { cans: [{ ...inSlot, ounces: { ...inSlot.ounces, white: 0.5 } }] },
      { cans: [{ ...inSlot, ounces: { ...inSlot.ounces, red: undefined as never } }] },
      { cans: [{ ...inSlot, resin: -1 }] },
      { cans: [{ ...inSlot, water: 0, resin: 0 }] }, // paint without a base
      { cans: [{ ...inSlot, scoops: 9 }] },
      { cans: [{ ...inSlot, sheen: 'matte' }] }, // not the sheen its scoops make
      { cans: [{ ...carried, water: 50 }] }, // empty with a base
      { cans: [{ ...inSlot, hammerTicks: 3 }] },
      { cans: [{ ...inSlot, cost: -1 }] },
      { cans: [{ ...inSlot, cost: inSlot.cost + 1 }] }, // not the contents' cost
      { cans: [{ ...carried, ounces: { ...carried.ounces, white: 1 } }] }, // empty with paint
      { stock: { ...game.stock, emptyCans: -1 } },
      { stock: { ...game.stock, emptyCans: NET_CONFIG.maxStockAmount + 1 } },
      { stock: { ...game.stock, resin: 1.5 } },
      { stock: { ...game.stock, powder: -1 } },
      { stock: { ...game.stock, resin: undefined as never } },
      { stock: { ...game.stock, ounces: { white: 1 } as never } },
      { stock: undefined as never },
      { unlocks: { ...game.unlocks, colors: ['NOPE-01'] } },
      { unlocks: { ...game.unlocks, colors: ['BLU-02', 'WHT-01'] } }, // out of order
      { unlocks: { ...game.unlocks, sheens: ['matte', 'matte'] } },
      { unlocks: { ...game.unlocks, ingredients: 'all' as never } },
      { unlocks: { ...game.unlocks, orderSize: 0 } },
      { unlocks: { ...game.unlocks, orderSize: NET_CONFIG.maxOrderItems + 1 } },
      { unlocks: { ...game.unlocks, orderSize: undefined as never } },
      { creditOwed: -1 },
      { creditOwed: 1.5 },
      { creditOwed: undefined as never },
      { day: { ...game.day, newUnlocks: ['nope'] } },
      { day: { ...game.day, newUnlocks: ['red', 'early'] } }, // out of order
      { day: { ...game.day, newUnlocks: undefined as never } },
      { cans: Array.from({ length: NET_CONFIG.maxCans + 1 }, () => inSlot) },
      { nextCanId: 0 },
      { tick: -1 },
      { rng: { seed: 2 ** 32 } },
    ]
    for (const change of bad) {
      expect(decodeHostMessage(snapshotJson({ ...game, ...change }))).toBeNull()
    }
    expect(decodeHostMessage(snapshotJson(game, true, -1))).toBeNull()
  })

  it('refuse malformed layouts', () => {
    const { layout } = createGame(1)
    const station = layout.stations[0]
    const bad: unknown[] = [
      { ...layout, width: 0 },
      { ...layout, width: NET_CONFIG.maxLayoutSide + 1 },
      { ...layout, tiles: layout.tiles.slice(1) },
      {
        ...layout,
        tiles: [{ kind: 'lava', zone: 'none', area: 'none' }, ...layout.tiles.slice(1)],
      },
      { ...layout, stations: [station, station] },
      { ...layout, stations: [{ ...station, x: layout.width }] },
      { ...layout, stations: [{ ...station, width: layout.width }] },
      { ...layout, stations: [{ ...station, type: 'rocket' }] },
      { ...layout, stations: [{ ...station, slots: NET_CONFIG.maxStationSlots + 1 }] },
      { ...layout, stations: [{ ...station, facing: 'up' }] },
      { ...layout, stations: [{ ...station, interactive: 1 }] },
      { ...layout, stations: [{ ...station, id: '' }] },
      { ...layout, stations: 'all' },
      null,
    ]
    for (const value of bad) expect(decodeLayout(value)).toBeNull()
    expect(decodeLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout)
  })

  it('copy only known fields', () => {
    const game = busyGame()
    const { layout, ...rest } = game
    const raw = JSON.parse(JSON.stringify({ ...rest, extra: 1 }))
    raw.players[0].__proto__ = { evil: 1 }
    raw.players[0].extra = 2
    const state = decodeSnapshotState(raw, layout)
    expect(state).toEqual(rest)
    expect(Object.keys(state!.players[0])).toEqual(Object.keys(rest.players[0]))
  })

  it('never throw on garbage', () => {
    const game = busyGame()
    const json = snapshotJson(game)
    for (let i = 0; i < json.length; i += 7) {
      const broken = json.slice(0, i) + '0' + json.slice(i + 1)
      expect(() => decodeHostMessage(broken)).not.toThrow()
    }
  })
})
