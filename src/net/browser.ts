/*
 * Small browser helpers the connection code shares: random ids, `localStorage` and the page
 * going away. Each falls back quietly outside a browser (tests, server-side tools).
 */

/** Fills an array with random bytes. Default: `crypto.getRandomValues`. */
export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => void

/** `crypto.getRandomValues`, as a `RandomBytes`. */
export const cryptoBytes: RandomBytes = (bytes) => {
  crypto.getRandomValues(bytes)
}

/** `count` bytes from `randomBytes` (default `crypto.getRandomValues`), as lowercase hex. */
export function randomHex(count: number, randomBytes: RandomBytes = cryptoBytes): string {
  const bytes = new Uint8Array(count)
  randomBytes(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** `localStorage`, or `null` where it can't be used. */
export function pageStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Calls `listener` when the page goes away; returns a function that stops. */
export type OnPageHide = (listener: () => void) => () => void

/** The window's `pagehide` event (nothing outside a browser). */
export const windowPageHide: OnPageHide = (listener) => {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('pagehide', listener)
  return () => window.removeEventListener('pagehide', listener)
}
