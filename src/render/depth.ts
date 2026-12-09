/*
 * Isometric depth sorting.
 *
 * Every world object stands on a rectangular footprint (in tiles). Seen from the south-east, an
 * object is behind another when it lies entirely west of it (smaller x) or entirely north of it
 * (smaller y) while the two still share some extent on the other axis. Footprints that are
 * separated both ways in opposite directions (one west, the other north) never overlap on screen,
 * so they need no order. A topological sort over this relation is correct for objects of any
 * size, unlike a single "x + y" key, which breaks for long counters next to small players.
 */

/**
 * What's drawn between a station and the next object in the order (6.1). Depth ranks are whole
 * numbers, so a station's slot marks, the stock standing on it (6.5: a supply's cans, a mixer's
 * canisters, a warehouse shelf's cases), the cans in its slots and the part of it in front of
 * those cans (a storage shelf's top board and front posts) go at fractions above its rank, all
 * before anything ranked after it. A shelf with a second tier (playtest: 4 slots) draws that
 * tier's board (`middle`) over its lower cans, then the upper tier's marks and cans on it.
 */
export const IN_STATION_DEPTH = {
  marks: 0.4,
  stock: 0.45,
  cans: 0.5,
  middle: 0.53,
  upperMarks: 0.535,
  upperCans: 0.54,
  front: 0.6,
} as const

/**
 * The depth of the `index`th can (of a group spread over one spot) in `slot` of a station ranked
 * `rank`, on `tier` (1: a shelf's upper tier): above its marks, below its front part (a lower
 * tier's under the upper tier's board), later slots and group members in front.
 */
export function slotCanDepth(rank: number, slot: number, index: number, tier = 0): number {
  const s = Math.min(Math.max(slot, 0), 25)
  const i = Math.min(Math.max(index, 0), 9)
  const base = tier > 0 ? IN_STATION_DEPTH.upperCans : IN_STATION_DEPTH.cans
  return rank + base + s * 0.001 + i * 0.0001
}

/** A footprint in tiles; min edges inclusive, max edges exclusive. */
export interface Footprint {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** True if `a` must be drawn before (behind) `b`. */
export function isBehind(a: Footprint, b: Footprint): boolean {
  if (a.maxX <= b.minX && a.minY < b.maxY) return true
  if (a.maxY <= b.minY && a.minX < b.maxX) return true
  return false
}

/** Tie-break and fallback key: further south-east is further in front. */
function depthKey(f: Footprint): number {
  return f.minX + f.maxX + f.minY + f.maxY
}

/**
 * Indices of `items` in back-to-front drawing order. Overlapping or unrelated footprints fall back
 * to the `x + y` key (then input order), and a cycle, which can only come from overlapping
 * footprints, is broken by the same key, so every item is always returned exactly once.
 */
export function depthOrder(items: readonly Footprint[]): number[] {
  const n = items.length
  const blockers = new Array<number>(n).fill(0)
  const ahead: number[][] = Array.from({ length: n }, () => [])
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j && isBehind(items[i], items[j])) {
        ahead[i].push(j)
        blockers[j]++
      }
    }
  }
  const keys = items.map(depthKey)
  const done = new Array<boolean>(n).fill(false)
  const order: number[] = []
  while (order.length < n) {
    // The free item furthest back; if none is free (a cycle), the remaining item furthest back.
    let pick = -1
    let pickFree = false
    for (let i = 0; i < n; i++) {
      if (done[i]) continue
      const free = blockers[i] === 0
      if (pick === -1 || (free && !pickFree) || (free === pickFree && keys[i] < keys[pick])) {
        pick = i
        pickFree = free
      }
    }
    done[pick] = true
    order.push(pick)
    for (const j of ahead[pick]) blockers[j]--
  }
  return order
}

/** Sorts a fixed set of static footprints together with a few moving ones, each frame. */
export interface DepthSorter {
  /**
   * Indices into `[...statics, ...movers]` in back-to-front order. Always equal to
   * `depthOrder([...statics, ...movers])`, but only the movers' relations are worked out per call.
   */
  order(movers: readonly Footprint[]): number[]
}

