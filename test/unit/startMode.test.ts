import { hasStartParams, startModeFromUrl, withoutStartParams } from '../../src/ui/startMode'

const at = (query: string) => startModeFromUrl(`https://example.com/game/${query}`)

describe('start shortcuts in the address', () => {
  it('open the menu without any', () => {
    expect(at('')).toEqual({ kind: 'menu' })
    expect(at('?room=ABC234')).toEqual({ kind: 'menu' })
    expect(startModeFromUrl('not a url')).toEqual({ kind: 'menu' })
  })

  it('read ?solo', () => {
    expect(at('?solo')).toEqual({ kind: 'solo' })
    expect(at('?solo=')).toEqual({ kind: 'solo' })
    expect(at('?solo=1')).toEqual({ kind: 'solo' })
    expect(at('?solo=true')).toEqual({ kind: 'solo' })
    expect(at('?room=ABC234&solo')).toEqual({ kind: 'solo' })
  })

  it('read ?seat=1 and ?seat=2, over tabs or PeerJS', () => {
    expect(at('?seat=1')).toEqual({ kind: 'seat', seat: 1, net: 'tabs' })
    expect(at('?seat=2')).toEqual({ kind: 'seat', seat: 2, net: 'tabs' })
    expect(at('?seat=2&net=tabs')).toEqual({ kind: 'seat', seat: 2, net: 'tabs' })
    expect(at('?seat=1&net=peer')).toEqual({ kind: 'seat', seat: 1, net: 'peer' })
    expect(at('?net=peer&seat=2#x')).toEqual({ kind: 'seat', seat: 2, net: 'peer' })
  })

  it('fall back to the menu for unknown, repeated or conflicting values', () => {
    for (const query of [
      '?solo=yes',
      '?solo=0',
      '?solo&solo',
      '?seat',
      '?seat=',
      '?seat=0',
      '?seat=3',
      '?seat=01',
      '?seat=1.0',
      '?seat=one',
      '?seat=1&seat=2',
      '?seat=1&net=',
      '?seat=1&net=webrtc',
      '?seat=1&net=PEER',
      '?seat=1&net=constructor',
      '?seat=1&net=peer&net=peer',
      '?net=peer',
      '?solo&seat=1',
      '?solo&net=peer',
    ]) {
      expect(at(query), query).toEqual({ kind: 'menu' })
    }
  })

  it('can be removed from the address, leaving the rest', () => {
    const url = 'https://example.com/game/?seat=1&net=peer&room=ABC234&solo#top'
    expect(hasStartParams(url)).toBe(true)
    const cleaned = withoutStartParams(url)
    expect(cleaned).toBe('https://example.com/game/?room=ABC234#top')
    expect(hasStartParams(cleaned)).toBe(false)
    expect(hasStartParams('nope')).toBe(false)
  })
})
