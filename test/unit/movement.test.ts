// @vitest-environment node
import { CONFIG, diagonalMovePerTick, movePerTick } from '@/src/sim/config'
import { tick } from '@/src/sim/game'
import { log, setLogSink } from '@/src/sim/log'
import { movePlayer, sanitizeInput } from '@/src/sim/movement'
import type { GameState, PlayerInput, TickInputs } from '@/src/sim/types'
import { configWithStore, gameWithPlayers, player, testStation } from './simHelpers'

const T = CONFIG.positionScale
const H = CONFIG.playerHalfSize
const STEP = movePerTick()
const DIAG = diagonalMovePerTick()

/** A 3×3 walkable room inside walls; tiles 1..3 on each axis. */
const ROOM = ['#####', '#,,,#', '#,,,#', '#,,,#', '#####']
const roomConfig = configWithStore(ROOM)

/** Centre of tile (tx, ty). */
const at = (tx: number, ty: number) => ({ x: tx * T + T / 2, y: ty * T + T / 2 })

/** p2 parked out of the way in a corner unless given. */
function room(p1: { x: number; y: number }, p2 = at(3, 3), config = roomConfig): GameState {
  return gameWithPlayers(config, { p1, p2 })
}

function run(state: GameState, inputs: TickInputs, ticks: number): GameState {
  let next = state
  for (let i = 0; i < ticks; i++) next = tick(next, inputs)
  return next
}

const EAST: PlayerInput = { moveX: 1, moveY: 0 }
const WEST: PlayerInput = { moveX: -1, moveY: 0 }
const NORTH: PlayerInput = { moveX: 0, moveY: -1 }
const SOUTH: PlayerInput = { moveX: 0, moveY: 1 }

