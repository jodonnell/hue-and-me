/** Placeholder art colours. Rendering only; matches the menu's ink, cream, teal and orange. */
export const PALETTE = {
  background: 0x3a2f2a,
  ink: 0x2b2420,
  shadow: 0x2b2420,
  cream: 0xfffaf2,
  paper: 0xfbf4e8,

  employeeFloor: 0xe6c39a,
  employeeFloorLine: 0xcfa577,
  customerFloor: 0xf3e9d8,
  customerFloorLine: 0xddcdb4,
  queueMark: 0x1f9e94,
  equipmentMark: 0xf08a3c,
  openingMat: 0xb8a48a,
  entranceMat: 0x9c4a3a,

  wallTop: 0xf6e7cf,
  wallSide: 0xe2c3a1,
  wallBand: 0x1f9e94,
  door: 0x8a5a3c,
  doorLock: 0xf2c14e,

  wood: 0xd59a62,
  woodLight: 0xeec28c,
  counterTop: 0xfff4e2,
  counterBody: 0x5d8fa6,
  metal: 0xb7c0c7,
  metalDark: 0x7d8890,
  mixerBody: 0x6a7fc1,
  shakerBody: 0xe0604a,
  binBody: 0x5f7368,
  screen: 0xbde8c8,
  can: 0xf7f7f2,
  canLid: 0xaab3ba,
  whitePaint: 0xfdfcf7,
  /** Station highlight for the player's focus, and for a disposal waiting to be confirmed. */
  focus: 0xffd84a,
  focusWarning: 0xe0473c,
  /** Floating payment amounts: a sale, and a tip (also the walk-out tip). */
  money: 0x2f8a3e,
  tip: 0xc77a12,
  /** Ring and arrow on the customer of the selected ticket. */
  ticketHighlight: 0x8a4fd8,
  /** Ring and arrow on what the tutorial's current step is about (5.5). */
  tutorial: 0x2f9bff,
  plant: 0x5aa469,

  teal: 0x1f9e94,
  orange: 0xf08a3c,
  shirt: 0xf8f1e6,
  trousers: 0x3e3a52,

  /** One swatch per pigment: red, blue, yellow, green, black, magenta, cyan, brown. */
  pigments: [0xe0473c, 0x3b6fd8, 0xf4c63d, 0x3fa35b, 0x2d2d33, 0xd4489b, 0x3cc4d6, 0x8b5a3b],
} as const

/** A customer's mood as a colour: the patience meter, the order bubble's ring (green to red). */
export const MOOD_COLORS = {
  happy: 0x3fa35b,
  neutral: 0xf4c63d,
  impatient: 0xf08a3c,
  angry: 0xe0473c,
} as const

/** `color` mixed towards black by `amount` (0..1). */
export function shade(color: number, amount: number): number {
  return mix(color, 0x000000, amount)
}

/** `color` mixed towards white by `amount` (0..1). */
export function tint(color: number, amount: number): number {
  return mix(color, 0xffffff, amount)
}

/** Linear mix of two 0xRRGGBB colours. */
export function mix(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t))
  const channel = (shift: number) => {
    const ca = (a >> shift) & 0xff
    const cb = (b >> shift) & 0xff
    return Math.round(ca + (cb - ca) * k) << shift
  }
  return channel(16) | channel(8) | channel(0)
}
