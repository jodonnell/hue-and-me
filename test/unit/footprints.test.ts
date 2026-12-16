import { describe, expect, it } from 'vitest'
import { MOST_PRINTS, PRINT_MS, createTrail } from '@/src/render/three/footprints'

/* Wet footprints by the doors of the 3D store. */

const DOOR = { x: 4, y: 10, width: 2 }

/** Walks from the doorway into the store, `tiles` far. */
function walkIn(wet: number, tiles = 8, id = 'a', trail = createTrail([DOOR])) {
  for (let i = 0; i <= tiles * 20; i++) trail.step([{ id, x: 5, y: 10.5 - i / 20 }], wet, i * 16)
  return trail
}

describe('wet footprints', () => {
  it('lead in from the door on a wet day, left and right, fainter and fainter', () => {
    const { prints } = walkIn(1)
    expect(prints.length).toBeGreaterThan(6)
    expect(prints.length).toBeLessThan(20)
    prints.slice(1).forEach((print, i) => {
      expect(print.side).toBe(-prints[i].side)
      expect(print.wet).toBeLessThanOrEqual(prints[i].wet)
      expect([print.dx, print.dy]).toEqual([0, -1])
    })
    // Dry well before the far end.
    expect(Math.min(...prints.map((p) => p.y))).toBeGreaterThan(5)
  })

  it('are never left on a dry day, or by someone who was never outside', () => {
    expect(walkIn(0).prints).toHaveLength(0)
    const trail = createTrail([DOOR])
    for (let i = 0; i < 100; i++) trail.step([{ id: 'a', x: 1 + i / 20, y: 3 }], 1, i * 16)
    expect(trail.prints).toHaveLength(0)
  })

  it('dry up, and never pile up', () => {
    const trail = walkIn(1)
    trail.step([], 1, 160 * 16 + PRINT_MS)
    expect(trail.prints).toHaveLength(0)
    for (let n = 0; n < 30; n++) walkIn(1, 8, `c${n}`, trail)
    expect(trail.prints.length).toBeLessThanOrEqual(MOST_PRINTS)
  })

  it('are not left across a jump to somewhere else', () => {
    const trail = createTrail([DOOR])
    trail.step([{ id: 'a', x: 5, y: 10.5 }], 1, 0)
    trail.step([{ id: 'a', x: 5, y: 4 }], 1, 16)
    expect(trail.prints).toHaveLength(0)
  })
})