/**
 * Precomputes the behind-relations among `statics` (walls, stations) once, so each frame only
 * compares the movers (players) with everything else: O(n·m + n log n) instead of O(n²). It then
 * runs the same greedy pick as `depthOrder` (the free item with the smallest key, then the
 * smallest index; the remaining item with the smallest key if a cycle leaves none free) with a
 * heap, so the result is identical.
 */
export function createDepthSorter(statics: readonly Footprint[]): DepthSorter {
  const s = statics.length
  const staticAhead: number[][] = Array.from({ length: s }, () => [])
  const staticBlockers = new Array<number>(s).fill(0)
  for (let i = 0; i < s; i++) {
    for (let j = 0; j < s; j++) {
      if (i !== j && isBehind(statics[i], statics[j])) {
        staticAhead[i].push(j)
        staticBlockers[j]++
      }
    }
  }
  const staticKeys = statics.map(depthKey)

  return {
    order(movers) {
      const m = movers.length
      const n = s + m
      const item = (i: number) => (i < s ? statics[i] : movers[i - s])
      const keys = [...staticKeys, ...movers.map(depthKey)]
      const blockers = [...staticBlockers, ...new Array<number>(m).fill(0)]
      // Edges that involve a mover, by source item.
      const extraAhead = new Map<number, number[]>()
      const addEdge = (from: number, to: number) => {
        const list = extraAhead.get(from)
        if (list) list.push(to)
        else extraAhead.set(from, [to])
        blockers[to]++
      }
      // Every pair involving a mover, once: each mover against all statics and later movers.
      for (let k = s; k < n; k++) {
        for (let j = 0; j < n; j++) {
          if (j === k || (j >= s && j < k)) continue
          if (isBehind(item(k), item(j))) addEdge(k, j)
          if (isBehind(item(j), item(k))) addEdge(j, k)
        }
      }
      const before = (a: number, b: number) => keys[a] < keys[b] || (keys[a] === keys[b] && a < b)
      const heap = new MinHeap(before)
      for (let i = 0; i < n; i++) if (blockers[i] === 0) heap.push(i)
      const done = new Array<boolean>(n).fill(false)
      const order: number[] = []
      while (order.length < n) {
        let pick = -1
        while (heap.size > 0) {
          const top = heap.pop()
          if (!done[top]) {
            pick = top
            break
          }
        }
        if (pick === -1) {
          // A cycle: take the remaining item furthest back.
          for (let i = 0; i < n; i++) if (!done[i] && (pick === -1 || before(i, pick))) pick = i
        }
        done[pick] = true
        order.push(pick)
        const release = (j: number) => {
          if (--blockers[j] === 0 && !done[j]) heap.push(j)
        }
        if (pick < s) staticAhead[pick].forEach(release)
        extraAhead.get(pick)?.forEach(release)
      }
      return order
    },
  }
}

/** A binary min-heap of indices under a strict "comes first" comparison. */
class MinHeap {
  private readonly items: number[] = []
  private readonly before: (a: number, b: number) => boolean

  constructor(before: (a: number, b: number) => boolean) {
    this.before = before
  }

  get size(): number {
    return this.items.length
  }

  push(value: number): void {
    const items = this.items
    items.push(value)
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (!this.before(items[i], items[parent])) break
      ;[items[i], items[parent]] = [items[parent], items[i]]
      i = parent
    }
  }

  pop(): number {
    const items = this.items
    const top = items[0]
    const last = items.pop()!
    if (items.length > 0) {
      items[0] = last
      let i = 0
      for (;;) {
        const left = 2 * i + 1
        const right = left + 1
        let smallest = i
        if (left < items.length && this.before(items[left], items[smallest])) smallest = left
        if (right < items.length && this.before(items[right], items[smallest])) smallest = right
        if (smallest === i) break
        ;[items[i], items[smallest]] = [items[smallest], items[i]]
        i = smallest
      }
    }
    return top
  }
}
