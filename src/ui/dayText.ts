import type { DayHud, ReviewCanHud } from '@/src/session'
import { CONFIG, colorByCode, type CanState, type DayPhase } from '@/src/sim'

/* Words for the business day on screen: the clock at the top centre, the results and review. */

export const PHASE_LABELS: Record<DayPhase, string> = {
  beforeOpening: 'Before opening',
  open: 'Open',
  afterHours: 'After hours',
  lightsOut: 'Lights out',
  results: 'Closed',
}

/** Seconds as m:ss. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * What the clock at the top centre says, e.g. "Open · 3:42" (the day's number is in the top
 * left, beside the cash).
 */
export function dayClockText(day: DayHud): string {
  const parts: string[] = []
  if (day.phase === 'beforeOpening' && day.secondsLeft !== null) {
    parts.push(`Opening in ${day.secondsLeft}`)
  } else {
    parts.push(PHASE_LABELS[day.phase])
    if ((day.phase === 'open' || day.phase === 'afterHours') && day.secondsLeft !== null) {
      parts.push(clockText(day.secondsLeft))
    }
  }
  return parts.join(' · ')
}

/** Whole dollars, with a minus sign for a loss: "$12", "−$5". */
export function moneyText(dollars: number): string {
  return dollars < 0 ? `−$${-dollars}` : `$${dollars}`
}

/** A rating's name, or "No rating". */
export function ratingText(medal: 'gold' | 'silver' | 'bronze' | null): string {
  return medal === null ? 'No rating' : `${medal[0].toUpperCase()}${medal.slice(1)}`
}

const STATE_LABELS: Record<CanState, string> = {
  empty: 'empty',
  base: 'a base, not mixed',
  baseShaking: 'a base in the shaker',
  baseMixed: 'a mixed base',
  mixing: 'being mixed',
  looseLid: 'lid on, not hammered',
  hammering: 'half hammered',
  sealed: 'sealed',
  shaking: 'shaking',
  finished: 'finished',
  ready: 'finished',
  stored: 'finished',
}

const PLACE_LABELS: Partial<Record<ReviewCanHud['place'], string>> = {
  shelf: 'on the shelf',
  mixer: 'in the mixer',
  baseStation: 'at the base station',
  lidStation: 'at the lid station',
  shaker: 'in the shaker',
  frontCounter: 'on the counter',
  pickupArea: 'in the pickup area',
}

/** What a review entry is, e.g. "Sky Blue Matte, finished". */
export function reviewCanName(can: ReviewCanHud): string {
  const sheen = CONFIG.sheens.find((s) => s.id === can.sheen)?.name
  const color = can.color
    ? (colorByCode(can.color)?.name ?? can.color)
    : can.ounces > 0
      ? 'Custom mix'
      : 'Empty can'
  const state = can.completed ? 'finished' : STATE_LABELS[can.state]
  return `${[color, sheen].filter(Boolean).join(' ')}, ${state}`
}

/** Where a review entry is, e.g. "in Theo's hands". */
export function reviewCanPlace(can: ReviewCanHud, partnerName: string): string {
  if (can.place === 'hands')
    return can.heldBy === 'self' ? 'in your hands' : `in ${partnerName}'s hands`
  if (can.machine) {
    // "in shaker 2", "in the express shaker", "at lid station 2", "on the auto-lid hammer".
    const numbered = /\d$/.test(can.machine)
    const name = can.machine.toLowerCase()
    const at = can.machineKind === 'autoLidHammer' ? 'on' : can.place === 'lidStation' ? 'at' : 'in'
    return numbered ? `${at} ${name}` : `${at} the ${name}`
  }
  return PLACE_LABELS[can.place] ?? 'on a counter'
}
