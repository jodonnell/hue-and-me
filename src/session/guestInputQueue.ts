import type { GuestInput } from '@/src/net'
import type { PlayerInput } from '@/src/sim'

/*
 * The host's queue of the guest's inputs. The guest sends one input per tick, numbered; the host
 * takes one per tick of its own. The network may deliver them late, in bursts, or (from a broken
 * or hostile client) repeated or out of order, so:
 * - an input numbered at or below one already used or dropped, or already waiting, is ignored,
 *   so no command ever runs twice;
 * - out-of-order inputs are put back in order; a missing number is skipped once a later one is
 *   used;
 * - with nothing waiting, the last movement is repeated for `holdTicks` ticks (a late input most
 *   likely continues it), then the guest stands still;
 * - with more than `maxQueued` waiting (a burst after a stall), the oldest movement-only inputs
 *   are dropped so the guest doesn't stay far behind;
 * - when more than one input has waited for `drainAfterTicks` ticks in a row, two are used in one
 *   tick (the later movement, and the command of either) until about one is left, so the queue
 *   doesn't keep a burst's delay for the rest of the game.
 * Commands are never dropped (except beyond `maxHeld`, which only a flooding client reaches), and
 * each runs once. `ack` is the highest number used so far, which the host sends back in
 * snapshots.
 */

export interface GuestInputQueue {
  /** Adds an input from the guest. Returns false if it was ignored (stale or repeated). */
  push(input: GuestInput): boolean
  /** The guest's input for the next host tick. */
  next(): PlayerInput
  /** The highest input number used so far; 0 before any. */
  readonly ack: number
  /** Inputs waiting. */
  readonly size: number
}

export interface GuestInputQueueOptions {
  holdTicks: number
  maxQueued: number
  drainAfterTicks: number
  maxHeld: number
}

const IDLE: PlayerInput = { moveX: 0, moveY: 0, action: 'none' }

const hasCommand = (input: GuestInput) => input.action !== 'none'

export function createGuestInputQueue({
  holdTicks,
  maxQueued,
  drainAfterTicks,
  maxHeld,
}: GuestInputQueueOptions): GuestInputQueue {
  let waiting: GuestInput[] = []
  let ack = 0
  /** Inputs at or below this number were used or dropped. */
  let floor = 0
  let last: Pick<PlayerInput, 'moveX' | 'moveY'> = { moveX: 0, moveY: 0 }
  let holdLeft = 0
  let backlogTicks = 0

  /** Drops the oldest movement-only inputs until at most `limit` wait (commands stay). */
  const trim = (limit: number) => {
    let excess = waiting.length - limit
    if (excess <= 0) return
    waiting = waiting.filter((input) => {
      if (excess <= 0 || hasCommand(input)) return true
      excess--
      floor = Math.max(floor, input.seq)
      return false
    })
  }

  const toPlayerInput = (input: GuestInput): PlayerInput => {
    if (!hasCommand(input)) return { moveX: input.moveX, moveY: input.moveY, action: 'none' }
    const result: PlayerInput = {
      moveX: input.moveX,
      moveY: input.moveY,
      action: input.action,
      seenFocus: input.seenFocus,
    }
    if (input.sheen !== undefined) result.sheen = input.sheen
    if (input.pours !== undefined) result.pours = [...input.pours]
    return result
  }

  const markUsed = (input: GuestInput) => {
    ack = Math.max(ack, input.seq)
    floor = Math.max(floor, input.seq)
  }

  return {
    push(input) {
      if (input.seq <= floor || waiting.some((w) => w.seq === input.seq)) return false
      waiting.push(input)
      waiting.sort((a, b) => a.seq - b.seq)
      trim(maxHeld)
      // Only a flood of commands gets here; the oldest go.
      if (waiting.length > maxHeld) waiting = waiting.slice(-maxHeld)
      return true
    },
    next() {
      trim(maxQueued)
      backlogTicks = waiting.length > 1 ? backlogTicks + 1 : 0
      let input = waiting.shift()
      if (!input) {
        if (holdLeft > 0) {
          holdLeft--
          return { ...last, action: 'none' }
        }
        return IDLE
      }
      markUsed(input)
      const after = waiting[0]
      if (backlogTicks >= drainAfterTicks && after && !(hasCommand(input) && hasCommand(after))) {
        // Catch up: use the next input too, keeping its movement and whichever command there is.
        waiting.shift()
        markUsed(after)
        input = hasCommand(input)
          ? {
              ...after,
              action: input.action,
              seenFocus: input.seenFocus,
              sheen: input.sheen,
              pours: input.pours,
            }
          : after
      }
      last = { moveX: input.moveX, moveY: input.moveY }
      holdLeft = holdTicks
      return toPlayerInput(input)
    },
    get ack() {
      return ack
    },
    get size() {
      return waiting.length
    },
  }
}
