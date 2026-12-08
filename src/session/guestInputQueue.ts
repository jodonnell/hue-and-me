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
 *   likely continues it), then the guest stands still; a held interact (`hold`, hammering) is
 *   never repeated, so hammering stops the moment inputs stop, and catches up when they arrive;
 * - with more than `maxQueued` waiting (a burst after a stall), the oldest movement-only inputs
 *   are dropped so the guest doesn't stay far behind (inputs holding interact are kept, since
 *   each is a tick of hammering);
 * - when more than one input has waited for `drainAfterTicks` ticks in a row, two are used in one
 *   tick (the later movement, the command of either, and a hold if either held) until about one
 *   is left, so the queue doesn't keep a burst's delay for the rest of the game. Two commands, or
 *   two held ticks, are never merged, so no command or tick of hammering is lost.
 * Commands and holds are never dropped (except beyond `maxHeld`, which only a flooding client reaches), and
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

/** Inputs never dropped when trimming: a command, or a tick of held interact (hammering). */
const worthKeeping = (input: GuestInput) => hasCommand(input) || input.hold === true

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

  /** Drops the oldest movement-only inputs until at most `limit` wait (commands and holds stay). */
  const trim = (limit: number) => {
    let excess = waiting.length - limit
    if (excess <= 0) return
    waiting = waiting.filter((input) => {
      if (excess <= 0 || worthKeeping(input)) return true
      excess--
      floor = Math.max(floor, input.seq)
      return false
    })
  }

  const toPlayerInput = (input: GuestInput): PlayerInput => {
    const hold: Pick<PlayerInput, 'hold'> = input.hold ? { hold: true } : {}
    if (!hasCommand(input)) {
      return { moveX: input.moveX, moveY: input.moveY, action: 'none', ...hold }
    }
    const result: PlayerInput = {
      moveX: input.moveX,
      moveY: input.moveY,
      action: input.action,
      seenFocus: input.seenFocus,
      ...hold,
    }
    if (input.sheen !== undefined) result.sheen = input.sheen
    if (input.pours !== undefined) result.pours = [...input.pours]
    if (input.claim !== undefined) result.claim = { ...input.claim }
    if (input.ready !== undefined) result.ready = input.ready
    if (input.readyFor !== undefined) result.readyFor = { ...input.readyFor }
    if (input.review !== undefined) result.review = { ...input.review }
    if (input.cart !== undefined) result.cart = { ...input.cart, step: { ...input.cart.step } }
    if (input.machine !== undefined) {
      result.machine = { ...input.machine, step: { ...input.machine.step } }
    }
    if (input.endDay !== undefined) result.endDay = { ...input.endDay }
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
      const bothCommands = after && hasCommand(input) && hasCommand(after)
      const bothHold = after && input.hold === true && after.hold === true
      if (backlogTicks >= drainAfterTicks && after && !bothCommands && !bothHold) {
        // Catch up: use the next input too, keeping its movement and whichever command there is.
        waiting.shift()
        markUsed(after)
        const hold = input.hold === true || after.hold === true
        input = hasCommand(input)
          ? {
              ...after,
              action: input.action,
              seenFocus: input.seenFocus,
              sheen: input.sheen,
              pours: input.pours,
              claim: input.claim,
              ready: input.ready,
              readyFor: input.readyFor,
              review: input.review,
              cart: input.cart,
              machine: input.machine,
              endDay: input.endDay,
            }
          : after
        if (hold) input = { ...input, hold: true }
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
