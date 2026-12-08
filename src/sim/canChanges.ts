import { shakingDone } from './cans'
import { CONFIG, type Config } from './config'
import { totalOunces } from './paint'
import type { Can, PlayerId } from './types'

/*
 * What happened to one can between two successive states: picked up, put down, lidded, sealed,
 * poured into, put in a shaker, shaken. Both the sounds (session) and the visual effects (render)
 * are worked out from these, so they agree on what counts as each event. Pure and presentation
 * only: game rules never read it.
 */

export interface CanChange {
  /** The player who took the can into their hands (new from the supply or off a station). */
  pickedUpBy: PlayerId | null
  /** The player who put the can down from their hands into a station slot. */
  putDownBy: PlayerId | null
  /** A lid went on (an auto-lid hammer may get further in the same tick). */
  lidded: boolean
  /** Hammered shut (from a loose or part-hammered lid). */
  sealed: boolean
  /** Put into a shaker, which starts it. */
  shakeStarted: boolean
  /** Finished shaking in this step. */
  shaken: boolean
  /** Ounces went in. */
  poured: boolean
  /** A sheen went in (the first pour of a new can). */
  sheenAdded: boolean
}

/** Who holds `can`, if a player does. */
export function canHolder(can: Readonly<Pick<Can, 'location'>>): PlayerId | null {
  return can.location.kind === 'player' ? can.location.playerId : null
}

/** Whether a can has its lid on (loose, being hammered, sealed or further). */
export function canHasLid(can: Readonly<Pick<Can, 'state'>>): boolean {
  return can.state !== 'empty' && can.state !== 'mixing'
}

/**
 * The change from `old` to `can` (the same can in the next state). `old` undefined means the can
 * is new: only a pickup (from the can supply) can have happened.
 */
export function canChange(
  old: Readonly<Can> | undefined,
  can: Readonly<Can>,
  config: Config = CONFIG
): CanChange {
  const to = canHolder(can)
  if (!old) {
    return {
      pickedUpBy: to,
      putDownBy: null,
      lidded: false,
      sealed: false,
      shakeStarted: false,
      shaken: false,
      poured: false,
      sheenAdded: false,
    }
  }
  const from = canHolder(old)
  return {
    pickedUpBy: !from && to ? to : null,
    putDownBy: from && !to ? from : null,
    lidded: !canHasLid(old) && canHasLid(can),
    sealed: can.state === 'sealed' && (old.state === 'looseLid' || old.state === 'hammering'),
    shakeStarted: can.state === 'shaking' && old.state !== 'shaking',
    shaken: shakingDone(can, config) && !shakingDone(old, config),
    poured: totalOunces(can.ounces) > totalOunces(old.ounces),
    sheenAdded: can.sheen !== null && old.sheen === null,
  }
}
