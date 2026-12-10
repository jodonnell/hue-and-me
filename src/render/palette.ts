/** The art's colours. Rendering only; matches the menu's ink, cream, teal and orange. */
export const PALETTE = {
  /** Night outside the store (the lit shop reads as a warm diorama against it). */
  background: 0x262b39,
  ink: 0x2b2420,
  /** Outline of everything but the characters: softer and warmer than ink. */
  edge: 0x5b4636,
  shadow: 0x2b2420,
  cream: 0xfffaf2,
  paper: 0xfbf4e8,

  employeeFloor: 0xb8703f,
  employeeFloorLine: 0x6f3a1c,
  /** Plank tones, cycled across the boards so the floor doesn't read as one flat colour. */
  floorPlanks: [0xb8703f, 0xab6536, 0xc47e4a, 0xa55e32, 0xbd7744],
  customerFloor: 0xd9c9b2,
  customerFloorLine: 0xc9baa5,
  queueMark: 0x1f9e94,
  equipmentMark: 0xf08a3c,
  openingMat: 0xb8a48a,
  entranceMat: 0x9c4a3a,

  wallTop: 0xf6efe4,
  wallSide: 0xe2c3a1,
  wallBand: 0x1f9e94,
  /** Subway tiles on the tall walls, their grout, and the deep green beadboard under them. */
  wallTile: 0xe8d9c0,
  wallGrout: 0xcbb592,
  wainscot: 0x2f6650,
  /** The low front walls: a pale stone ledge. */
  ledgeTop: 0xf2ece3,
  ledgeSide: 0xd8cbb9,
  /** The side of the building's floor slab, below floor level. */
  slab: 0xb59a80,
  lampShade: 0x2e2a2c,
  lampLight: 0xffc879,
  leaf: 0x4f8f4a,
  leafDark: 0x2f6a38,
  pot: 0xc4673f,
  door: 0x8a5a3c,
  doorLock: 0xf2c14e,

  wood: 0xc07f4c,
  woodLight: 0xe2ab74,
  /** Pale marble on the counters, with grey veins. */
  counterTop: 0xf6f3ee,
  counterVein: 0xcfc8c0,
  /** The counters' bodies: deep green beadboard, like the wall's wainscot. */
  counterBody: 0x2f6650,
  advancedMixerBody: 0x2f7f79,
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
