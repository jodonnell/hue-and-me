import type { Doing } from './doing'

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

/**
 * Standing idle (2.5 of the characters plan): after a few seconds with nothing to do, now and then a
 * look round or a wipe of the hands. Rare: each `cycleMs` has one at most, starting somewhere in its
 * first `startWithinMs`, and some have none.
 */
export const IDLE = {
  afterMs: 4000,
  cycleMs: 12000,
  startWithinMs: 4000,
  skip: 0.25,
  /** The share of them that are looks round (the rest are wipes). */
  looks: 0.55,
} as const

export type IdlePose = 'lookRound' | 'wipeHands'

/**
 * Whether someone is standing idle, for the wait before an idle gesture: still, with nothing in hand,
 * no reach or nod playing, not at a mixer's panel, and doing no work at all (`doing.ts`), even work
 * they're shown at rest for (hammering from just out of reach). Anything else starts the wait again.
 */
export function standingIdle(who: {
  moving: boolean
  carrying: boolean
  gesturing: boolean
  atPanel: boolean
  doing: Doing | undefined
}): boolean {
  return (
    !who.moving &&
    !who.carrying &&
    !who.gesturing &&
    !who.atPanel &&
    (who.doing === undefined || who.doing === 'nothing')
  )
}

/** A number for `id`, the same on every screen. */
export function idOf(id: string): number {
  let n = 7
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 100003
  return n
}

/**
 * What someone idle for `idleMs` is doing now, and how far into it they are (ms), or `null` for
 * standing still: from `who` (`idOf`) and the time alone, so each is in their own time and every
 * screen agrees. `lengthOf` says how long each goes on.
 */
export function idleGesture(
  who: number,
  idleMs: number,
  lengthOf: (pose: IdlePose) => number
): { pose: IdlePose; atMs: number } | null {
  const since = idleMs - IDLE.afterMs
  if (!(since >= 0)) return null
  const cycle = Math.floor(since / IDLE.cycleMs)
  if (hash(who + 11, cycle) < IDLE.skip) return null
  const pose: IdlePose = hash(who + 23, cycle) < IDLE.looks ? 'lookRound' : 'wipeHands'
  const atMs = since - cycle * IDLE.cycleMs - hash(who + 37, cycle) * IDLE.startWithinMs
  return atMs >= 0 && atMs < lengthOf(pose) ? { pose, atMs } : null
}

/** How much faster or slower than the clock each customer waits, at most, and how far apart they start. */
export const WAITING = { pace: 0.16, spreadMs: 60000 } as const

/**
 * The moment of their waiting (`WAIT` in `acting.ts`) customer `who` (`idOf`) is at, `clockMs` into
 * the game (by its ticks, so both screens agree): each starts somewhere of their own and goes a
 * little faster or slower than the rest, so a queue never moves in step, nor falls into it.
 */
export function waitingMs(who: number, clockMs: number): number {
  const pace = 1 + WAITING.pace * (2 * hash(who + 41, 3) - 1)
  return Math.max(0, clockMs) * pace + hash(who + 53, 5) * WAITING.spreadMs
}
