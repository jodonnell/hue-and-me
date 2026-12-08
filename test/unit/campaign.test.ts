import {
  CONFIG,
  addLobbyPlayer,
  campaignSides,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobby,
  createLobbyAs,
  emptyCanContents,
  emptyStats,
  finishedCanContents,
  startingStock,
  startingUnlocks,
  type CampaignState,
  type Can,
  type GameState,
} from '../../src/sim'

function lobby() {
  return addLobbyPlayer(createLobby('Rosa'), 'p2', 'Theo')
}

function withCans(game: GameState, cans: Can[]): GameState {
  return { ...game, cans, nextCanId: cans.length + 1 }
}

const shelfCan = (id: string, slot: number): Can => ({
  id,
  ...emptyCanContents(),
  location: { kind: 'slot', stationId: 'shelf-1', slot },
  assignment: null,
})

describe('captureCampaign', () => {
  it('keeps names, aprons, every can wherever it is, stock, cash, totals and unlocks', () => {
    const base = createGame(1)
    const stock = { ...base.stock, emptyCans: 3 }
    const unlocks = { ...base.unlocks, colors: ['WHT-01'] }
    const stats = {
      cansSold: 2,
      sales: 52,
      tips: 3,
      customersServed: 1,
      customersLost: 1,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnSheens: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
    }
    const game = withCans({ ...base, stock, unlocks, cash: 205, stats }, [
      shelfCan('can-1', 1),
      { ...shelfCan('can-2', 0), location: { kind: 'player', playerId: 'p1' } },
      { ...shelfCan('can-3', 0), location: { kind: 'slot', stationId: 'front-counter', slot: 0 } },
    ])
    expect(captureCampaign(game, lobby())).toEqual({
      players: [
        { id: 'p1', name: 'Rosa', apron: 'teal' },
        { id: 'p2', name: 'Theo', apron: 'orange' },
      ],
      storedCans: [
        { stationId: 'shelf-1', slot: 1, ...emptyCanContents() },
        { stationId: 'front-counter', slot: 0, ...emptyCanContents() },
      ],
      carriedCans: [{ playerId: 'p1', ...emptyCanContents() }],
      stock,
      unlocks,
      cash: 205,
      creditOwed: 0,
      stats,
      closing: { day: 0, storedValue: 0, workInProgress: 0 },
      shelfCapacity: 2,
      expansions: 0,
      machines: [],
      day: 1,
    })
  })

  it('needs both players, each in an apron', () => {
    expect(captureCampaign(createGame(1), createLobby('Rosa'))).toBeNull()
    const bare = { players: lobby().players.map((p) => ({ ...p, apron: null })) }
    expect(captureCampaign(createGame(1), bare)).toBeNull()
  })
})

