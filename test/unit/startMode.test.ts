import { CONFIG } from '@/src/sim'
import {
  devConfigFromUrl,
  hasStartParams,
  orderSizeFromUrl,
  startModeFromUrl,
  withoutStartParams,
} from '../../src/ui/startMode'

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

  it('also removes the dev order size', () => {
    const url = 'https://example.com/?seat=2&orders=1-2'
    expect(withoutStartParams(url)).toBe('https://example.com/')
    expect(hasStartParams('https://example.com/?orders=2')).toBe(true)
  })
})

describe('dev order size (&orders=)', () => {
  const at = (query: string) => orderSizeFromUrl(`https://example.com/${query}`)

  it('reads one size or a range of 1 to 3 cans', () => {
    expect(at('?seat=1&orders=2')).toEqual({ min: 2, max: 2 })
    expect(at('?solo&orders=1-3')).toEqual({ min: 1, max: 3 })
    expect(at('?orders=1')).toEqual({ min: 1, max: 1 })
  })

  it('ignores missing, repeated and invalid sizes', () => {
    for (const query of [
      '?seat=1',
      '?orders=',
      '?orders=0',
      '?orders=4',
      '?orders=2-1',
      '?orders=1-4',
      '?orders=1.5',
      '?orders=two',
      '?orders=1&orders=2',
      '?orders=12',
    ]) {
      expect(at(query), query).toBeNull()
    }
    expect(orderSizeFromUrl('not a url')).toBeNull()
  })

  it('changes the config only in dev builds', () => {
    const url = 'https://example.com/?seat=1&orders=1-2'
    const dev = devConfigFromUrl(url, true)
    expect(dev.customers.orderSize).toEqual({ min: 1, max: 2 })
    expect(dev.customers.arrivalIntervalSeconds).toEqual(CONFIG.customers.arrivalIntervalSeconds)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(devConfigFromUrl('https://example.com/?seat=1', true)).toBe(CONFIG)
  })
})
