// @vitest-environment node
import { CONFIG } from '../../src/sim/config'
import {
  DEFAULT_PLAYER_NAMES,
  addLobbyPlayer,
  applyLobbyRequest,
  cleanName,
  createLobby,
  lobbyCanStart,
  removeLobbyPlayer,
  type LobbyState,
} from '../../src/sim/lobby'

function twoPlayers(): LobbyState {
  return addLobbyPlayer(createLobby('Rosa'), 'p2', 'Theo')
}

describe('cleanName', () => {
  it('trims, folds whitespace and strips control and direction characters', () => {
    expect(cleanName('  Rosa \t  Lee\n')).toBe('Rosa Lee')
    expect(cleanName('Ro\u0000sa\u007f‮⁦')).toBe('Rosa')
    expect(cleanName('\u0007\u0008')).toBe('')
  })

  it('caps the length by character without splitting emoji', () => {
    expect(cleanName('a'.repeat(50))).toHaveLength(CONFIG.nameMaxLength)
    const emoji = 'A' + '🎨'.repeat(20)
    expect(Array.from(cleanName(emoji))).toHaveLength(CONFIG.nameMaxLength)
    expect(cleanName(emoji)).toBe('A' + '🎨'.repeat(CONFIG.nameMaxLength - 1))
  })

  it('strips format characters such as zero-width spaces and joiners', () => {
    expect(cleanName('Ro\u200bsa\u200d\u00ad\ufeff')).toBe('Rosa')
  })

  it('needs at least one letter or number', () => {
    expect(cleanName('🎨🎨')).toBe('')
    expect(cleanName('...  !!')).toBe('')
    expect(cleanName('\u200b\u200b')).toBe('')
    expect(cleanName('Zoë')).toBe('Zoë')
    expect(cleanName('李 7')).toBe('李 7')
  })

  it('does not leave a trailing space after cutting', () => {
    expect(cleanName(`${'a'.repeat(CONFIG.nameMaxLength - 1)} b`)).toBe(
      'a'.repeat(CONFIG.nameMaxLength - 1)
    )
  })
})

describe('lobby players', () => {
  it('starts with the host in the teal apron, not ready', () => {
    expect(createLobby('Rosa')).toEqual({
      players: [{ id: 'p1', name: 'Rosa', apron: 'teal', ready: false }],
    })
    expect(createLobby('   ').players[0].name).toBe(DEFAULT_PLAYER_NAMES.p1)
  })

  it('gives a joining guest the free apron', () => {
    expect(twoPlayers().players[1]).toEqual({
      id: 'p2',
      name: 'Theo',
      apron: 'orange',
      ready: false,
    })
    const swapped = applyLobbyRequest(createLobby('Rosa'), 'p1', {
      kind: 'pickApron',
      apron: 'orange',
    }).state
    expect(addLobbyPlayer(swapped, 'p2', '').players[1]).toMatchObject({
      apron: 'teal',
      name: DEFAULT_PLAYER_NAMES.p2,
    })
  })

  it('removes a player who leaves', () => {
    const lobby = twoPlayers()
    expect(removeLobbyPlayer(lobby, 'p2').players.map((p) => p.id)).toEqual(['p1'])
    const alone = createLobby('Rosa')
    expect(removeLobbyPlayer(alone, 'p2')).toBe(alone)
  })
})

describe('applyLobbyRequest', () => {
  it('renames a player and takes their ready mark off', () => {
    let lobby = applyLobbyRequest(twoPlayers(), 'p2', { kind: 'setReady', ready: true }).state
    lobby = applyLobbyRequest(lobby, 'p2', { kind: 'setName', name: ' Theodora ' }).state
    expect(lobby.players[1]).toMatchObject({ name: 'Theodora', ready: false })
  })

  it('refuses an empty name and an unknown player', () => {
    const lobby = twoPlayers()
    expect(applyLobbyRequest(lobby, 'p2', { kind: 'setName', name: '-- 🎨 --' }).error).toBe(
      'emptyName'
    )
    expect(applyLobbyRequest(lobby, 'p2', { kind: 'setName', name: '\n ' })).toEqual({
      state: lobby,
      error: 'emptyName',
    })
    const alone = createLobby('Rosa')
    expect(applyLobbyRequest(alone, 'p2', { kind: 'setReady', ready: true }).error).toBe(
      'unknownPlayer'
    )
  })

  it("refuses the partner's apron but allows taking yours off and picking a free one", () => {
    const lobby = twoPlayers()
    expect(applyLobbyRequest(lobby, 'p2', { kind: 'pickApron', apron: 'teal' })).toEqual({
      state: lobby,
      error: 'apronTaken',
    })
    const off = applyLobbyRequest(lobby, 'p1', { kind: 'pickApron', apron: null }).state
    const swapped = applyLobbyRequest(off, 'p2', { kind: 'pickApron', apron: 'teal' })
    expect(swapped.error).toBeNull()
    expect(swapped.state.players.map((p) => p.apron)).toEqual([null, 'teal'])
  })

  it('needs an apron to get ready', () => {
    const off = applyLobbyRequest(twoPlayers(), 'p1', { kind: 'pickApron', apron: null }).state
    expect(applyLobbyRequest(off, 'p1', { kind: 'setReady', ready: true }).error).toBe('noApron')
    expect(applyLobbyRequest(off, 'p1', { kind: 'setReady', ready: false }).error).toBeNull()
  })

  it('returns the same object when nothing changes', () => {
    const lobby = twoPlayers()
    expect(applyLobbyRequest(lobby, 'p1', { kind: 'setName', name: 'Rosa' }).state).toBe(lobby)
    expect(applyLobbyRequest(lobby, 'p1', { kind: 'pickApron', apron: 'teal' }).state).toBe(lobby)
    expect(applyLobbyRequest(lobby, 'p1', { kind: 'setReady', ready: false }).state).toBe(lobby)
  })
})

describe('lobbyCanStart', () => {
  it('needs two ready players in different aprons', () => {
    let lobby = twoPlayers()
    expect(lobbyCanStart(createLobby('Rosa'))).toBe(false)
    expect(lobbyCanStart(lobby)).toBe(false)
    lobby = applyLobbyRequest(lobby, 'p1', { kind: 'setReady', ready: true }).state
    expect(lobbyCanStart(lobby)).toBe(false)
    lobby = applyLobbyRequest(lobby, 'p2', { kind: 'setReady', ready: true }).state
    expect(lobbyCanStart(lobby)).toBe(true)
    const clash: LobbyState = {
      players: lobby.players.map((p) => ({ ...p, apron: 'teal' as const })),
    }
    expect(lobbyCanStart(clash)).toBe(false)
  })
})