describe('createGameFromCampaign', () => {
  const players: CampaignState['players'] = [
    { id: 'p1', name: 'Rosa', apron: 'orange' },
    { id: 'p2', name: 'Theo', apron: 'teal' },
  ]

  const stock = startingStock()
  const unlocks = startingUnlocks()
  const money = {
    carriedCans: [],
    cash: 150,
    creditOwed: 0,
    stats: emptyStats(),
    closing: { day: 0, storedValue: 0, workInProgress: 0 },
    shelfCapacity: 2,
    expansions: 0,
    machines: [],
    day: 1,
  }

  it('starts a fresh game with the stock, unlocks and stored cans back in their slots', () => {
    const lowStock = { ...stock, emptyCans: 1 }
    const game = createGameFromCampaign(7, {
      players,
      storedCans: [{ stationId: 'shelf-1', slot: 1, ...emptyCanContents() }],
      ...money,
      stock: lowStock,
      unlocks,
    })
    const fresh = createGame(7)
    expect(game.players).toEqual(fresh.players)
    expect(game.tick).toBe(0)
    expect(game.cans).toEqual([shelfCan('can-1', 1)])
    expect(game.nextCanId).toBe(2)
    expect(game.stock).toEqual(lowStock)
    expect(game.unlocks).toEqual(unlocks)
  })

  it('moves cans whose slot is gone or taken to a free slot, shelves first', () => {
    const can = emptyCanContents()
    const game = createGameFromCampaign(1, {
      players,
      ...money,
      stock,
      unlocks,
      storedCans: [
        { ...can, stationId: 'mixer-1', slot: 0 },
        { ...can, stationId: 'shelf-1', slot: 1 },
        { ...can, stationId: 'shelf-1', slot: 1 },
        { ...can, stationId: 'gone', slot: 3 },
      ],
    })
    // Own slots first: the can that really had slot 1 keeps it.
    expect(game.cans.map((c) => c.location)).toEqual([
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      { kind: 'slot', stationId: 'shelf-1', slot: 0 },
      { kind: 'slot', stationId: 'front-counter', slot: 0 },
    ])
    expect(new Set(game.cans.map((c) => c.id)).size).toBe(4)
  })

  it('drops cans when there is no room left', () => {
    const can = emptyCanContents()
    // Two shelf slots, four counter slots and the mixer and lid station: more cans than fit.
    const storedCans = Array.from({ length: 12 }, () => ({ ...can, stationId: 'gone', slot: 0 }))
    const game = createGameFromCampaign(1, { players, ...money, stock, unlocks, storedCans })
    expect(game.cans.length).toBeLessThan(12)
    // Thrown away: their material cost is waste, so no can's cost goes missing.
    const dropped = 12 - game.cans.length
    expect(game.stats.waste).toBe(dropped * CONFIG.pricing.canCost)
    expect(game.day.stats.waste).toBe(dropped * CONFIG.pricing.canCost)
    expect(game.cash).toBe(money.cash)
    const places = game.cans.map((c) => JSON.stringify(c.location))
    expect(new Set(places).size).toBe(places.length)
    expect(
      game.cans.some((c) => c.location.kind === 'slot' && c.location.stationId === 'pickup-area')
    ).toBe(false)
  })

  it('round-trips through captureCampaign', () => {
    const campaign = {
      players,
      storedCans: [
        { stationId: 'shelf-1', slot: 0, ...emptyCanContents() },
        { stationId: 'shelf-1', slot: 1, ...finishedCanContents('BLU-02', 'satin') },
      ],
      ...money,
      stock,
      unlocks,
    } satisfies CampaignState
    const game = createGameFromCampaign(3, campaign, CONFIG)
    expect(captureCampaign(game, createLobbyAs('Rosa', 'orange'))).toBeNull()
    const both = addLobbyPlayer(createLobbyAs('Rosa', 'orange'), 'p2', 'Theo')
    expect(captureCampaign(game, both)).toEqual(campaign)
  })
})

describe('campaignSides', () => {
  it("puts this browser's player first", () => {
    const campaign = captureCampaign(createGame(1), lobby())!
    expect(campaignSides(campaign, 'p2')).toEqual({
      self: { id: 'p2', name: 'Theo', apron: 'orange' },
      partner: { id: 'p1', name: 'Rosa', apron: 'teal' },
    })
  })
})

describe('lobbies for a continued campaign', () => {
  it('put the host in their saved apron and offer the partner theirs', () => {
    const host = createLobbyAs('Theo', 'orange')
    expect(host.players).toEqual([{ id: 'p1', name: 'Theo', apron: 'orange', ready: false }])
    expect(addLobbyPlayer(host, 'p2', 'Rosa', CONFIG, 'teal').players[1].apron).toBe('teal')
    // Taken meanwhile: the free one.
    expect(addLobbyPlayer(host, 'p2', 'Rosa', CONFIG, 'orange').players[1].apron).toBe('teal')
  })
})

