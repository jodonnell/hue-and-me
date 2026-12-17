import {
  SOUND_CONFIG,
  createSignalChannel,
  createSoundDirector,
  effectsGain,
  musicGain,
  signalCues,
  soundCues,
  type SignalFeed,
  type SoundCueKind,
  type SoundOutput,
} from '@/src/session'
import {
  CONFIG,
  secondsToTicks,
  baseShakeTicks,
  shakeTicks,
  tick,
  type Can,
  type Customer,
  type GameState,
  type MoneyEvent,
} from '@/src/sim'
import { mixedBaseContents } from '@/src/sim/cans'
import { gameWithPlayers, openGame, testCan } from './simHelpers'

const SCALE = CONFIG.positionScale
const NO_PAINT = { white: 0, yellow: 0, blue: 0, red: 0, black: 0 }

function customer(id: string, patch: Partial<Customer> = {}): Customer {
  return {
    id,
    look: 0,
    x: 3 * SCALE,
    y: 9 * SCALE,
    tile: { x: 3, y: 9 },
    facingX: 0,
    facingY: -1,
    moving: false,
    phase: 'queueing',
    patience: 900,
    patienceTotal: 900,
    ordering: null,
    orderNumber: null,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

const later = (state: GameState, patch: Partial<GameState>, ticks = 1): GameState => ({
  ...state,
  ...patch,
  tick: state.tick + ticks,
})

const kinds = (cues: { kind: SoundCueKind }[]) => cues.map((c) => c.kind)

const base = { ...openGame(1), tick: 100 }
const inHands = (id: string, who: 'p1' | 'p2', patch: Partial<Can> = {}) =>
  testCan(id, { kind: 'player', playerId: who }, { sheen: 'matte', ...patch })
const inSlot = (id: string, stationId: string, patch: Partial<Can> = {}) =>
  testCan(id, { kind: 'slot', stationId, slot: 0 }, { sheen: 'matte', ...patch })

describe('sound cues from state changes', () => {
  it('stays quiet with no previous state, the same state or an older one', () => {
    const next = later(base, { customers: [customer('customer-1')] })
    expect(soundCues(null, next, 'p1')).toEqual([])
    expect(soundCues(next, next, 'p1')).toEqual([])
    expect(soundCues(next, base, 'p1')).toEqual([])
  })

  it('rings the door bell for each customer coming in, once per customer', () => {
    const one = later(base, { customers: [customer('customer-1')] })
    expect(soundCues(base, one, 'p1')).toEqual([
      { kind: 'doorBell', source: 'shared', key: 'arrive:customer-1' },
    ])
    const two = later(one, { customers: [customer('customer-1'), customer('customer-2')] })
    expect(soundCues(one, two, 'p2')).toEqual([
      { kind: 'doorBell', source: 'shared', key: 'arrive:customer-2' },
    ])
  })

  it('sounds a new order, an impatient customer and one walking out unserved', () => {
    const waiting = customer('customer-1', { phase: 'waiting', orderNumber: 1 })
    const prev = later(base, { customers: [waiting] })
    const order = {
      number: 1,
      customerId: 'customer-1',
      items: [{ color: 'BLU-02', sheen: 'matte' as const, amount: 400, status: 'toDo' as const }],
      placedTick: 101,
      status: 'open' as const,
      claims: [],
      takenBy: null,
    }
    expect(kinds(soundCues(prev, later(prev, { orders: [order] }), 'p1'))).toEqual(['orderTaken'])

    const impatient = { ...waiting, patience: 300 }
    expect(soundCues(prev, later(prev, { customers: [impatient] }), 'p1')).toEqual([
      { kind: 'impatience', source: 'shared', key: 'impatient:customer-1:1' },
    ])
    // Getting angrier still is quiet until they walk out.
    const angry = later(prev, { customers: [{ ...waiting, patience: 100 }] })
    expect(soundCues(later(prev, { customers: [impatient] }), angry, 'p1')).toEqual([])

    const gone = { ...waiting, phase: 'leaving' as const, exit: 'angry' as const }
    expect(kinds(soundCues(prev, later(prev, { customers: [gone] }), 'p1'))).toEqual([
      'customerLeft',
    ])
    // A happy customer leaving makes no sound of their own (the sale did).
    const happy = { ...waiting, phase: 'leaving' as const, exit: 'happy' as const }
    expect(soundCues(prev, later(prev, { customers: [happy] }), 'p1')).toEqual([])
  })

  it('rings up sales and tips, each payment once', () => {
    const pay = (id: number, kind: MoneyEvent['kind']): MoneyEvent => ({
      id,
      tick: 101,
      amount: 20,
      kind,
      x: 0,
      y: 0,
    })
    const paid = later(base, { moneyEvents: [pay(1, 'sale'), pay(2, 'tip')] })
    expect(soundCues(base, paid, 'p1')).toEqual([
      { kind: 'sale', source: 'shared', key: 'money:1' },
      { kind: 'tip', source: 'shared', key: 'money:2' },
    ])
    const walkOut = later(paid, { moneyEvents: [pay(2, 'tip'), pay(3, 'walkOut')] })
    // The walk-out bonus is a tip.
    expect(kinds(soundCues(paid, walkOut, 'p1'))).toEqual(['tip'])
  })

  it("tells this player's own can handling from the partner's", () => {
    // A new can from the supply: picked up.
    const mine = later(base, { cans: [inHands('can-1', 'p1', { sheen: null })] })
    expect(soundCues(base, mine, 'p1')).toEqual([{ kind: 'pickup', source: 'self' }])
    expect(soundCues(base, mine, 'p2')).toEqual([{ kind: 'pickup', source: 'partner' }])
    // Set down on the counter, picked up again.
    const down = later(mine, { cans: [inSlot('can-1', 'front-counter', { sheen: null })] })
    expect(soundCues(mine, down, 'p2')).toEqual([{ kind: 'place', source: 'partner' }])
    const up = later(down, { cans: [inHands('can-1', 'p2')] })
    expect(soundCues(down, up, 'p2')).toEqual([{ kind: 'pickup', source: 'self' }])
  })

  it('pours, lids, taps, seals, shakes and finishes', () => {
    const full = { ounces: { white: 4, yellow: 0, blue: 0, red: 0, black: 0 } }
    const mixing = later(base, { cans: [inSlot('can-1', 'mixer-1', { state: 'mixing' })] })
    const poured = later(mixing, {
      cans: [
        inSlot('can-1', 'mixer-1', {
          state: 'mixing',
          ounces: { white: 1, yellow: 0, blue: 0, red: 0, black: 0 },
        }),
      ],
    })
    expect(soundCues(mixing, poured, 'p1')).toEqual([{ kind: 'pour', source: 'shared' }])
    // 8.1: a scoop of matting powder at the base station sounds like a pour too.
    const atBase = later(base, {
      cans: [inSlot('can-2', 'base-station', { sheen: null, state: 'base', water: 100 })],
    })
    const scooped = later(atBase, {
      cans: [
        inSlot('can-2', 'base-station', { sheen: null, state: 'base', water: 100, scoops: 1 }),
      ],
    })
    expect(soundCues(atBase, scooped, 'p1')).toEqual([{ kind: 'pour', source: 'shared' }])

    const carried = later(base, { cans: [inHands('can-1', 'p1', { ...full, state: 'mixing' })] })
    const lidded = later(carried, {
      cans: [inSlot('can-1', 'lid-station-1', { ...full, state: 'looseLid' })],
    })
    expect(soundCues(carried, lidded, 'p1')).toEqual([
      { kind: 'lid', source: 'self', key: 'lid:can-1' },
    ])

    // Taps follow the mallet (one every quarter second of hammering), not every tick.
    const tap = secondsToTicks(SOUND_CONFIG.hammerTapSeconds, CONFIG)
    const hammered = (ticks: number) =>
      later(lidded, {
        cans: [
          inSlot('can-1', 'lid-station-1', { ...full, state: 'hammering', hammerTicks: ticks }),
        ],
      })
    expect(soundCues(hammered(1), hammered(tap - 1), 'p1')).toEqual([])
    expect(soundCues(hammered(tap - 1), hammered(tap), 'p1')).toEqual([
      { kind: 'hammer', source: 'shared' },
    ])
    const sealed = later(hammered(tap * 3), {
      cans: [inSlot('can-1', 'lid-station-1', { ...full, state: 'sealed', hammerTicks: tap * 4 })],
    })
    expect(kinds(soundCues(hammered(tap * 3), sealed, 'p1'))).toEqual(['sealed'])

    const toShaker = later(base, { cans: [inHands('can-1', 'p2', { ...full, state: 'sealed' })] })
    const shaking = (ticks: number) =>
      later(toShaker, {
        cans: [inSlot('can-1', 'shaker-1', { ...full, state: 'shaking', shakeTicks: ticks })],
      })
    expect(soundCues(toShaker, shaking(0), 'p1')).toEqual([
      { kind: 'shakerStart', source: 'partner', key: 'shake:can-1' },
    ])
    // A soft rattle every few seconds while it runs; a ding when it's done.
    const rattle = secondsToTicks(SOUND_CONFIG.shakerRattleSeconds, CONFIG)
    expect(soundCues(shaking(1), shaking(2), 'p1')).toEqual([])
    expect(kinds(soundCues(shaking(rattle - 1), shaking(rattle), 'p1'))).toEqual(['shakerRattle'])
    const done = shakeTicks(CONFIG)
    expect(soundCues(shaking(done - 1), shaking(done), 'p1')).toEqual([
      { kind: 'shakerDone', source: 'shared', key: 'shaken:can-1' },
    ])
  })

  it('sloshes an open base round in its short run, then dings (8.3)', () => {
    const unmixed = { ...mixedBaseContents('matte'), state: 'base' as const }
    const toShaker = later(base, { cans: [inHands('can-1', 'p1', unmixed)] })
    const mixing = (ticks: number) =>
      later(toShaker, {
        cans: [
          inSlot('can-1', 'shaker-1', { ...unmixed, state: 'baseShaking', shakeTicks: ticks }),
        ],
      })
    expect(soundCues(toShaker, mixing(0), 'p1')).toEqual([
      { kind: 'shakerStart', source: 'self', key: 'shake:can-1' },
    ])
    const slosh = secondsToTicks(SOUND_CONFIG.baseSloshSeconds, CONFIG)
    expect(slosh).toBeLessThan(baseShakeTicks(CONFIG))
    expect(soundCues(mixing(1), mixing(2), 'p1')).toEqual([])
    // A slosh, not the paint shake's rattle.
    expect(kinds(soundCues(mixing(slosh - 1), mixing(slosh), 'p1'))).toEqual(['baseSlosh'])
    const done = baseShakeTicks(CONFIG)
    expect(soundCues(mixing(done - 1), mixing(done), 'p1')).toEqual([
      { kind: 'shakerDone', source: 'shared', key: 'shaken:can-1' },
    ])
  })

  it('thuds when paint is wasted (the bin, pouring out), not when a can is sold', () => {
    const holding = later(base, { cans: [inHands('can-1', 'p1')] })
    const wasted = (state: GameState) => ({ ...state.stats, waste: state.stats.waste + 5 })
    expect(soundCues(holding, later(holding, { cans: [], stats: wasted(holding) }), 'p1')).toEqual([
      { kind: 'trash', source: 'self' },
    ])
    // Poured out at the mixer: the can stays, the paint is waste.
    const inMixer = later(base, {
      cans: [inSlot('can-1', 'mixer-1', { state: 'mixing', ounces: { ...NO_PAINT, white: 2 } })],
    })
    const emptied = later(inMixer, {
      cans: [inSlot('can-1', 'mixer-1')],
      stats: wasted(inMixer),
    })
    expect(kinds(soundCues(inMixer, emptied, 'p1'))).toEqual(['trash'])
    const sold = later(holding, {
      cans: [],
      moneyEvents: [{ id: 1, tick: 102, amount: 20, kind: 'sale', x: 0, y: 0 }],
    })
    expect(kinds(soundCues(holding, sold, 'p1'))).toEqual(['sale'])
    // A can gone with no waste and no sale (a customer collecting it) doesn't thud.
    expect(soundCues(holding, later(holding, { cans: [] }), 'p1')).toEqual([])
  })

  it('sounds the lid once, also when an auto-lid hammer gets further in the same tick', () => {
    const full = { ounces: { ...NO_PAINT, white: 4 } }
    const carried = later(base, { cans: [inHands('can-1', 'p1', { ...full, state: 'mixing' })] })
    const hammering = later(carried, {
      cans: [inSlot('can-1', 'lid-station-1', { ...full, state: 'hammering', hammerTicks: 1 })],
    })
    expect(kinds(soundCues(carried, hammering, 'p1'))).toEqual(['lid'])
  })

  it('is quiet about cans outside working hours (the review at the results)', () => {
    const results = { ...base, day: { ...base.day, phase: 'results' as const } }
    const prev = later(results, { cans: [inSlot('can-1', 'shelf-1')] })
    expect(soundCues(prev, later(prev, { cans: [] }), 'p1')).toEqual([])
  })

  it('warns once as a supply runs low, and again when it runs out', () => {
    const stock = (emptyCans: number) => ({ ...base.stock, emptyCans })
    const plenty = later(base, { stock: stock(10) })
    const low = later(plenty, { stock: stock(CONFIG.lowStock.emptyCans) })
    expect(soundCues(plenty, low, 'p1')).toEqual([{ kind: 'stockWarning', source: 'shared' }])
    expect(soundCues(low, later(low, { stock: stock(1) }), 'p1')).toEqual([])
    expect(kinds(soundCues(low, later(low, { stock: stock(0) }), 'p1'))).toEqual(['stockWarning'])
  })

  it('warns as a front supply runs low and out, as for the warehouse (5.10)', () => {
    const front = (emptyCans: number) => ({ ...base.front, emptyCans })
    const full = later(base, { front: front(CONFIG.front.emptyCans) })
    const low = later(full, { front: front(CONFIG.front.low.emptyCans) })
    expect(soundCues(full, low, 'p1')).toEqual([{ kind: 'stockWarning', source: 'shared' }])
    expect(soundCues(low, later(low, { front: front(1) }), 'p1')).toEqual([])
    expect(kinds(soundCues(low, later(low, { front: front(0) }), 'p1'))).toEqual(['stockWarning'])
    // Filling it back up is quiet.
    expect(soundCues(low, later(low, { front: front(CONFIG.front.emptyCans) }), 'p1')).toEqual([])
  })

  it('marks the day: opening, closing time, lights out, purchases and unlocks', () => {
    const before = { ...base, day: { ...base.day, phase: 'beforeOpening' as const } }
    const at = (phase: GameState['day']['phase']) =>
      later(before, { day: { ...before.day, phase } })
    expect(soundCues(before, at('open'), 'p1')).toEqual([
      { kind: 'opening', source: 'shared', key: 'open:1' },
    ])
    expect(kinds(soundCues(at('open'), at('afterHours'), 'p1'))).toEqual(['closing'])
    expect(kinds(soundCues(at('afterHours'), at('lightsOut'), 'p1'))).toEqual(['lightsOut'])
    expect(soundCues(at('lightsOut'), at('results'), 'p1')).toEqual([])

    const bought = later(at('results'), {
      stats: { ...base.stats, spentOnCans: base.stats.spentOnCans + 3 },
      day: { ...before.day, number: 2, newUnlocks: ['early'] },
    })
    expect(kinds(soundCues(at('results'), bought, 'p1'))).toEqual(['purchase', 'unlock'])
  })

  it('sounds new pings and quick messages, mine and the partner’s', () => {
    let now = 0
    const channel = createSignalChannel({ selfId: 'p1', now: () => now })
    channel.send({ kind: 'ping' }, base)
    const first = signalCues(channel.board.getFeed(), 0)
    expect(first.cues).toEqual([{ kind: 'ping', source: 'self' }])
    now = 2000
    channel.receive({ kind: 'message', message: 'needHelp', target: null }, base, false)
    const second = signalCues(channel.board.getFeed(), first.lastId)
    expect(second.cues).toEqual([{ kind: 'message', source: 'partner' }])
    expect(signalCues(channel.board.getFeed(), second.lastId).cues).toEqual([])
  })
})

/** A sound output that records what it's asked to play. */
function fakeOutput() {
  const played: { kind: SoundCueKind; volume: number }[] = []
  const volumes: number[] = []
  const output: SoundOutput = {
    setVolume: (gain) => volumes.push(gain),
    play: (kind, volume) => played.push({ kind, volume }),
  }
  return { output, played, volumes }
}

const NO_SIGNALS: SignalFeed = { entries: [], note: null }

describe('sound director', () => {
  const arrived = (state: GameState, n: number, ticks = 1) =>
    later(state, { customers: [...state.customers, customer(`customer-${n}`)] }, ticks)

  it('plays at the effects volume, and nothing when muted', () => {
    expect(effectsGain({ masterVolume: 100, effectsVolume: 100, muted: false })).toBe(1)
    expect(effectsGain({ masterVolume: 50, effectsVolume: 100, muted: false })).toBeCloseTo(0.25)
    expect(effectsGain({ masterVolume: 80, effectsVolume: 0, muted: false })).toBe(0)
    expect(effectsGain({ masterVolume: 100, effectsVolume: 100, muted: true })).toBe(0)
    expect(musicGain({ masterVolume: 100, musicVolume: 50, muted: false })).toBeCloseTo(0.25)

    const { output, played, volumes } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p1' })
    director.update({ state: base, signals: NO_SIGNALS, gain: 0.5, now: 0 })
    const one = arrived(base, 1)
    director.update({ state: one, signals: NO_SIGNALS, gain: 0.5, now: 50 })
    expect(volumes).toEqual([0.5])
    expect(played).toEqual([{ kind: 'doorBell', volume: SOUND_CONFIG.cues.doorBell.volume }])

    // Muted: nothing plays, and unmuting later doesn't replay what was missed.
    const two = arrived(one, 2)
    director.update({ state: two, signals: NO_SIGNALS, gain: 0, now: 1000 })
    director.update({ state: two, signals: NO_SIGNALS, gain: 0.5, now: 2000 })
    expect(volumes).toEqual([0.5, 0, 0.5])
    expect(played).toHaveLength(1)
  })

  it("plays the partner's actions a little quieter", () => {
    const { output, played } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p2' })
    director.update({ state: base, signals: NO_SIGNALS, gain: 1, now: 0 })
    const taken = later(base, { cans: [inHands('can-1', 'p1', { sheen: null })] })
    director.update({ state: taken, signals: NO_SIGNALS, gain: 1, now: 100 })
    expect(played).toEqual([
      {
        kind: 'pickup',
        volume: SOUND_CONFIG.cues.pickup.volume * SOUND_CONFIG.partnerVolume,
      },
    ])
  })

  it('is silent on the first state (joining or rejoining a game mid-day)', () => {
    const { output, played } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p2' })
    const busy = arrived(arrived(base, 1), 2)
    director.update({ state: busy, signals: NO_SIGNALS, gain: 1, now: 0 })
    director.update({ state: later(busy, {}), signals: NO_SIGNALS, gain: 1, now: 16 })
    expect(played).toEqual([])
  })

  it('never repeats an event for old, repeated or caught-up states', () => {
    const { output, played } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p1' })
    const one = arrived(base, 1)
    const feed = (state: GameState, now: number) =>
      director.update({ state, signals: NO_SIGNALS, gain: 1, now })
    feed(base, 0)
    feed(one, 1000)
    // The same state again, an older one (a late snapshot), then the newer one again.
    feed(one, 2000)
    feed(base, 3000)
    feed(one, 4000)
    expect(kinds(played)).toEqual(['doorBell'])

    // Catching up several ticks at once (a burst of snapshots): each event once, one sound per
    // kind however many happened.
    const burst = arrived(arrived(arrived(one, 2), 3), 4, 5)
    feed(burst, 5000)
    expect(kinds(played)).toEqual(['doorBell', 'doorBell'])

    // Far ahead (a hidden tab, a reconnect): taken in silently as the new starting point.
    const far = arrived(burst, 5, SOUND_CONFIG.maxGapTicks + 1)
    feed(far, 6000)
    expect(kinds(played)).toEqual(['doorBell', 'doorBell'])
    feed(arrived(far, 6), 7000)
    expect(kinds(played)).toEqual(['doorBell', 'doorBell', 'doorBell'])
  })

  it('rate-limits each sound (hammer taps no faster than the mallet)', () => {
    const { output, played } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p1' })
    const tap = secondsToTicks(SOUND_CONFIG.hammerTapSeconds, CONFIG)
    const hammered = (ticks: number) =>
      later(base, {
        tick: base.tick + ticks,
        cans: [inSlot('can-1', 'lid-station-1', { state: 'hammering', hammerTicks: ticks })],
      })
    director.update({ state: hammered(0), signals: NO_SIGNALS, gain: 1, now: 0 })
    director.update({ state: hammered(tap), signals: NO_SIGNALS, gain: 1, now: 250 })
    // Another tap too soon after (a catch-up): dropped.
    director.update({
      state: hammered(tap * 2),
      signals: NO_SIGNALS,
      gain: 1,
      now: 250 + SOUND_CONFIG.cues.hammer.minGapMs - 1,
    })
    director.update({ state: hammered(tap * 3), signals: NO_SIGNALS, gain: 1, now: 750 })
    expect(kinds(played)).toEqual(['hammer', 'hammer'])
    expect(SOUND_CONFIG.cues.hammer.volume).toBeLessThan(SOUND_CONFIG.cues.place.volume)
    expect(SOUND_CONFIG.cues.shakerRattle.volume).toBeLessThan(SOUND_CONFIG.cues.hammer.volume)
  })

  it('plays pings and quick messages from the board, not the ones already there', () => {
    let now = 0
    const channel = createSignalChannel({ selfId: 'p1', now: () => now })
    channel.send({ kind: 'ping' }, base)
    const { output, played } = fakeOutput()
    const director = createSoundDirector({ output, selfId: 'p1' })
    director.update({ state: base, signals: channel.board.getFeed(), gain: 1, now })
    expect(played).toEqual([])
    now = 3000
    channel.receive({ kind: 'ping', target: { kind: 'location', x: 2, y: 2 } }, base, false)
    director.update({ state: base, signals: channel.board.getFeed(), gain: 1, now })
    director.update({ state: base, signals: channel.board.getFeed(), gain: 1, now: now + 500 })
    expect(played).toEqual([
      { kind: 'ping', volume: SOUND_CONFIG.cues.ping.volume * SOUND_CONFIG.partnerVolume },
    ])
  })
})

describe('the pour sound and eased pouring (5.11)', () => {
  it('keeps glugging while the pour trails off after letting go, then stops', () => {
    const start = gameWithPlayers(CONFIG, { p1: { x: 4500, y: 2400 }, p2: { x: 11500, y: 4500 } })
    const can = testCan(
      'can-1',
      { kind: 'slot', stationId: 'mixer-1', slot: 0 },
      mixedBaseContents('matte')
    )
    let state = tick(
      { ...start, cans: [can], nextCanId: 2 },
      { p1: { moveX: 0, moveY: 0, action: 'interact' } }
    )
    for (let i = 0; i < 20; i++) state = tick(state, { p1: { moveX: 0, moveY: 0, pour: 'white' } })
    const cues: SoundCueKind[][] = []
    for (let i = 0; i < 10; i++) {
      const next = tick(state, { p1: { moveX: 0, moveY: 0 } })
      cues.push(kinds(soundCues(state, next, 'p1')))
      state = next
    }
    // The tail slows to zero over 0.35 s (7 ticks): paint goes in on the first 6, then nothing.
    expect(cues.map((c) => c.includes('pour'))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ])
  })
})
