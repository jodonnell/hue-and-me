// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  readClosing,
  readStats,
  readUnlocks,
  startingUnlocks,
  wholeInRange,
  zeroStats,
} from '@/src/sim'

describe('shared decoders', () => {
  it('reads whole numbers only inside the range', () => {
    expect(wholeInRange(3, 1, 3)).toBe(3)
    expect(wholeInRange(0, 1, 3)).toBeNull()
    expect(wholeInRange(1.5, 0, 3)).toBeNull()
    expect(wholeInRange('2', 0, 3)).toBeNull()
  })

  it('reads stats up to the given amount', () => {
    const stats = { ...zeroStats(), sales: 5 }
    expect(readStats(stats, 5)).toEqual(stats)
    expect(readStats(stats, 4)).toBeNull()
    expect(readStats({ ...stats, sales: undefined }, 5)).toBeNull()
  })

  it('reads a closing value within its bounds', () => {
    const closing = { day: 2, storedValue: 10, workInProgress: 3 }
    expect(readClosing(closing, 2, 10)).toEqual(closing)
    expect(readClosing(closing, 1, 10)).toBeNull()
    expect(readClosing(closing, 2, 9)).toBeNull()
  })

  it('reads unlocks through the given list reader and order size', () => {
    const unlocks = startingUnlocks(CONFIG)
    const strict = { maxOrderSize: unlocks.orderSize, list: <T>(raw: unknown) => raw as T[] }
    expect(readUnlocks(unlocks, CONFIG, strict)).toEqual(unlocks)
    expect(readUnlocks(unlocks, CONFIG, { ...strict, maxOrderSize: 0 })).toBeNull()
    expect(readUnlocks(unlocks, CONFIG, { ...strict, list: () => null })).toBeNull()
  })
})
