// @vitest-environment node
import { interpolatePlayers, type RenderFrame } from '@/src/render/interpolate'
import { CONFIG, createGame, tick } from '@/src/sim'
import type { GameState, Player } from '@/src/sim/types'

function withPlayer(state: GameState, id: Player['id'], changes: Partial<Player>): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === id ? { ...p, ...changes } : p)),
  }
}

describe('interpolatePlayers', () => {
  const start = createGame(1)
  const p1 = start.players[0]

  it('places players between the previous and current tick by alpha', () => {
    const next = withPlayer(start, 'p1', { x: p1.x + 200, y: p1.y - 100, moving: true })
    const frame: RenderFrame = { previous: start, current: next, alpha: 0.25 }
    const view = interpolatePlayers(frame).find((v) => v.id === 'p1')!
    expect(view.x).toBeCloseTo((p1.x + 50) / CONFIG.positionScale)
    expect(view.y).toBeCloseTo((p1.y - 25) / CONFIG.positionScale)
    expect(view.moving).toBe(true)
  })

  it('shows the previous state at alpha 0 and the current one at alpha 1', () => {
    const next = tick(start, { p1: { moveX: 1, moveY: 0 } })
    const at0 = interpolatePlayers({ previous: start, current: next, alpha: 0 })[0]
    const at1 = interpolatePlayers({ previous: start, current: next, alpha: 1 })[0]
    expect(at0.x).toBeCloseTo(p1.x / CONFIG.positionScale)
    expect(at1.x).toBeCloseTo(next.players[0].x / CONFIG.positionScale)
  })

  it('clamps alpha and treats a non-finite alpha as 1', () => {
    const next = withPlayer(start, 'p1', { x: p1.x + 100 })
    const over = interpolatePlayers({ previous: start, current: next, alpha: 3 })[0]
    const under = interpolatePlayers({ previous: start, current: next, alpha: -1 })[0]
    const nan = interpolatePlayers({ previous: start, current: next, alpha: NaN })[0]
    expect(over.x).toBeCloseTo((p1.x + 100) / CONFIG.positionScale)
    expect(under.x).toBeCloseTo(p1.x / CONFIG.positionScale)
    expect(nan.x).toBeCloseTo(over.x)
  })

  it('jumps instead of gliding across big corrections', () => {
    const next = withPlayer(start, 'p1', { x: p1.x + 3 * CONFIG.positionScale })
    const view = interpolatePlayers({ previous: start, current: next, alpha: 0.5 })[0]
    expect(view.x).toBeCloseTo(next.players[0].x / CONFIG.positionScale)
  })

  it('draws a player missing from the previous state at its current position', () => {
    const previous = { ...start, players: start.players.slice(1) }
    const views = interpolatePlayers({ previous, current: start, alpha: 0.5 })
    expect(views.map((v) => v.id)).toEqual(['p1', 'p2'])
    expect(views[0].x).toBeCloseTo(p1.x / CONFIG.positionScale)
  })

  it('carries facing from the current state', () => {
    const next = withPlayer(start, 'p2', { facingX: -1, facingY: 1 })
    const view = interpolatePlayers({ previous: start, current: next, alpha: 0.5 })[1]
    expect([view.facingX, view.facingY]).toEqual([-1, 1])
  })

  it("lets a player have its own alpha (the guest's partner, drawn between snapshots)", () => {
    const p2 = start.players[1]
    const next = withPlayer(withPlayer(start, 'p1', { x: p1.x + 100 }), 'p2', { x: p2.x + 100 })
    const views = interpolatePlayers({
      previous: start,
      current: next,
      alpha: 0.25,
      playerAlpha: { p2: 0.75 },
    })
    expect(views[0].x).toBeCloseTo((p1.x + 25) / CONFIG.positionScale)
    expect(views[1].x).toBeCloseTo((p2.x + 75) / CONFIG.positionScale)
    const clamped = interpolatePlayers({
      previous: start,
      current: next,
      alpha: 0,
      playerAlpha: { p2: Infinity },
    })
    expect(clamped[1].x).toBeCloseTo((p2.x + 100) / CONFIG.positionScale)
  })
})
