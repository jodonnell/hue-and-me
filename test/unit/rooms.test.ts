// @vitest-environment node
import { NET_CONFIG } from '../../src/net/config'
import {
  generateRoomCode,
  inviteUrl,
  parseRoomCode,
  peerIdForRoom,
  roomCodeFromUrl,
  withoutRoomParam,
} from '../../src/net/rooms'

describe('room codes', () => {
  it('are six characters from an alphabet without look-alikes', () => {
    expect(NET_CONFIG.roomCodeLength).toBe(6)
    for (const banned of '0O1IL') expect(NET_CONFIG.roomCodeAlphabet).not.toContain(banned)
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode()
      expect(code).toMatch(new RegExp(`^[${NET_CONFIG.roomCodeAlphabet}]{6}$`))
    }
  })

  it('skips random bytes that would bias the alphabet', () => {
    const alphabet = NET_CONFIG.roomCodeAlphabet
    let call = 0
    const code = generateRoomCode((bytes) => {
      // First batch: all biased bytes (255); second batch: index 2 then zeros.
      bytes.fill(call++ === 0 ? 255 : 0)
      if (call === 2) bytes[0] = 2
    })
    expect(code).toBe(alphabet[2] + alphabet[0].repeat(5))
  })

  it('derives the host peer id', () => {
    expect(peerIdForRoom('ABC234')).toBe('hue-and-me-ABC234')
  })

  it('parses typed codes leniently but rejects invalid ones', () => {
    expect(parseRoomCode(' abc-234 ')).toBe('ABC234')
    expect(parseRoomCode('ABC 234')).toBe('ABC234')
    expect(parseRoomCode('ABC23')).toBeNull()
    expect(parseRoomCode('ABC2345')).toBeNull()
    expect(parseRoomCode('ABC10O')).toBeNull()
    expect(parseRoomCode('ABC23!')).toBeNull()
    expect(parseRoomCode('A'.repeat(1000))).toBeNull()
  })
})

describe('invite links', () => {
  it('put the code in ?room= and drop other query and hash', () => {
    expect(inviteUrl('https://example.com/game/?x=1#top', 'ABC234')).toBe(
      'https://example.com/game/?room=ABC234'
    )
  })

  it('read the code back, ignoring bad values', () => {
    expect(roomCodeFromUrl('https://example.com/game/?room=abc234')).toBe('ABC234')
    expect(roomCodeFromUrl('https://example.com/game/?room=nope')).toBeNull()
    expect(roomCodeFromUrl('https://example.com/game/')).toBeNull()
    expect(roomCodeFromUrl('not a url')).toBeNull()
  })

  it('can be removed from the address', () => {
    expect(withoutRoomParam('https://example.com/game/?room=ABC234&x=1')).toBe(
      'https://example.com/game/?x=1'
    )
  })
})
