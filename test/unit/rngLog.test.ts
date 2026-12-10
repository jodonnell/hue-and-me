// @vitest-environment node
import { createGame, tick } from '@/src/sim/game'
import { log, setLogSink, type LogSink } from '@/src/sim/log'
import { createRng, nextFloat, nextInt, nextUint32 } from '@/src/sim/rng'
import type { RngState, TickInputs } from '@/src/sim/types'

function sequence(rng: RngState, count: number): number[] {
  const values: number[] = []
  let state = rng
  for (let i = 0; i < count; i++) {
    const next = nextUint32(state)
    values.push(next.value)
    state = next.rng
  }
  return values
}

describe('seeded RNG', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(sequence(createRng(42), 50)).toEqual(sequence(createRng(42), 50))
  })

  it('gives different sequences for different seeds', () => {
    expect(sequence(createRng(1), 10)).not.toEqual(sequence(createRng(2), 10))
  })

  it('is pinned to a known sequence so it never changes silently', () => {
    expect(sequence(createRng(1), 3)).toEqual([2693262067, 11749833, 2265367787])
  })

  it('does not modify the state it is given', () => {
    const rng = createRng(9)
    nextUint32(rng)
    expect(rng).toEqual(createRng(9))
  })

  it('continues the same sequence after a JSON round trip', () => {
    const { rng } = nextUint32(createRng(5))
    const copy: RngState = JSON.parse(JSON.stringify(rng))
    expect(sequence(copy, 10)).toEqual(sequence(rng, 10))
  })

  it('normalizes seeds to unsigned 32-bit integers', () => {
    expect(createRng(-1)).toEqual({ seed: 0xffffffff })
    expect(createRng(2 ** 32 + 3)).toEqual({ seed: 3 })
    expect(createRng(Number.NaN)).toEqual({ seed: 0 })
    expect(createRng(Infinity)).toEqual({ seed: 0 })
  })

  it('produces floats in [0, 1) and integers in range', () => {
    let rng = createRng(77)
    const ints = new Set<number>()
    for (let i = 0; i < 1000; i++) {
      const f = nextFloat(rng)
      expect(f.value).toBeGreaterThanOrEqual(0)
      expect(f.value).toBeLessThan(1)
      const n = nextInt(f.rng, -2, 3)
      expect(Number.isInteger(n.value)).toBe(true)
      ints.add(n.value)
      rng = n.rng
    }
    expect([...ints].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2])
  })

  it('rejects bad integer bounds', () => {
    expect(() => nextInt(createRng(1), 3, 3)).toThrow(RangeError)
    expect(() => nextInt(createRng(1), 0, 1.5)).toThrow(RangeError)
  })
})

describe('sim log', () => {
  afterEach(() => setLogSink(null))

  it('does nothing by default', () => {
    expect(() => log.error('nobody is listening')).not.toThrow()
  })

  it('forwards level, message and a copy of the data to the sink', () => {
    const calls: Parameters<LogSink>[] = []
    setLogSink((...args) => calls.push(args))
    const data = { id: 'p1', n: 2 }
    log.debug('a')
    log.info('b', data)
    log.warn('c')
    log.error('d')
    expect(calls).toEqual([
      ['debug', 'a', undefined],
      ['info', 'b', { id: 'p1', n: 2 }],
      ['warn', 'c', undefined],
      ['error', 'd', undefined],
    ])
    expect(calls[1][2]).not.toBe(data)
  })

  it('ignores a sink that throws', () => {
    setLogSink(() => {
      throw new Error('broken sink')
    })
    expect(() => log.warn('x')).not.toThrow()
  })

  it('never changes simulation results', () => {
    const inputs = [
      { p1: { moveX: 1, moveY: 0 } },
      { p1: { moveX: 'bad', moveY: 1 }, p2: null },
      { p2: { moveX: -1, moveY: Number.NaN } },
    ] as unknown as TickInputs[]
    const run = () => inputs.reduce((s, i) => tick(s, i), createGame(4))

    const silent = run()
    const sink = vi.fn<LogSink>((_level, _message, data) => {
      if (data) (data as Record<string, unknown>).moveX = 'tampered'
    })
    setLogSink(sink)
    const logged = run()
    setLogSink(() => {
      throw new Error('broken sink')
    })
    const broken = run()

    expect(sink).toHaveBeenCalled()
    expect(logged).toEqual(silent)
    expect(broken).toEqual(silent)
  })
})
