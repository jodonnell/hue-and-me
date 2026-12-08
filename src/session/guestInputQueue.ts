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
 *   nor is a held canister key at the mixer panel (`pour`, 5.4), so the guest's can gets exactly
 *   as many ticks of pouring as the guest held the key for, however late they arrive. Such a
 *   filled-in tick is marked `missing`, so the guest's pour waits for its next input rather than
 *   easing (5.11: the flow speeds up and slows down per input, as the guest predicts);
 * - an input sent while the guest's pour was still easing to a stop (`flowing`) counts as a
 *   held key below: each is a tick of the pour's tail;
 * - with more than `maxQueued` waiting (a burst after a stall), the oldest movement-only inputs
 *   are dropped so the guest doesn't stay far behind (inputs holding interact or a canister key
 *   are kept, since each is a tick of hammering or pouring);
 * - when more than one input has waited for `drainAfterTicks` ticks in a row, two are used in one
 *   tick (the later movement, the command of either, and a hold if either held) until about one
 *   is left, so the queue doesn't keep a burst's delay for the rest of the game. Two commands, or
 *   two held ticks (of interact or of a canister key), are never merged, so no command or tick of
 *   hammering or pouring is lost.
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

const IDLE: PlayerInput = { moveX: 0, moveY: 0, action: 'none', missing: true }

const hasCommand = (input: GuestInput) => input.action !== 'none'

/**
 * A tick of a key held down: interact (hammering) or a canister key (pouring), or of a pour
 * easing to a stop after its key was let go (`flowing`, 5.11).
 */
const holding = (input: GuestInput) =>
  input.hold === true || input.pour !== undefined || input.flowing === true

/** Inputs never dropped when trimming: a command, or a tick of a held key. */
const worthKeeping = (input: GuestInput) => hasCommand(input) || holding(input)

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
    const hold: Pick<PlayerInput, 'hold' | 'pour'> = {
      ...(input.hold ? { hold: true } : {}),
      ...(input.pour !== undefined ? { pour: input.pour } : {}),
    }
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
    if (input.supply !== undefined) result.supply = input.supply
    if (input.claim !== undefined) result.claim = { ...input.claim }
    if (input.ready !== undefined) result.ready = input.ready
    if (input.readyFor !== undefined) result.readyFor = { ...input.readyFor }
    if (input.review !== undefined) result.review = { ...input.review }
    if (input.cart !== undefined) result.cart = { ...input.cart, step: { ...input.cart.step } }
    if (input.restock !== undefined) result.restock = { ...input.restock }
    if (input.machine !== undefined) {
      result.machine = { ...input.machine, step: { ...input.machine.step } }
    }
    if (input.endDay !== undefined) result.endDay = { ...input.endDay }
    if (input.tutorial !== undefined) result.tutorial = { ...input.tutorial }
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
          return { ...last, action: 'none', missing: true }
        }
        return IDLE
      }
      markUsed(input)
      const after = waiting[0]
      // Never merged: two commands, two held ticks, or a held tick (hammering, pouring) with a
      // command, whichever comes first: the merged tick would run the command before the hold
      // (pouring into a can just emptied, or losing the pour before Take the can).
      const mergeable =
        after !== undefined &&
        !(hasCommand(input) && hasCommand(after)) &&
        !(holding(input) && holding(after)) &&
        !(holding(input) && hasCommand(after)) &&
        !(hasCommand(input) && holding(after))
      if (backlogTicks >= drainAfterTicks && after && mergeable) {
        // Catch up: use the next input too, keeping its movement and whichever command there is.
        waiting.shift()
        markUsed(after)
        const hold = input.hold === true || after.hold === true
        const pour = input.pour ?? after.pour
        input = hasCommand(input)
          ? {
              ...after,
              action: input.action,
              seenFocus: input.seenFocus,
              sheen: input.sheen,
              supply: input.supply,
              claim: input.claim,
              ready: input.ready,
              readyFor: input.readyFor,
              review: input.review,
              cart: input.cart,
              restock: input.restock,
              machine: input.machine,
              endDay: input.endDay,
              tutorial: input.tutorial,
            }
          : after
        if (hold) input = { ...input, hold: true }
        if (pour !== undefined) input = { ...input, pour }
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
