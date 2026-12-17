import { CONFIG } from '@/src/sim'
import {
  brokeFromUrl,
  startCashFromUrl,
  dayLengthFromUrl,
  qualityFromUrl,
  improvementsFromUrl,
  posesFromUrl,
  seasonFromUrl,
  weatherFromUrl,
  devConfigFromUrl,
  hasStartParams,
  startDayFromUrl,
  orderSizeFromUrl,
  startModeFromUrl,
  stressCustomersFromUrl,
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

  it('read &tutorial with a seat or solo, and ?tutorial alone as the solo tutorial', () => {
    expect(at('?tutorial')).toEqual({ kind: 'solo', tutorial: true })
    expect(at('?solo&tutorial=1')).toEqual({ kind: 'solo', tutorial: true })
    expect(at('?seat=1&tutorial')).toEqual({ kind: 'seat', seat: 1, net: 'tabs', tutorial: true })
    expect(at('?seat=2&net=peer&tutorial')).toEqual({
      kind: 'seat',
      seat: 2,
      net: 'peer',
      tutorial: true,
    })
    for (const query of [
      '?tutorial=no',
      '?tutorial&tutorial',
      '?tutorial&net=peer',
      '?solo&seat=1&tutorial',
    ]) {
      expect(at(query)).toEqual({ kind: 'menu' })
    }
    expect(withoutStartParams('https://example.com/?seat=1&tutorial&room=X')).toBe(
      'https://example.com/?room=X'
    )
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
    expect(dev.customers.queuePatienceSeconds).toBe(CONFIG.customers.queuePatienceSeconds)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(devConfigFromUrl('https://example.com/?seat=1', true)).toBe(CONFIG)
  })
})

describe('dev day shortcuts', () => {
  it('read &day= and &daylen= in range, once each', () => {
    const url = (query: string) => `https://example.com/?seat=1${query}`
    expect(startDayFromUrl(url('&day=4'))).toBe(4)
    expect(dayLengthFromUrl(url('&daylen=30'))).toBe(30)
    for (const bad of ['&day=0', '&day=1000', '&day=2&day=3', '&day=x', '&day=-1', '&day=01']) {
      expect(startDayFromUrl(url(bad)), bad).toBeNull()
    }
    for (const bad of ['&daylen=9', '&daylen=601', '&daylen=1.5', '&daylen=']) {
      expect(dayLengthFromUrl(url(bad)), bad).toBeNull()
    }
  })

  it('change the config only in dev builds, and leave with the other shortcuts', () => {
    const url = 'https://example.com/?solo&day=6&daylen=40'
    const dev = devConfigFromUrl(url, true)
    expect(dev.debug.startDay).toBe(6)
    expect(dev.days.openSeconds).toBe(40)
    expect(dev.days.afterHoursSeconds).toBe(10)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(
      devConfigFromUrl('https://example.com/?solo&daylen=600', true).days.afterHoursSeconds
    ).toBe(CONFIG.days.afterHoursSeconds)
    expect(withoutStartParams(url)).toBe('https://example.com/')
    expect(hasStartParams('https://example.com/?daylen=40')).toBe(true)
  })

  it('starts with &cash= dollars in dev builds only (to try buying machines)', () => {
    const url = 'https://example.com/?seat=1&cash=5000'
    expect(startCashFromUrl(url)).toBe(5000)
    for (const bad of ['&cash=0', '&cash=1000000', '&cash=x', '&cash=1&cash=2']) {
      expect(startCashFromUrl(`https://example.com/?solo${bad}`), bad).toBeNull()
    }
    expect(devConfigFromUrl(url, true).pricing.startingCash).toBe(5000)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(withoutStartParams(url)).toBe('https://example.com/')
  })

  it('starts broke with &broke in dev builds only (to try the supplier credit)', () => {
    const url = 'https://example.com/?solo&broke'
    expect(brokeFromUrl(url)).toBe(true)
    expect(brokeFromUrl('https://example.com/?solo&broke=1')).toBe(true)
    expect(brokeFromUrl('https://example.com/?solo&broke=no')).toBe(false)
    expect(brokeFromUrl('https://example.com/?solo&broke&broke')).toBe(false)
    expect(devConfigFromUrl(url, true).debug.startBroke).toBe(true)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(withoutStartParams(url)).toBe('https://example.com/')
  })

  it('keeps &stress=N customers in the store in dev builds only (to measure the frame rate)', () => {
    const url = 'https://example.com/?solo&stress=30&daylen=600'
    expect(stressCustomersFromUrl(url)).toBe(30)
    for (const bad of ['&stress=0', '&stress=61', '&stress=x', '&stress=1&stress=2']) {
      expect(stressCustomersFromUrl(`https://example.com/?solo${bad}`), bad).toBeNull()
    }
    expect(devConfigFromUrl(url, true).debug.stressCustomers).toBe(30)
    expect(devConfigFromUrl(url, false)).toBe(CONFIG)
    expect(CONFIG.debug.stressCustomers).toBe(0)
    expect(withoutStartParams(url)).toBe('https://example.com/')
  })
})

describe('posesFromUrl', () => {
  it('is on only when asked for, once', () => {
    expect(posesFromUrl('http://x.test/?solo&poses')).toBe(true)
    expect(posesFromUrl('http://x.test/?solo&poses=1')).toBe(true)
    for (const url of ['http://x.test/?solo', 'http://x.test/?poses=frogs', 'not a url']) {
      expect(posesFromUrl(url)).toBe(false)
    }
    expect(posesFromUrl('http://x.test/?poses&poses')).toBe(false)
  })
})

describe('weatherFromUrl', () => {
  it('reads a weather there is, and nothing else', () => {
    expect(weatherFromUrl('http://x.test/?solo&weather=snow')).toBe('snow')
    for (const url of ['http://x.test/?solo', 'http://x.test/?weather=frogs', 'not a url']) {
      expect(weatherFromUrl(url)).toBeNull()
    }
  })
})

describe('seasonFromUrl', () => {
  it('reads a season there is, and nothing else', () => {
    expect(seasonFromUrl('http://x.test/?solo&season=winter')).toBe('winter')
    for (const url of ['http://x.test/?solo', 'http://x.test/?season=monsoon', 'not a url']) {
      expect(seasonFromUrl(url)).toBeNull()
    }
  })
})

describe('improvementsFromUrl', () => {
  it('reads a count of improvements, and nothing else', () => {
    expect(improvementsFromUrl('http://x.test/?solo&improvements=0')).toBe(0)
    expect(improvementsFromUrl('http://x.test/?solo&improvements=8')).toBe(8)
    for (const query of [
      '',
      '&improvements',
      '&improvements=-1',
      '&improvements=100',
      '&improvements=2&improvements=3',
    ]) {
      expect(improvementsFromUrl(`http://x.test/?solo${query}`)).toBeNull()
    }
    expect(improvementsFromUrl('not a url')).toBeNull()
  })
})

describe('qualityFromUrl', () => {
  it('reads a step of the quality, and nothing else', () => {
    expect(qualityFromUrl('http://x.test/?solo&quality=0')).toBe(0)
    expect(qualityFromUrl('http://x.test/?solo&quality=4')).toBe(4)
    for (const query of ['', '&quality', '&quality=5', '&quality=-1', '&quality=1&quality=2']) {
      expect(qualityFromUrl(`http://x.test/?solo${query}`)).toBeNull()
    }
    expect(qualityFromUrl('not a url')).toBeNull()
  })
})
