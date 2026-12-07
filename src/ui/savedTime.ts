/** A save time as the player's clock shows it (e.g. "7 Dec 2026, 15:04"). */
export function savedTime(at: number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
