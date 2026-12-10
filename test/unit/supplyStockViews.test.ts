// @vitest-environment node
import { createGame, type GameState } from '@/src/sim'
import { IN_STATION_DEPTH } from '@/src/render/depth'
import { createSupplyStockViews } from '@/src/render/supplyStockViews'

/*
 * 6.5: the stock on the supplies is drawn once per change, not every frame (the 60 FPS target),
 * and sits just over its station. PixiJS and the drawing are stubbed.
 */
const drawn = vi.hoisted(() => ({ calls: [] as string[] }))

vi.mock('pixi.js', () => {
  class Graphics {
    position = { x: 0, y: 0, set: (x: number, y: number) => Object.assign(this.position, { x, y }) }
    zIndex = 0
    filters: unknown[] = []
    destroyed = false
    destroy() {
      this.destroyed = true
    }
  }
  return { Graphics }
})
vi.mock('@/src/render/supplyArt', () => ({
  drawStationStock: (_g: unknown, stock: { stationId: string }) =>
    drawn.calls.push(stock.stationId),
}))

function layer() {
  const children: { zIndex: number; position: { x: number; y: number } }[] = []
  return { children, addChild: (c: (typeof children)[number]) => children.push(c) }
}

describe('supply stock views', () => {
  beforeEach(() => {
    drawn.calls.length = 0
  })

  it('redraws a station only when its stock changes', () => {
    const l = layer()
    const views = createSupplyStockViews(l as never)
    const state = createGame(1)
    const place = () => ({ x: 10, y: 20, zIndex: 7 })
    views.update(state, place)
    const first = drawn.calls.length
    expect(first).toBeGreaterThan(0)
    for (let i = 0; i < 5; i++) views.update(state, place)
    expect(drawn.calls).toHaveLength(first)
    // One can taken from the front: only the can supply is drawn again.
    const next: GameState = {
      ...state,
      front: { ...state.front, emptyCans: state.front.emptyCans - 1 },
    }
    views.update(next, place)
    const canSupply = state.layout.stations.find((s) => s.type === 'canSupply')!
    expect(drawn.calls.slice(first)).toEqual([canSupply.id])
    expect(l.children[0].zIndex).toBe(7 + IN_STATION_DEPTH.stock)
    expect(l.children[0].position).toMatchObject({ x: 10, y: 20 })
    views.destroy()
  })

  it("destroys a station's drawing when the station goes", () => {
    const l = layer()
    const views = createSupplyStockViews(l as never)
    const state = createGame(1)
    const place = () => ({ x: 0, y: 0, zIndex: 1 })
    views.update(state, place)
    const canSupply = state.layout.stations.find((s) => s.type === 'canSupply')!
    const index = drawn.calls.indexOf(canSupply.id)
    const g = l.children[index] as unknown as { destroyed: boolean }
    const layout = {
      ...state.layout,
      stations: state.layout.stations.filter((s) => s.id !== canSupply.id),
    }
    views.update({ ...state, layout }, place)
    expect(g.destroyed).toBe(true)
    // A station that isn't drawn (no sprite) loses its drawing too.
    const others = l.children.filter((c) => !(c as unknown as { destroyed: boolean }).destroyed)
    views.update({ ...state, layout }, () => undefined)
    for (const c of others) expect((c as unknown as { destroyed: boolean }).destroyed).toBe(true)
  })

  it("lights up the focused station's stock, and only it", () => {
    const l = layer()
    const views = createSupplyStockViews(l as never)
    const state = createGame(1)
    const place = () => ({ x: 0, y: 0, zIndex: 1 })
    const filter = { name: 'focus' }
    const mixer = state.layout.stations.find((s) => s.type === 'mixer')!
    views.update(state, place)
    const filters = () =>
      new Map(
        drawn.calls.map((id, i) => [
          id,
          (l.children[i] as unknown as { filters: unknown[] }).filters,
        ])
      )
    views.highlight(mixer.id, filter as never)
    views.update(state, place)
    for (const [id, f] of filters()) expect(f).toEqual(id === mixer.id ? [filter] : [])
    views.highlight(null, filter as never)
    views.update(state, place)
    for (const f of filters().values()) expect(f).toEqual([])
  })

  it('takes a carried case off its shelf without waiting for a stock change', () => {
    const l = layer()
    const views = createSupplyStockViews(l as never)
    const state = createGame(1)
    const place = () => ({ x: 0, y: 0, zIndex: 1 })
    views.update(state, place)
    const first = drawn.calls.length
    const players = state.players.map((p, i) => ({
      ...p,
      carrying: i === 0 ? ('emptyCans' as const) : null,
    }))
    views.update({ ...state, players }, place)
    const shelf = state.layout.stations.find((s) => s.type === 'canCases')!
    expect(drawn.calls.slice(first)).toEqual([shelf.id])
  })
})
