// @vitest-environment node
import { CONFIG } from '@/src/sim/config'
import { createGame, tick } from '@/src/sim/game'
import { tileCenter } from '@/src/sim/grid'
import { isSolidTile } from '@/src/sim/store'
import { createRng, nextInt } from '@/src/sim/rng'
import type { Axis, GameState, RngState, TickInputs } from '@/src/sim/types'
import { configWithStore, isPlainJson, testStation } from './simHelpers'

const T = CONFIG.positionScale
const H = CONFIG.playerHalfSize

/** A reproducible list of per-tick inputs for both players (random walks, sometimes idle). */
function inputScript(seed: number, ticks: number): TickInputs[] {
  let rng: RngState = createRng(seed)
  const axis = (): Axis => {
    const next = nextInt(rng, -1, 2)
    rng = next.rng
    return next.value as Axis
  }
  const script: TickInputs[] = []
  let current: TickInputs = {}
  for (let i = 0; i < ticks; i++) {
    if (i % 8 === 0)
      current = { p1: { moveX: axis(), moveY: axis() }, p2: { moveX: axis(), moveY: axis() } }
    script.push(current)
  }
  return script
}

function runScript(state: GameState, script: TickInputs[]): GameState {
  return script.reduce((s, inputs) => tick(s, inputs), state)
}

describe('createGame', () => {
  it('spawns both players at the centres of their spawn tiles, behind the front desk', () => {
    const state = createGame(42)
    expect(state.tick).toBe(0)
    expect(state.players.map((p) => p.id)).toEqual(['p1', 'p2'])
    state.players.forEach((p, i) => {
      const spawn = CONFIG.store.spawns[i]
      expect(p).toEqual({
        id: p.id,
        x: tileCenter(spawn.x),
        y: tileCenter(spawn.y),
        facingX: 0,
        facingY: 1,
        moving: false,
        disposalConfirm: null,
        mixerLock: null,
        carrying: null,
      })
    })
    expect(state.cans).toEqual([])
    expect(state.nextCanId).toBe(1)
    const [a, b] = state.players
    expect(Math.abs(a.x - b.x) >= 2 * H || Math.abs(a.y - b.y) >= 2 * H).toBe(true)
  })

  it.each([
    [
      'on a wall',
      [
        { x: 0, y: 1 },
        { x: 3, y: 3 },
      ],
    ],
    [
      'on a station',
      [
        { x: 2, y: 2 },
        { x: 3, y: 3 },
      ],
    ],
    [
      'outside the grid',
      [
        { x: 1, y: 1 },
        { x: 9, y: 9 },
      ],
    ],
    [
      'on the same tile',
      [
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ],
    ],
  ])('refuses spawn tiles %s', (_, spawns) => {
    const config = configWithStore(['#####', '#,,,#', '#,,,#', '#,,,#', '#####'], {
      stations: [testStation({ x: 2, y: 2 })],
      spawns,
    })
    expect(() => createGame(1, config)).toThrow(/Spawn tile for player p[12] is blocked/)
  })

  it('accepts spawns on neighbouring tiles', () => {
    const config = configWithStore(['####', '#,,#', '####'], {
      spawns: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
    })
    expect(() => createGame(1, config)).not.toThrow()
  })

  it('seeds the RNG from the given seed', () => {
    expect(createGame(7).rng).toEqual(createRng(7))
    expect(createGame(7).rng).not.toEqual(createGame(8).rng)
  })

  it('creates plain JSON data', () => {
    const state = createGame(1)
    expect(isPlainJson(state)).toBe(true)
    expect(JSON.parse(JSON.stringify(state))).toEqual(state)
  })
})

describe('tick', () => {
  it('advances the tick counter and does not modify the previous state', () => {
    const state = createGame(1)
    const before = JSON.stringify(state)
    const next = tick(state, { p1: { moveX: 1, moveY: 0 }, p2: { moveX: -1, moveY: 1 } })
    expect(next.tick).toBe(1)
    expect(JSON.stringify(state)).toBe(before)
    expect(next).not.toBe(state)
  })

  it('is deterministic: the same inputs give the same state', () => {
    const script = inputScript(123, 600)
    const a = runScript(createGame(5), script)
    const b = runScript(createGame(5), script)
    expect(a).toEqual(b)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    // The random walk really did move the players.
    expect(a.players).not.toEqual(createGame(5).players)
  })

  it('gives the same result after a JSON round trip mid-run', () => {
    const script = inputScript(99, 600)
    const straight = runScript(createGame(5), script)
    const half = runScript(createGame(5), script.slice(0, 300))
    const roundTripped: GameState = JSON.parse(JSON.stringify(half))
    const resumed = runScript(roundTripped, script.slice(300))
    expect(resumed).toEqual(straight)
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(straight))
  })

  it('round-trips through JSON after every tick and stays plain data', () => {
    let state = createGame(3)
    for (const inputs of inputScript(7, 200)) {
      state = tick(state, inputs)
      expect(isPlainJson(state)).toBe(true)
      expect(JSON.parse(JSON.stringify(state))).toEqual(state)
    }
  })

  it('keeps players out of walls, stations and each other on long random walks', () => {
    for (const seed of [1, 2, 3, 4]) {
      let state = createGame(seed)
      for (const inputs of inputScript(seed, 800)) {
        state = tick(state, inputs)
        for (const p of state.players) {
          expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true)
          for (const ty of [Math.floor((p.y - H) / T), Math.floor((p.y + H - 1) / T)]) {
            for (const tx of [Math.floor((p.x - H) / T), Math.floor((p.x + H - 1) / T)]) {
              expect(isSolidTile(state.layout, tx, ty)).toBe(false)
            }
          }
        }
        const [a, b] = state.players
        expect(Math.abs(a.x - b.x) >= 2 * H || Math.abs(a.y - b.y) >= 2 * H).toBe(true)
      }
    }
  })
})