describe('movement', () => {
  it('uses whole-number steps and keeps diagonals no faster than straight lines', () => {
    expect(Number.isInteger(STEP)).toBe(true)
    expect(Number.isInteger(DIAG)).toBe(true)
    expect(STEP).toBe((CONFIG.movementSpeed * T) / CONFIG.tickRate)
    expect(Math.hypot(DIAG, DIAG)).toBeLessThanOrEqual(STEP)
    expect(Math.hypot(DIAG, DIAG)).toBeGreaterThan(STEP - 1)
  })

  it.each([
    ['east', EAST, STEP, 0],
    ['west', WEST, -STEP, 0],
    ['north', NORTH, 0, -STEP],
    ['south', SOUTH, 0, STEP],
    ['north-east', { moveX: 1, moveY: -1 }, DIAG, -DIAG],
    ['south-west', { moveX: -1, moveY: 1 }, -DIAG, DIAG],
  ] as const)('walks %s by one step per tick', (_, input, dx, dy) => {
    const start = room(at(2, 2))
    const next = tick(start, { p1: input })
    expect(player(next, 'p1')).toMatchObject({
      x: at(2, 2).x + dx,
      y: at(2, 2).y + dy,
      facingX: input.moveX,
      facingY: input.moveY,
      moving: true,
    })
  })

  it('stands still with no input or idle input and keeps facing', () => {
    const moved = tick(room(at(2, 2)), { p1: WEST })
    for (const inputs of [{}, { p1: { moveX: 0, moveY: 0 } as PlayerInput }]) {
      const next = tick(moved, inputs)
      expect(player(next, 'p1')).toEqual({ ...player(moved, 'p1'), moving: false })
    }
  })

  it.each([
    ['east', EAST, { x: 4 * T - H }],
    ['west', WEST, { x: T + H }],
    ['north', NORTH, { y: T + H }],
    ['south', SOUTH, { y: 4 * T - H }],
  ] as const)('stops flush against the %s wall', (_, input, expected) => {
    const end = run(room(at(2, 2), at(9, 9)), { p1: input }, 30)
    expect(player(end, 'p1')).toMatchObject({ ...expected, moving: false })
  })

  it('never passes through a wall, even when the step would cross it', () => {
    // 1 unit from the east wall: the next step is clipped to exactly that unit.
    const start = room({ x: 4 * T - H - 1, y: at(2, 2).y })
    const next = tick(start, { p1: EAST })
    expect(player(next, 'p1').x).toBe(4 * T - H)
    expect(player(next, 'p1').moving).toBe(true)
  })

  it('collides with stations like walls', () => {
    const config = configWithStore(ROOM, { stations: [testStation({ x: 3, y: 2 })] })
    const end = run(room(at(1, 2), at(1, 3), config), { p1: EAST }, 20)
    expect(player(end, 'p1').x).toBe(3 * T - H)
  })

  it('lets a player stuck in a station move out but never deeper in or through it', () => {
    const config = configWithStore(ROOM, { stations: [testStation({ x: 2, y: 2 })] })
    // Overlapping the station's west edge by 200 units.
    const stuck = { x: 2 * T - H + 200, y: at(2, 2).y }
    const pushed = run(room(stuck, at(3, 3), config), { p1: EAST }, 20)
    expect(player(pushed, 'p1')).toMatchObject({ ...stuck, moving: false })
    const escaped = run(room(stuck, at(3, 3), config), { p1: WEST }, 1)
    expect(player(escaped, 'p1').x).toBe(stuck.x - STEP)
    // Whatever the direction, the overlap with the station never grows.
    const overlap = (p: { x: number; y: number }) =>
      Math.max(0, Math.min(p.x + H, 3 * T) - Math.max(p.x - H, 2 * T)) *
      Math.max(0, Math.min(p.y + H, 3 * T) - Math.max(p.y - H, 2 * T))
    for (const moveX of [-1, 0, 1] as const) {
      for (const moveY of [-1, 0, 1] as const) {
        let state = room(stuck, at(3, 3), config)
        for (let i = 0; i < 20; i++) {
          const next = tick(state, { p1: { moveX, moveY } })
          expect(overlap(player(next, 'p1'))).toBeLessThanOrEqual(overlap(player(state, 'p1')))
          state = next
        }
      }
    }
  })

  it('treats the locked warehouse door as solid', () => {
    const config = configWithStore(['##W##', '#,,,#', '#####'])
    const end = run(room(at(2, 1), at(1, 1), config), { p1: NORTH }, 20)
    expect(player(end, 'p1').y).toBe(T + H)
  })

  it('treats the edge of the grid as solid (an entrance in the outer wall)', () => {
    const config = configWithStore(['#####', '#...#', '##E##'])
    const end = run(room(at(2, 1), at(1, 1), config), { p1: SOUTH }, 30)
    expect(player(end, 'p1').y).toBe(3 * T - H)
  })

  it('slides along a wall when walking diagonally into it', () => {
    const start = room({ x: 4 * T - H, y: at(2, 1).y }, at(1, 3))
    const next = tick(start, { p1: { moveX: 1, moveY: 1 } })
    expect(player(next, 'p1')).toMatchObject({ x: 4 * T - H, y: at(2, 1).y + DIAG, moving: true })
  })

  it('slides along a station side and keeps going past it', () => {
    // Station at (2, 1); player directly below it pushes north-east.
    const config = configWithStore(ROOM, { stations: [testStation({ x: 2, y: 1 })] })
    const start = room({ x: at(2, 2).x, y: 2 * T + H }, at(1, 3), config)
    const end = run(start, { p1: { moveX: 1, moveY: -1 } }, 20)
    // Slid east along the station's south face, then up the east side once clear of it.
    expect(player(end, 'p1')).toMatchObject({ x: 4 * T - H, y: T + H })
  })

  it('slides into a one-tile gap when walking along its wall', () => {
    // A wall row with a gap at x = 2; the player walks east along it while pushing north.
    const config = configWithStore(['#####', '#,,,#', '##,##', '#,,,#', '#####'])
    const start = room({ x: at(1, 3).x, y: 3 * T + H }, at(3, 3), config)
    const end = run(start, { p1: { moveX: 1, moveY: -1 } }, 40)
    expect(player(end, 'p1').y).toBeLessThan(3 * T)
  })
})

describe('player–player collision', () => {
  it('blocks a player walking into another', () => {
    const end = run(room(at(1, 2), at(3, 2)), { p1: EAST }, 20)
    expect(player(end, 'p1').x).toBe(at(3, 2).x - 2 * H)
    expect(player(end, 'p2')).toMatchObject(at(3, 2))
  })

  it('stops two players walking into each other without overlap', () => {
    const end = run(room(at(1, 2), at(3, 2)), { p1: EAST, p2: WEST }, 20)
    expect(player(end, 'p2').x - player(end, 'p1').x).toBe(2 * H)
  })

  it('lets a player slide past another diagonally', () => {
    const start = room(at(1, 2), { x: at(1, 2).x + 2 * H, y: at(1, 2).y + T / 2 })
    const next = tick(start, { p1: { moveX: 1, moveY: -1 } })
    expect(player(next, 'p1')).toMatchObject({ x: at(1, 2).x, y: at(1, 2).y - DIAG })
  })

  it('lets players who already overlap walk apart', () => {
    const end = run(room(at(2, 2), { x: at(2, 2).x + 100, y: at(2, 2).y }), { p1: WEST }, 1)
    expect(player(end, 'p1').x).toBe(at(2, 2).x - STEP)
  })

  it('does not let overlapping players walk through each other', () => {
    const start = room(at(2, 2), { x: at(2, 2).x + 100, y: at(2, 2).y })
    const end = run(start, { p1: EAST }, 20)
    expect(player(end, 'p1').x).toBe(at(2, 2).x)
    expect(player(end, 'p1').moving).toBe(false)
  })

  it('computes one player’s move from state and that player’s input alone', () => {
    const start = room(at(1, 2), at(3, 2))
    const alone = movePlayer(start.layout, start.players, 'p1', EAST)
    const inTick = player(tick(start, { p1: EAST }), 'p1')
    expect(alone).toEqual(inTick)
  })
})

