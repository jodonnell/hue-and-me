// @vitest-environment node
import { NET_CONFIG } from '../../src/net'
import { createRejoinTokens } from '../../src/session'
import { memoryStorage } from './netHelpers'

const token = (n: number) => n.toString(16).padStart(32, '0')

describe('rejoin tokens', () => {
  it('keep a token per room code', () => {
    const storage = memoryStorage()
    const tokens = createRejoinTokens(storage)
    tokens.set('ABC234', token(1))
    tokens.set('XYZ789', token(2))
    expect(createRejoinTokens(storage).get('ABC234')).toBe(token(1))
    tokens.set('ABC234', token(3))
    expect(tokens.get('ABC234')).toBe(token(3))
    tokens.remove('ABC234')
    expect(tokens.get('ABC234')).toBeNull()
    expect(tokens.get('XYZ789')).toBe(token(2))
  })

  it('forget the oldest rooms beyond the limit', () => {
    const tokens = createRejoinTokens(memoryStorage())
    const codes = Array.from(
      { length: NET_CONFIG.maxRejoinTokens + 2 },
      (_, i) => `ABCDE${NET_CONFIG.roomCodeAlphabet[i]}`
    )
    codes.forEach((code, i) => tokens.set(code, token(i)))
    expect(tokens.get(codes[0])).toBeNull()
    expect(tokens.get(codes[1])).toBeNull()
    expect(tokens.get(codes[codes.length - 1])).toBe(token(codes.length - 1))
  })

  it('ignore anything malformed in storage, and storage that fails', () => {
    const storage = memoryStorage()
    const tokens = createRejoinTokens(storage)
    for (const raw of ['nope', '{}', '[["ABC234"]]', '[["abc234","00"]]', '[["ABC234","XYZ"]]']) {
      storage.data.set(NET_CONFIG.rejoinTokenStorageKey, raw)
      expect(tokens.get('ABC234')).toBeNull()
    }
    const broken = createRejoinTokens({
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(() => broken.set('ABC234', token(1))).not.toThrow()
    expect(broken.get('ABC234')).toBeNull()
    expect(createRejoinTokens(null).get('ABC234')).toBeNull()
  })

  it('accept only tokens the host could have sent, and forget stored ones that are not', () => {
    const storage = memoryStorage()
    const tokens = createRejoinTokens(storage)
    tokens.set('ABC234', 'abcd')
    expect(tokens.get('ABC234')).toBeNull()
    storage.data.set(
      NET_CONFIG.rejoinTokenStorageKey,
      JSON.stringify([
        ['ABC234', 'abcd'],
        ['XYZ789', token(2)],
      ])
    )
    expect(tokens.get('ABC234')).toBeNull()
    expect(tokens.get('XYZ789')).toBe(token(2))
    expect(JSON.parse(storage.data.get(NET_CONFIG.rejoinTokenStorageKey)!)).toEqual([
      ['XYZ789', token(2)],
    ])
    storage.data.set(NET_CONFIG.rejoinTokenStorageKey, 'not json')
    expect(tokens.get('XYZ789')).toBeNull()
    expect(storage.data.get(NET_CONFIG.rejoinTokenStorageKey)).toBe('[]')
  })
})
