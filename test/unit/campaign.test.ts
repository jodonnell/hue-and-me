import {
  CONFIG,
  addLobbyPlayer,
  campaignSides,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobby,
  createLobbyAs,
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
  base: 'white',
  state: 'open',
  location: { kind: 'slot', stationId: 'shelf-1', slot },
})

describe('captureCampaign', () => {
  it('keeps names, aprons and the cans on the shelf, nothing else', () => {
    const game = withCans(createGame(1), [
      shelfCan('can-1', 1),
      { ...shelfCan('can-2', 0), location: { kind: 'player', playerId: 'p1' } },
      { ...shelfCan('can-3', 0), location: { kind: 'slot', stationId: 'front-counter', slot: 0 } },
    ])
    expect(captureCampaign(game, lobby())).toEqual({
      players: [
        { id: 'p1', name: 'Rosa', apron: 'teal' },
        { id: 'p2', name: 'Theo', apron: 'orange' },
      ],
      storedCans: [{ stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' }],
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

  it('starts a fresh game with the stored cans back in their slots', () => {
    const game = createGameFromCampaign(7, {
      players,
      storedCans: [{ stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' }],
    })
    const fresh = createGame(7)
    expect(game.players).toEqual(fresh.players)
    expect(game.tick).toBe(0)
    expect(game.cans).toEqual([shelfCan('can-1', 1)])
    expect(game.nextCanId).toBe(2)
  })

  it('moves cans whose slot is gone or taken to a free shelf slot, and drops the rest', () => {
    const can = { base: 'white', state: 'open' } as const
    const game = createGameFromCampaign(1, {
      players,
      storedCans: [
        { ...can, stationId: 'mixer-1', slot: 0 },
        { ...can, stationId: 'shelf-1', slot: 1 },
        { ...can, stationId: 'shelf-1', slot: 1 },
        { ...can, stationId: 'gone', slot: 3 },
      ],
    })
    // Own slots first: the can that really had slot 1 keeps it.
    expect(game.cans.map((c) => c.location)).toEqual([
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      { kind: 'slot', stationId: 'shelf-1', slot: 0 },
    ])
    expect(new Set(game.cans.map((c) => c.id)).size).toBe(2)
  })

  it('round-trips through captureCampaign', () => {
    const campaign = {
      players,
      storedCans: [
        { stationId: 'shelf-1', slot: 0, base: 'white', state: 'open' },
        { stationId: 'shelf-1', slot: 1, base: 'white', state: 'open' },
      ],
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
