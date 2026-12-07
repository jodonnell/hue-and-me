import { NET_CONFIG } from '../../src/net/config'
import {
  decodeGuestMessage,
  decodeHostMessage,
  encodeMessage,
  type GuestMessage,
  type HostMessage,
} from '../../src/net/protocol'
import type { LobbyState } from '../../src/sim/lobby'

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
      { t: 'lobby', request: { kind: 'setName', name: 'Theo' } },
      { t: 'lobby', request: { kind: 'pickApron', apron: null } },
      { t: 'lobby', request: { kind: 'pickApron', apron: 'orange' } },
      { t: 'lobby', request: { kind: 'setReady', ready: true } },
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
      '{"t":"toString"}',
      '{"t":"constructor"}',
      '{"__proto__":{"t":"hello","protocol":1,"build":"x"}}',
      'x'.repeat(NET_CONFIG.maxMessageChars + 1),
    ]
    for (const data of bad) expect(decodeGuestMessage(data)).toBeNull()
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
      { t: 'welcome', protocol: 1, build: '0.1.0', playerId: 'p2', lobby: LOBBY },
      { t: 'refused', reason: 'full', protocol: 1, build: '0.1.0' },
      { t: 'refused', reason: 'version', protocol: 2, build: '0.2.0' },
      { t: 'lobbyState', lobby: LOBBY },
      { t: 'start', lobby: LOBBY },
      { t: 'lobbyRejected', error: 'apronTaken' },
    ]
    for (const message of messages) {
      expect(decodeHostMessage(encodeMessage(message))).toEqual(message)
    }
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
          protocol: 1,
          build: 'x',
          playerId: 'p2',
          lobby: { players: [player] },
        })
      )
    ).toBeNull()
  })
})
