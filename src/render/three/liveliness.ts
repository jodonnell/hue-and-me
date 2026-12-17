/*
 * Small movements that make the 3D store feel alive: blinking, heads that turn a little after the
 * body, a bounce in the step, and things rattling beside a running shaker. Pure, no three.js.
 */

const hash = (a: number, b: number) => {
  const wave = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return wave - Math.floor(wave)
}

const BLINK_EVERY_MS = 3800
const BLINK_MS = 130

/** Whether person number `who` has their eyes shut: now and then, each in their own time. */
export function blinking(who: number, nowMs: number): boolean {
  const time = nowMs + hash(who, 1) * BLINK_EVERY_MS
  const turn = Math.floor(time / BLINK_EVERY_MS)
  const start = hash(turn, who + 2) * (BLINK_EVERY_MS - BLINK_MS)
  const since = time - turn * BLINK_EVERY_MS - start
  return since >= 0 && since < BLINK_MS
}

/** How quickly a head catches its body up (two thirds of the way, ms), and the most it trails. */
const LAG_MS = 110
const MOST_LAG = 0.5

/** How far a head trails its body (radians), `deltaMs` after the body turned by `turned`. */
export function headLag(lag: number, turned: number, deltaMs: number, still: boolean): number {
  if (still) return 0
  // The short way round, however the turn was counted.
  const short = Math.atan2(Math.sin(turned), Math.cos(turned))
  const behind = Math.max(-MOST_LAG, Math.min(MOST_LAG, lag - short))
  const next = behind * Math.exp(-Math.max(0, deltaMs) / LAG_MS)
  return Math.abs(next) < 0.001 ? 0 : next
}

/** How tall a walking body is at `phase` of its stride: stretched at the top of each step, pressed between. */
export function stepStretch(phase: number, walk: number): number {
  return 1 + 0.028 * Math.cos(phase * 2) * walk
}

export interface Placed {
  x: number
  y: number
  width: number
  height: number
}

/** How much of a shaker's shaking (0..1) reaches something standing at `thing`. */
export function rattle(shaker: Placed, thing: Placed): number {
  const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1)
  const dx = gap(shaker.x, shaker.x + shaker.width, thing.x, thing.x + thing.width)
  const dy = gap(shaker.y, shaker.y + shaker.height, thing.y, thing.y + thing.height)
  // Only what stands right beside it.
  return Math.hypot(dx, dy) < 0.5 ? 0.3 : 0
}