describe('saving unfinished business', () => {
  const both = () => addLobbyPlayer(createLobbyAs('Rosa', 'teal'), 'p2', 'Theo')

  it('finishes a mixer pour at once, using the stock it still needs', () => {
    const game = createGame(2)
    const can: Can = {
      id: 'can-1',
      ...emptyCanContents(),
      sheen: 'matte',
      ounces: { ...emptyCanContents().ounces, white: 1 },
      state: 'mixing',
      cost: 3 + 2 + 1,
      location: { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      assignment: null,
    }
    const pouring: GameState = {
      ...withCans(game, [can]),
      pours: [
        {
          stationId: 'mixer-1',
          slot: 0,
          canId: 'can-1',
          queue: ['white', 'white', 'blue'],
          nextPourTick: 3,
        },
      ],
    }
    const campaign = captureCampaign(pouring, both())!
    expect(campaign.storedCans).toEqual([
      {
        stationId: 'mixer-1',
        slot: 0,
        ...finishedCanContents('BLU-02', 'matte'),
        state: 'mixing',
        hammerTicks: 0,
        shakeTicks: 0,
      },
    ])
    expect(campaign.stock.ounces.white).toBe(game.stock.ounces.white - 2)
    expect(campaign.stock.ounces.blue).toBe(game.stock.ounces.blue - 1)
  })

  it('keeps shaker progress, hands back carried cans, and saves bundles as plain paint', () => {
    const game = createGame(2)
    const shaking = finishedCanContents('WHT-01', 'matte')
    const cans: Can[] = [
      {
        id: 'can-1',
        ...shaking,
        state: 'shaking',
        shakeTicks: 120,
        location: { kind: 'slot', stationId: 'shaker-1', slot: 0 },
        assignment: null,
      },
      {
        id: 'can-2',
        ...finishedCanContents('BLU-02', 'matte'),
        state: 'ready',
        location: { kind: 'player', playerId: 'p2' },
        assignment: { order: 4, item: 0 },
      },
      {
        id: 'can-3',
        ...finishedCanContents('BLU-02', 'matte'),
        state: 'ready',
        location: { kind: 'player', playerId: 'p2' },
        assignment: { order: 4, item: 1 },
      },
      {
        id: 'can-4',
        ...finishedCanContents('WHT-01', 'matte'),
        state: 'ready',
        location: { kind: 'slot', stationId: 'pickup-area', slot: 1 },
        assignment: { order: 5, item: 0 },
      },
    ]
    const campaign = captureCampaign(withCans(game, cans), both())!
    expect(campaign.carriedCans.map((c) => [c.playerId, c.state])).toEqual([
      ['p2', 'finished'],
      ['p2', 'finished'],
    ])
    const restored = createGameFromCampaign(
      9,
      JSON.parse(JSON.stringify(campaign)) as CampaignState
    )
    expect(restored.cans.map((c) => [c.location, c.state, c.shakeTicks, c.assignment])).toEqual([
      [{ kind: 'slot', stationId: 'shaker-1', slot: 0 }, 'shaking', 120, null],
      [{ kind: 'slot', stationId: 'pickup-area', slot: 1 }, 'finished', 300, null],
      [{ kind: 'player', playerId: 'p2' }, 'finished', 300, null],
      [{ kind: 'player', playerId: 'p2' }, 'finished', 300, null],
    ])
    expect(restored.orders).toEqual([])
    expect(restored.customers).toEqual([])
  })

  it('restores cash and totals', () => {
    const stats = {
      cansSold: 3,
      sales: 80,
      tips: 4,
      customersServed: 2,
      customersLost: 1,
      materialCost: 0,
      waste: 0,
      walkOutTips: 0,
      spentOnCans: 0,
      spentOnSheens: 0,
      spentOnIngredients: 0,
      spentOnStorage: 0,
      spentOnEquipment: 0,
      creditTaken: 0,
      creditRepaid: 0,
      fulfilmentTicks: 0,
      satisfaction: 0,
    }
    const game = createGameFromCampaign(1, {
      players: [
        { id: 'p1', name: 'Rosa', apron: 'teal' },
        { id: 'p2', name: 'Theo', apron: 'orange' },
      ],
      storedCans: [],
      carriedCans: [],
      stock: startingStock(),
      unlocks: startingUnlocks(),
      cash: 234,
      creditOwed: 0,
      stats,
      closing: { day: 0, storedValue: 0, workInProgress: 0 },
      shelfCapacity: 2,
      expansions: 0,
      machines: [],
      day: 1,
    })
    expect(game.cash).toBe(234)
    expect(game.stats).toEqual(stats)
    expect(createGame(1).cash).toBe(CONFIG.pricing.startingCash)
  })
})
