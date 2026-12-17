/*
 * Where a customer's dog is (5.4 of the characters plan): it trots along the way its customer came, a
 * little behind, and sits at their heel while they stand. Only a look, worked out on each screen from
 * where its customer is drawn, so it never moves anyone and nobody waits for it. Pure, no three.js:
 * `characters.ts` draws it. Distances in tiles, times in ms.
 */

export const DOG_WALK = {
  /**
   * How far behind its customer it follows, along the way they came: where its hips are, so its head
   * stays clear of their heels.
   */
  behind: 0.8,
  /**
   * Where it sits while they stand (its hips): behind them and to one side, its head (sat up) clear
   * of their legs and coat.
   */
  sitBack: 0.55,
  sitAside: 0.22,
  /** Its fastest trot (tiles a second): faster than a customer walks, so it catches up. */
  speed: 3.6,
  /** Further than this from where it should be (a jump, or a screen that has just joined), it's there at once. */
  snap: 2.5,
  /** Standing still at their heel this long, it sits; sitting down or getting up takes this long. */
  settleMs: 250,
  sitMs: 220,
  /** How far apart the points of the customer's way it keeps are, and how many. */
  every: 0.06,
  points: 24,
} as const

/** A customer as their dog goes by them. */
export interface Walked {
  x: number
  y: number
  /** The way they face, as the sim has it (`headingOf`): which way is behind them while they stand. */
  facing: number
  moving: boolean
}

export interface DogPlace {
  x: number
  y: number
  /** The way it faces (`headingOf`). */
  heading: number
  /** How far it went this step (tiles): its legs go by it. */
  moved: number
  /** How far it is sat down, 0..1. */
  sit: number
}

export interface DogWalk {
  readonly place: Readonly<DogPlace>
  /** Moves it on `deltaMs` behind `customer` (at once to where it ends up with reduced motion). */
  step(
    customer: Readonly<Walked>,
    side: 1 | -1,
    deltaMs: number,
    still: boolean
  ): Readonly<DogPlace>
}

/** The short way round from `from` to `to` (radians). */
function turnBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

export function createDogWalk(): DogWalk {
  const { points } = DOG_WALK
  // The customer's way, newest last, as a ring of points.
  const xs = new Float64Array(points)
  const ys = new Float64Array(points)
  let count = 0
  let newest = -1
  const place: DogPlace = { x: 0, y: 0, heading: 0, moved: 0, sit: 0 }
  let started = false
  let settledMs = 0
  /** Where it sits, fixed as they stop, so it doesn't swing round as they turn to the register. */
  const heel = { x: 0, y: 0, facing: 0, set: false }
  const target = { x: 0, y: 0 }

  function remember(x: number, y: number): void {
    if (count > 0 && Math.hypot(x - xs[newest], y - ys[newest]) < DOG_WALK.every) return
    newest = (newest + 1) % points
    xs[newest] = x
    ys[newest] = y
    count = Math.min(points, count + 1)
  }

  /** The point `behind` back along their way from (x, y), or the oldest one kept. */
  function alongTheWay(x: number, y: number, behind: number): void {
    let left = behind
    let [ax, ay] = [x, y]
    for (let i = 0; i < count; i++) {
      const j = (newest - i + points) % points
      const [bx, by] = [xs[j], ys[j]]
      const length = Math.hypot(bx - ax, by - ay)
      if (length >= left && length > 0) {
        const t = left / length
        target.x = ax + (bx - ax) * t
        target.y = ay + (by - ay) * t
        return
      }
      left -= length
      ;[ax, ay] = [bx, by]
    }
    target.x = ax
    target.y = ay
  }

  return {
    place,
    step(customer, side, deltaMs, still) {
      const dt = Math.max(0, deltaMs)
      if (!started) {
        // It comes in behind them.
        started = true
        place.x = customer.x - Math.sin(customer.facing) * DOG_WALK.behind
        place.y = customer.y - Math.cos(customer.facing) * DOG_WALK.behind
        place.heading = customer.facing
        remember(place.x, place.y)
      }
      remember(customer.x, customer.y)
      if (customer.moving) {
        heel.set = false
        alongTheWay(customer.x, customer.y, DOG_WALK.behind)
      } else {
        if (!heel.set) {
          heel.set = true
          heel.facing = customer.facing
        }
        // Behind them, as they face, and a little to its side (their left is +x facing south).
        const [ahead, across] = [heel.facing, heel.facing + Math.PI / 2]
        heel.x =
          customer.x -
          Math.sin(ahead) * DOG_WALK.sitBack +
          Math.sin(across) * side * DOG_WALK.sitAside
        heel.y =
          customer.y -
          Math.cos(ahead) * DOG_WALK.sitBack +
          Math.cos(across) * side * DOG_WALK.sitAside
        target.x = heel.x
        target.y = heel.y
      }
      const dx = target.x - place.x
      const dy = target.y - place.y
      const apart = Math.hypot(dx, dy)
      const most = still || apart > DOG_WALK.snap ? apart : (DOG_WALK.speed * dt) / 1000
      const go = Math.min(apart, most)
      place.moved = still ? 0 : go
      if (go > 1e-4) {
        place.x += (dx / apart) * go
        place.y += (dy / apart) * go
      }
      // It faces the way it trots; standing, the way they face.
      const facing = go > 0.002 ? Math.atan2(dx, dy) : heel.set ? heel.facing : place.heading
      const turn = turnBetween(place.heading, facing)
      place.heading += still ? turn : turn * Math.min(1, dt / 90)
      // At their heel, standing still a moment, it sits.
      const resting = !customer.moving && apart - go < 0.02
      settledMs = resting ? settledMs + dt : 0
      const sitting = resting && (still || settledMs >= DOG_WALK.settleMs)
      const ease = still ? 1 : dt / DOG_WALK.sitMs
      place.sit = Math.min(1, Math.max(0, place.sit + (sitting ? ease : -ease)))
      return place
    },
  }
}

/**
 * How far its tail is swung to one side (radians) at `nowMs`: a quick, wide wag while its customer is
 * served and leaving (`happy`), a slow, small one as it trots, none sat waiting or with reduced
 * motion.
 */
export function tailWag(nowMs: number, happy: boolean, trotting: boolean, still: boolean): number {
  if (still) return 0
  if (happy) return Math.sin((nowMs / 150) * Math.PI) * 0.7
  return trotting ? Math.sin((nowMs / 420) * Math.PI) * 0.18 : 0
}
