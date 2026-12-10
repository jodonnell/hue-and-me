// @vitest-environment node
import { NET_CONFIG, PROTOCOL_VERSION } from '../../src/net/config'
import {
  decodeGuestMessage,
  decodeHostMessage,
  encodeMessage,
  isRejoinToken,
  type GuestMessage,
  type HostMessage,
} from '../../src/net/protocol'
import { CONFIG } from '../../src/sim/config'
import type { LobbyState } from '../../src/sim/lobby'

const TOKEN = '0123456789abcdef'.repeat(2)

const LOBBY: LobbyState = {
  players: [
    { id: 'p1', name: 'Rosa', apron: 'teal', ready: true },
    { id: 'p2', name: 'Theo', apron: null, ready: false },
  ],
}

describe('guest messages', () => {
  it('round-trip through encode and decode', () => {
    const messages: GuestMessage[] = [
      { t: 'hello', protocol: 1, build: '0.1.0', name: 'Theo' },
      { t: 'hello', protocol: 1, build: '0.1.0', name: 'Theo', token: TOKEN },
      { t: 'lobby', request: { kind: 'setName', name: 'Theo' } },
      { t: 'lobby', request: { kind: 'pickApron', apron: null } },
      { t: 'lobby', request: { kind: 'pickApron', apron: 'orange' } },
      { t: 'lobby', request: { kind: 'setReady', ready: true } },
      { t: 'resumeReady', ready: true },
      { t: 'resumeReady', ready: false },
      { t: 'menu', screen: 'menu' },
      { t: 'menu', screen: 'settings' },
      { t: 'menu', screen: null },
      { t: 'ping' },
    ]
    for (const message of messages) {
      expect(decodeGuestMessage(encodeMessage(message))).toEqual(message)
    }
  })

  it('accept a hello without a name (older or newer clients)', () => {
    expect(decodeGuestMessage('{"t":"hello","protocol":7,"build":"x"}')).toEqual({
      t: 'hello',
      protocol: 7,
      build: 'x',
      name: '',
    })
  })

  it('reject anything malformed without throwing', () => {
    const bad: unknown[] = [
      undefined,
      null,
      42,
      {},
      { t: 'hello', protocol: 1, build: 'x' },
      '',
      'null',
      '"hello"',
      '[{"t":"hello"}]',
      '{"t":"hello","protocol":"1","build":"x"}',
      '{"t":"hello","protocol":1.5,"build":"x"}',
      '{"t":"hello","protocol":-1,"build":"x"}',
      '{"t":"hello","protocol":1,"build":"x","name":7}',
      `{"t":"hello","protocol":1,"build":"x","name":"${'a'.repeat(NET_CONFIG.maxFieldChars + 1)}"}`,
      '{"t":"lobby"}',
      '{"t":"lobby","request":{"kind":"setReady","ready":1}}',
      '{"t":"lobby","request":{"kind":"explode"}}',
      '{"t":"lobby","request":{"kind":"pickApron","apron":"__proto__"}}',
      '{"t":"resumeReady"}',
      '{"t":"resumeReady","ready":"yes"}',
      '{"t":"menu"}',
      '{"t":"menu","screen":"save"}',
      '{"t":"menu","screen":true}',
      '{"t":"toString"}',
      '{"t":"constructor"}',
      '{"__proto__":{"t":"hello","protocol":1,"build":"x"}}',
      'x'.repeat(NET_CONFIG.maxMessageChars + 1),
    ]
    for (const data of bad) expect(decodeGuestMessage(data)).toBeNull()
  })

  it('read a hello with a malformed token as one without a token', () => {
    // Rejoin tokens are exactly the right number of lowercase hex digits.
    for (const token of [TOKEN.toUpperCase(), `${TOKEN}0`, TOKEN.slice(1), null, 12, {}]) {
      expect(
        decodeGuestMessage(JSON.stringify({ t: 'hello', protocol: 1, build: 'x', token }))
      ).toEqual({ t: 'hello', protocol: 1, build: 'x', name: '' })
    }
    expect(isRejoinToken(TOKEN)).toBe(true)
    expect(isRejoinToken(TOKEN.slice(2))).toBe(false)
  })

  it('drop unknown fields, including __proto__', () => {
    const decoded = decodeGuestMessage(
      '{"t":"lobby","request":{"kind":"setReady","ready":true,"__proto__":{"evil":1}},"extra":1}'
    )
    expect(decoded).toEqual({ t: 'lobby', request: { kind: 'setReady', ready: true } })
    expect(Object.keys(decoded!)).toEqual(['t', 'request'])
    expect(({} as Record<string, unknown>).evil).toBeUndefined()
  })
})

