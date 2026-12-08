import type { SignalEntry } from '@/src/session'
import { PING_ICON, quickMessage, type PlayerId } from '@/src/sim'

/*
 * Words for pings and quick messages (the UI spec): every one is said in text with its icon, so
 * nothing relies on color or the marker alone.
 */

/** The icon shown with a signal: the ping symbol, or the quick message's own. */
export function signalIcon(entry: Pick<SignalEntry, 'signal'>): string {
  return entry.signal.kind === 'ping' ? PING_ICON : quickMessage(entry.signal.message).icon
}

/**
 * One line for the feed: "Jacob pinged the shaker", "You pinged order #3", "Jacob: Paint is ready
 * (the shaker)", "You: Check warehouse". `names` gives each player's name; your own say "You".
 */
export function signalText(
  entry: Pick<SignalEntry, 'signal' | 'subject' | 'self' | 'from'>,
  names: Partial<Record<PlayerId, string>>
): string {
  const who = entry.self ? 'You' : (names[entry.from] ?? 'Your partner')
  if (entry.signal.kind === 'ping') return `${who} pinged ${entry.subject ?? 'something'}`
  const text = quickMessage(entry.signal.message).text
  return entry.subject ? `${who}: ${text} (${entry.subject})` : `${who}: ${text}`
}
