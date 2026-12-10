// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { registerLayout, registerMonitorFaces } from '@/src/render/registerArt'
import { CONFIG, type Direction } from '@/src/sim'

/** How far towards `side` a tile point lies (bigger is further that way). */
function towards(side: Direction, p: { u: number; v: number }): number {
  return { north: -p.v, south: p.v, west: -p.u, east: p.u }[side]
}

const centreOf = (r: { u0: number; v0: number; u1: number; v1: number }) => ({
  u: (r.u0 + r.u1) / 2,
  v: (r.v0 + r.v1) / 2,
})

const DIRECTIONS: Direction[] = ['north', 'east', 'south', 'west']

describe('the register art (6.1)', () => {
  it('faces the cashier in the starting store: worked from the north, customers to the south', () => {
    const register = CONFIG.store.stations.find((s) => s.type === 'register')!
    expect(register.facing).toBe('north')
    const layout = registerLayout(register.facing)
    expect(layout.operatorSide).toBe('north')
    expect(layout.customerSide).toBe(register.customerFacing)
  })

  it.each(DIRECTIONS)('puts the keypad on the cashier’s side, facing %s', (facing) => {
    const layout = registerLayout(facing)
    const monitor = centreOf(layout.monitor)
    for (const key of layout.keys) {
      expect(towards(facing, key)).toBeGreaterThan(towards(facing, monitor))
      // Inside the till.
      expect(key.u).toBeGreaterThan(layout.body.u0)
      expect(key.u).toBeLessThan(layout.body.u1)
      expect(key.v).toBeGreaterThan(layout.body.v0)
      expect(key.v).toBeLessThan(layout.body.v1)
    }
  })

  it.each(DIRECTIONS)(
    'turns the screen to the cashier and the price display to customers, facing %s',
    (facing) => {
      const layout = registerLayout(facing)
      const faces = registerMonitorFaces(layout, 40)
      const glass = faces.find((f) => f.kind === 'glass')!
      const back = faces.find((f) => f.kind === 'back')!
      expect(towards(facing, glass.outward)).toBeGreaterThan(0)
      expect(towards(layout.customerSide, back.outward)).toBeGreaterThan(0)
      // The glass leans back, so it's always seen from above, whichever way the register faces.
      expect(glass.visible).toBe(true)
      // The back shows only when the customers' side is towards the camera (south or east).
      expect(back.visible).toBe(layout.customerSide === 'south' || layout.customerSide === 'east')
    }
  )
})