describe('host messages', () => {
  it('round-trip through encode and decode', () => {
    const messages: HostMessage[] = [
      {
        t: 'welcome',
        protocol: PROTOCOL_VERSION,
        build: '0.1.0',
        playerId: 'p2',
        lobby: LOBBY,
        token: TOKEN,
        inGame: false,
      },
      {
        t: 'welcome',
        protocol: PROTOCOL_VERSION,
        build: '0.1.0',
        playerId: 'p2',
        lobby: LOBBY,
        token: TOKEN,
        inGame: true,
      },
      { t: 'refused', reason: 'full', protocol: 1, build: '0.1.0' },
      { t: 'refused', reason: 'held', protocol: 1, build: '0.1.0' },
      { t: 'refused', reason: 'version', protocol: 2, build: '0.2.0' },
      { t: 'lobbyState', lobby: LOBBY },
      { t: 'start', lobby: LOBBY },
      { t: 'lobbyRejected', error: 'apronTaken' },
      { t: 'pause', pause: null },
      { t: 'pause', pause: { away: ['p2'], ready: [], countdown: null, menu: [], settings: [] } },
      { t: 'pause', pause: { away: [], ready: ['p1'], countdown: null, menu: [], settings: [] } },
      {
        t: 'pause',
        pause: { away: [], ready: ['p1', 'p2'], countdown: 3, menu: [], settings: [] },
      },
      {
        t: 'pause',
        pause: { away: [], ready: [], countdown: null, menu: ['p1' as const], settings: [] },
      },
      {
        t: 'pause',
        pause: { away: ['p2'], ready: [], countdown: null, menu: ['p1' as const], settings: [] },
      },
      {
        t: 'pause',
        pause: {
          away: [],
          ready: ['p1', 'p2'],
          countdown: null,
          menu: ['p1' as const, 'p2' as const],
          settings: ['p2' as const],
        },
      },
      { t: 'campaignSaved', code: 'HUE1.00000000.AAAA' },
      { t: 'closed' },
      { t: 'ping' },
    ]
    for (const message of messages) {
      expect(decodeHostMessage(encodeMessage(message))).toEqual(message)
    }
  })

  it('read a welcome from another protocol version as a version refusal', () => {
    // Whatever shape it has: the two can't play together.
    expect(
      decodeHostMessage(
        JSON.stringify({ t: 'welcome', protocol: PROTOCOL_VERSION + 1, build: '9.9.9' })
      )
    ).toEqual({ t: 'refused', reason: 'version', protocol: PROTOCOL_VERSION + 1, build: '9.9.9' })
  })

  it('reject malformed welcomes and pauses', () => {
    const welcome = {
      t: 'welcome',
      protocol: PROTOCOL_VERSION,
      build: 'x',
      playerId: 'p2',
      lobby: LOBBY,
      token: TOKEN,
      inGame: false,
    }
    const pause = { away: [], ready: [], countdown: null, menu: [], settings: [] }
    const bad: unknown[] = [
      { ...welcome, token: undefined },
      { ...welcome, token: 'not-a-token' },
      { ...welcome, inGame: 'yes' },
      { ...welcome, inGame: undefined },
      { t: 'pause' },
      { t: 'pause', pause: 'stop' },
      { t: 'pause', pause: { ...pause, away: ['p3'] } },
      { t: 'pause', pause: { ...pause, away: ['p1', 'p1'] } },
      { t: 'pause', pause: { ...pause, away: ['p1', 'p2', 'p1'] } },
      { t: 'pause', pause: { ...pause, ready: 'p1' } },
      { t: 'pause', pause: { ...pause, away: ['p1'], ready: ['p1'] } },
      { t: 'pause', pause: { ...pause, away: ['p1'], countdown: 2, menu: [], settings: [] } },
      { t: 'pause', pause: { ...pause, countdown: 0, menu: [], settings: [] } },
      { t: 'pause', pause: { ...pause, countdown: 1.5, menu: [], settings: [] } },
      { t: 'pause', pause: { ...pause, countdown: 1000, menu: [], settings: [] } },
      // Longer than the game's own countdown.
      {
        t: 'pause',
        pause: {
          ...pause,
          ready: ['p1', 'p2'],
          countdown: CONFIG.resumeCountdownSeconds + 1,
          menu: [],
          settings: [],
        },
      },
      { t: 'pause', pause: { ...pause, countdown: undefined, menu: [], settings: [] } },
      { t: 'pause', pause: { ...pause, menu: undefined } },
      { t: 'pause', pause: { ...pause, menu: 'yes' } },
      { t: 'pause', pause: { ...pause, menu: true } },
      { t: 'pause', pause: { ...pause, menu: ['p3'] } },
      { t: 'pause', pause: { ...pause, menu: ['p1', 'p1'] } },
      { t: 'pause', pause: { ...pause, settings: undefined } },
      // Settings only for a player with the menu open; no menu for an away player.
      { t: 'pause', pause: { ...pause, menu: ['p1'], settings: ['p2'] } },
      { t: 'pause', pause: { ...pause, away: ['p2'], menu: ['p2'] } },
      // No countdown while the host's menu is open.
      {
        t: 'pause',
        pause: { ...pause, ready: ['p1', 'p2'], countdown: 2, menu: ['p1' as const], settings: [] },
      },
      { t: 'campaignSaved' },
      { t: 'campaignSaved', code: '' },
      { t: 'campaignSaved', code: 42 },
      { t: 'campaignSaved', code: 'x'.repeat(NET_CONFIG.maxSaveCodeChars + 1) },
    ]
    for (const message of bad) expect(decodeHostMessage(JSON.stringify(message))).toBeNull()
  })

  it('put pause ids in order and copy only known fields', () => {
    expect(
      decodeHostMessage(
        JSON.stringify({
          t: 'pause',
          pause: { away: [], ready: ['p2', 'p1'], countdown: 2, menu: [], settings: [], extra: 1 },
          more: 2,
        })
      )
    ).toEqual({
      t: 'pause',
      pause: { away: [], ready: ['p1', 'p2'], countdown: 2, menu: [], settings: [] },
    })
  })

  it('clean player names the host sends', () => {
    const lobby = { players: [{ id: 'p1', name: '  Ro\u0000sa\n', apron: 'teal', ready: false }] }
    expect(decodeHostMessage(JSON.stringify({ t: 'lobbyState', lobby }))).toEqual({
      t: 'lobbyState',
      lobby: { players: [{ id: 'p1', name: 'Rosa', apron: 'teal', ready: false }] },
    })
  })

  it('reject an unknown lobby error', () => {
    expect(decodeHostMessage('{"t":"lobbyRejected","error":"toString"}')).toBeNull()
  })

  it('read an unknown refusal reason as a version gap', () => {
    expect(decodeHostMessage('{"t":"refused","reason":"banned","protocol":3,"build":"y"}')).toEqual(
      {
        t: 'refused',
        reason: 'version',
        protocol: 3,
        build: 'y',
      }
    )
  })

  it('reject inconsistent lobbies', () => {
    const player = { id: 'p1', name: 'A', apron: 'teal', ready: false }
    const bad = [
      { players: [] },
      { players: [player, { ...player, id: 'p2' }] }, // same apron twice
      { players: [player, { ...player, apron: 'orange' }] }, // same id twice
      { players: [player, player, player] },
      { players: [{ ...player, id: 'p3' }] },
      { players: [{ ...player, name: '\n' }] },
      { players: [{ ...player, ready: 'yes' }] },
      { players: 'everyone' },
    ]
    for (const lobby of bad) {
      expect(decodeHostMessage(JSON.stringify({ t: 'lobbyState', lobby }))).toBeNull()
    }
    // A welcome must name a player who is in the lobby.
    expect(
      decodeHostMessage(
        JSON.stringify({
          t: 'welcome',
          protocol: PROTOCOL_VERSION,
          build: 'x',
          playerId: 'p2',
          lobby: { players: [player] },
          token: TOKEN,
          inGame: false,
        })
      )
    ).toBeNull()
  })
})
