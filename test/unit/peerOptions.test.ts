// @vitest-environment node
import { DEFAULT_PEER_OPTIONS, readPeerOptions } from '../../src/net/peerOptions'

describe('readPeerOptions', () => {
  it('defaults to the public PeerJS broker and PeerJS ICE servers', () => {
    expect(readPeerOptions({})).toEqual({ options: DEFAULT_PEER_OPTIONS, problems: [] })
    expect(DEFAULT_PEER_OPTIONS).toMatchObject({ host: '0.peerjs.com', port: 443, secure: true })
    expect(DEFAULT_PEER_OPTIONS.iceServers).toBeNull()
  })

  it('reads a self-hosted broker and custom ICE servers', () => {
    const ice = [
      { urls: 'stun:stun.example.com:3478' },
      { urls: ['turn:turn.example.com'], username: 'u', credential: 'c' },
    ]
    const { options, problems } = readPeerOptions({
      VITE_PEER_HOST: 'peer.example.com',
      VITE_PEER_PORT: '9000',
      VITE_PEER_PATH: '/myapp',
      VITE_PEER_SECURE: 'false',
      VITE_PEER_KEY: 'secret',
      VITE_ICE_SERVERS: JSON.stringify(ice),
    })
    expect(problems).toEqual([])
    expect(options).toEqual({
      host: 'peer.example.com',
      port: 9000,
      path: '/myapp',
      secure: false,
      key: 'secret',
      iceServers: ice,
    })
  })

  it('keeps defaults for values that do not parse, and says why', () => {
    const { options, problems } = readPeerOptions({
      VITE_PEER_PORT: 'eighty',
      VITE_PEER_SECURE: 'maybe',
      VITE_ICE_SERVERS: '[{"url":"stun:x"}]',
    })
    expect(options).toEqual(DEFAULT_PEER_OPTIONS)
    expect(problems).toHaveLength(3)
  })

  it('treats blank values as unset', () => {
    expect(readPeerOptions({ VITE_PEER_HOST: '  ', VITE_ICE_SERVERS: '' }).options).toEqual(
      DEFAULT_PEER_OPTIONS
    )
  })
})
