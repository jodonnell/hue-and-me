/*
 * Where a customer's dog is (5.4 of the characters plan): it trots along the way its customer came, a
 * little behind, and sits beside them while they stand. Only a look, worked out on each screen from
 * where its customer is drawn, so it never moves anyone and nobody waits for it. Pure, no three.js:
 * `characters.ts` draws it. Distances in tiles, times in ms.
 */

export const DOG_WALK = {
  /**
   * How far behind its customer it follows, along the way they came: where its hips are, so its head
   * stays clear of their heels.
   */
  behind: 0.85,
  /**
   * Where it sits while they stand (`heelOf`): beside them on the side nearer the camera, where it
   * shows, and a little further from the camera than they are, so it stays behind the paint in their
   * hand. Its middle is there, so all of it stays on their own tile, out of the walkways.
   */
  sitAside: 0.33,
  sitAway: 0.12,
  /** From its middle back to its hips, sat (as drawn: it's about twice this long, hips to nose). */
  hipsBack: 0.25,
  /** Its fastest trot (tiles a second): faster than a customer walks, so it catches up. */
  speed: 3.6,
  /** Further than this from where it should be (a jump, or a screen that has just joined), it's there at once. */
  snap: 2.5,
  /** Standing still beside them this long, it sits; sitting down or getting up takes this long. */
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
  step(customer: Readonly<Walked>, deltaMs: number, still: boolean): Readonly<DogPlace>
}

/**
 * Where a dog sits (its hips) beside someone standing at (`x`, `y`) facing `facing`, written into
 * `out`: on the side of them nearer the camera (which looks from the south-east), its middle a step
 * aside and a little away from the camera, facing the way they do. Both screens share the camera, so
 * they agree.
 */
export function heelOf(x: number, y: number, facing: number, out: { x: number; y: number }): void {
  const aheadX = Math.sin(facing)
  const aheadY = Math.cos(facing)
  // Their left is (cos, -sin) of the way they face: it's the nearer side if it points south-east.
  const side = Math.cos(facing) - Math.sin(facing) >= 0 ? 1 : -1
  const leftX = Math.cos(facing) * side
  const leftY = -Math.sin(facing) * side
  // Away from the camera along the way they face: ahead if they face away, behind if they face it.
  const away = aheadX + aheadY > 0 ? -DOG_WALK.sitAway : DOG_WALK.sitAway
  out.x = x + leftX * DOG_WALK.sitAside + aheadX * (away - DOG_WALK.hipsBack)
  out.y = y + leftY * DOG_WALK.sitAside + aheadY * (away - DOG_WALK.hipsBack)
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
    let ax = x
    let ay = y
    for (let i = 0; i < count; i++) {
      const j = (newest - i + points) % points
      const bx = xs[j]
      const by = ys[j]
      const length = Math.hypot(bx - ax, by - ay)
      if (length >= left && length > 0) {
        const t = left / length
        target.x = ax + (bx - ax) * t
        target.y = ay + (by - ay) * t
        return
      }
      left -= length
      ax = bx
      ay = by
    }
    target.x = ax
    target.y = ay
  }

  return {
    place,
    step(customer, deltaMs, still) {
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
        heelOf(customer.x, customer.y, heel.facing, heel)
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
      // Beside them, standing still a moment, it sits.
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
