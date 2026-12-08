import type { DayHud } from '@/src/session'
import type { DayPhase } from '@/src/sim'

/* Words for the business day on screen (the clock at the top centre). */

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

/** What the clock says, e.g. "Day 2 · Open · 3:42". */
export function dayClockText(day: DayHud): string {
  const parts = [`Day ${day.number}`]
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
