import {
  TransportError,
  connectTimeoutMessage,
  describeConnectionError,
  peerErrorCode,
  type TransportErrorCode,
} from '../../src/net'

describe('connection error messages', () => {
  it('explain a failed direct connection and point to the TURN setup', () => {
    const message = describeConnectionError(
      new TransportError(
        'negotiationFailed',
        'Negotiation of connection to hue-and-me-ABC234 failed.'
      ),
      { role: 'guest', roomCode: 'ABC234' }
    )
    expect(message).toMatch(/Found room ABC234, but your two networks couldn't connect directly/)
    expect(message).toMatch(/another network/)
    expect(message).toMatch(/Online play settings.*README/)
    expect(message).not.toMatch(/Negotiation/)
  })

  it('have a plain message for every code', () => {
    const codes: TransportErrorCode[] = [
      'idTaken',
      'peerUnavailable',
      'network',
      'server',
      'negotiationFailed',
      'unsupported',
      'other',
    ]
    for (const code of codes) {
      for (const role of ['host', 'guest'] as const) {
        const message = describeConnectionError(new TransportError(code, 'raw detail'), {
          role,
          roomCode: 'ABC234',
        })
        expect(message.length).toBeGreaterThan(20)
      }
    }
    expect(
      describeConnectionError(new TransportError('peerUnavailable', 'x'), {
        role: 'guest',
        roomCode: 'ABC234',
      })
    ).toMatch(/No room with code ABC234 is open/)
    expect(
      describeConnectionError(new TransportError('idTaken', 'x'), {
        role: 'host',
        roomCode: 'ABC234',
        fixedCode: true,
      })
    ).toBe('Room ABC234 is already open in another tab or window.')
    expect(describeConnectionError(new TransportError('idTaken', 'x'), { role: 'host' })).toMatch(
      /free room code/
    )
    expect(connectTimeoutMessage('ABC234')).toMatch(/in time.*connect directly/)
  })

  it("map PeerJS's error types", () => {
    expect(peerErrorCode('negotiation-failed')).toBe('negotiationFailed')
    expect(peerErrorCode('peer-unavailable')).toBe('peerUnavailable')
    expect(peerErrorCode('unavailable-id')).toBe('idTaken')
    expect(peerErrorCode('network')).toBe('network')
    expect(peerErrorCode('server-error')).toBe('network')
    expect(peerErrorCode('socket-error')).toBe('network')
    expect(peerErrorCode('socket-closed')).toBe('network')
    expect(peerErrorCode('disconnected')).toBe('network')
    expect(peerErrorCode('invalid-key')).toBe('server')
    expect(peerErrorCode('ssl-unavailable')).toBe('server')
    expect(peerErrorCode('browser-incompatible')).toBe('unsupported')
    expect(peerErrorCode('webrtc')).toBe('other')
    expect(peerErrorCode('toString')).toBe('other')
  })
})