describe('sanitizeInput', () => {
  afterEach(() => setLogSink(null))

  it.each([
    [
      { moveX: 1, moveY: -1 },
      { moveX: 1, moveY: -1, action: 'none' },
    ],
    [
      { moveX: 7, moveY: -0.25 },
      { moveX: 1, moveY: -1, action: 'none' },
    ],
    [
      { moveX: 0, moveY: 0 },
      { moveX: 0, moveY: 0, action: 'none' },
    ],
    [
      { moveX: -0, moveY: 0 },
      { moveX: 0, moveY: 0, action: 'none' },
    ],
    [
      { moveX: Number.NaN, moveY: 1 },
      { moveX: 0, moveY: 1, action: 'none' },
    ],
    [
      { moveX: Infinity, moveY: '1' },
      { moveX: 0, moveY: 0, action: 'none' },
    ],
    [null, { moveX: 0, moveY: 0, action: 'none' }],
    ['east', { moveX: 0, moveY: 0, action: 'none' }],
    [{}, { moveX: 0, moveY: 0, action: 'none' }],
    [JSON.parse('{"moveX":{"toString":1},"moveY":0}'), { moveX: 0, moveY: 0, action: 'none' }],
  ])('turns %j into %j', (raw, expected) => {
    const result = sanitizeInput(raw)
    expect(result).toEqual(expected)
    expect(Object.is(result.moveX, -0)).toBe(false)
  })

  it('logs a warning for invalid input', () => {
    const sink = vi.fn()
    setLogSink(sink)
    sanitizeInput({ moveX: 'left', moveY: 1 })
    expect(sink).toHaveBeenCalledWith('warn', expect.any(String), {
      moveX: 'string',
      moveY: 'number',
    })
    sink.mockClear()
    log.info('unrelated')
    sanitizeInput({ moveX: 1, moveY: 0 })
    expect(sink).toHaveBeenCalledTimes(1)
  })

  it('does not let hostile JSON input crash tick, with or without a log sink', () => {
    const hostile = JSON.parse('{"p1":{"moveX":{"toString":1},"moveY":{"valueOf":1}}}')
    const start = room(at(2, 2))
    expect(player(tick(start, hostile), 'p1')).toMatchObject(at(2, 2))
    setLogSink(() => {})
    expect(player(tick(start, hostile), 'p1')).toMatchObject(at(2, 2))
  })

  it.each([null, undefined, [], [{ moveX: 1, moveY: 0 }], 5, 'p1', true])(
    'treats non-object tick inputs (%j) as no input',
    (inputs) => {
      const start = room(at(2, 2))
      const next = tick(start, inputs as unknown as TickInputs)
      expect(next.players).toEqual(start.players.map((p) => ({ ...p, moving: false })))
      expect(next.tick).toBe(1)
    }
  )

  it('is applied by tick to untrusted input', () => {
    const start = room(at(2, 2))
    const bad = { p1: { moveX: 99, moveY: Number.NaN } } as unknown as TickInputs
    expect(player(tick(start, bad), 'p1')).toMatchObject({ x: at(2, 2).x + STEP, y: at(2, 2).y })
  })
})

describe('sanitizeInput with a seen focus', () => {
  it('copies a valid seen focus and drops the command for a malformed one', () => {
    const seenFocus = { stationId: 'shelf-1', slot: 0, action: 'place' }
    expect(sanitizeInput({ moveX: 1, moveY: 0, action: 'interact', seenFocus })).toEqual({
      moveX: 1,
      moveY: 0,
      action: 'interact',
      seenFocus,
    })
    expect(sanitizeInput({ moveX: 0, moveY: 0, action: 'interact', seenFocus: null })).toEqual({
      moveX: 0,
      moveY: 0,
      action: 'interact',
      seenFocus: null,
    })
    for (const bad of [{ ...seenFocus, slot: -1 }, { ...seenFocus, action: 'fly' }, [], 'x']) {
      expect(sanitizeInput({ moveX: 1, moveY: 0, action: 'interact', seenFocus: bad })).toEqual({
        moveX: 1,
        moveY: 0,
        action: 'none',
      })
    }
  })
})
