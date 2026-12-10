import { Container, Graphics } from 'pixi.js'
import type { ArtKey, DecorFace, DecorKind } from '../artKeys'
import { worldToScreen } from '../iso'
import { isoCircleRadii } from '../isoShapes'
import { PALETTE, mix, shade, tint } from '../palette'
import { EDGE, edgeOf, faceText, panel, splat } from './kit'
import { WINDOW } from '../storeDecor'

/*
 * The store's decoration (see `drawArt.ts`): posters, the sign, windows, lamps and plants on the
 * walls, and the made-up brand names on posters, cartons and crates.
 */

/**
 * Posters and the sign are drawn at their original size, then enlarged and lifted on the (taller)
 * wall: scaling evenly about a point on the wall's face keeps them flat on it.
 */
const DECOR_ENLARGE: Partial<Record<DecorKind, { scale: number; lift: number }>> = {
  storeSign: { scale: 1.25, lift: 18 },
  swatchPoster: { scale: 1.18, lift: 18 },
  brandPoster: { scale: 1.18, lift: 18 },
  primerPoster: { scale: 1.18, lift: 18 },
  exteriorPoster: { scale: 1.18, lift: 18 },
}
/** The height on the wall (in the original drawing) that posters are enlarged about. */
const DECOR_MIDDLE = 67

export function enlargeDecor(holder: Container, key: ArtKey): void {
  if (!key.startsWith('decor/')) return
  const [, kind, face] = key.split('/') as [string, DecorKind, DecorFace]
  const enlarge = DECOR_ENLARGE[kind]
  if (!enlarge) return
  const width = kind === 'storeSign' ? 2 : 1
  const middle = decorPoint(face, width, width / 2, DECOR_MIDDLE)
  const lifted = decorPoint(face, width, width / 2, DECOR_MIDDLE + enlarge.lift)
  holder.pivot.set(middle.x, middle.y)
  holder.position.set(lifted.x, lifted.y)
  holder.scale.set(enlarge.scale)
}

/** Made-up brand names on posters, cartons and crates (no real paint brand). */
export const BRANDS = {
  poster: 'SWIRLOO!',
  primer: 'PRIMLY',
  cans: 'TWIRLWELL',
  cartons: ['SWIRLOO', 'DABBLETON'],
} as const

/**
 * A point on a wall decoration's face, `a` tiles from its left edge (as seen) and `z` pixels up.
 * The face lies against the wall, on the decoration's anchor line.
 */
function decorPoint(face: DecorFace, width: number, a: number, z: number) {
  return face === 'south' ? worldToScreen(a, 0, z) : worldToScreen(0, width - a, z)
}

/** A quad on a decoration's face, from `a0` to `a1` across and `z0` to `z1` up. */
function decorQuad(
  face: DecorFace,
  width: number,
  a0: number,
  a1: number,
  z0: number,
  z1: number
): number[] {
  const p = (a: number, z: number) => decorPoint(face, width, a, z)
  const corners = [p(a0, z0), p(a1, z0), p(a1, z1), p(a0, z1)]
  return corners.flatMap((c) => [c.x, c.y])
}

/**
 * Posters and the store's sign, flat on a back wall: swatch cards, a made-up paint brand, a
 * primer advert, and a wooden "Hue & Me" sign with paint dripping off it.
 */
export function drawDecor(g: Graphics, kind: DecorKind, face: DecorFace): void {
  const width = kind === 'storeSign' ? 2 : 1
  const quad = (a0: number, a1: number, z0: number, z1: number) =>
    decorQuad(face, width, a0, a1, z0, z1)
  const at = (a: number, z: number) => decorPoint(face, width, a, z)
  // A thin shadow behind each poster, as if it stood a little off the wall.
  const shadowed = (a0: number, a1: number, z0: number, z1: number) =>
    g.poly(quad(a0 + 0.03, a1 + 0.03, z0 - 3, z1 - 3)).fill({ color: PALETTE.shadow, alpha: 0.18 })
  switch (kind) {
    case 'lamp':
      drawLamp(g, face)
      return
    case 'hangingPlant':
      drawHangingPlant(g, face)
      return
    case 'window':
      drawWindow(g, face, quad, at)
      return
    case 'storeSign': {
      // Lettering painted straight on the tiles, over a swoosh of brush strokes in paint colours.
      const strokes = [PALETTE.teal, PALETTE.pigments[2], PALETTE.orange, PALETTE.pigments[0]]
      strokes.forEach((color, i) => {
        const z = 50 - i * 5
        const a0 = 0.35 + i * 0.05
        const a1 = 1.55 - i * 0.12
        g.poly(quad(a0, a1, z, z + 6)).fill({ color, alpha: 0.92 })
        // A drip off the end of each stroke.
        const drip = at(a0 + 0.06 + i * 0.03, z)
        g.roundRect(drip.x - 1.5, drip.y - 1, 3, 6 + i * 2, 1.5).fill(color)
      })
      faceText('HUE & ME', at(1, 88), face, 26, PALETTE.ink)
      faceText('PAINT CO.', at(1, 66), face, 13, shade(PALETTE.teal, 0.2))
      return
    }
    case 'swatchPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.cream)
      g.poly(quad(0.14, 0.86, 86, 100)).fill(PALETTE.teal)
      faceText('SWATCHES', at(0.5, 93), face, 7, PALETTE.cream)
      const chips = PALETTE.pigments
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const a = 0.21 + col * 0.2
          const z = 42 + (2 - row) * 14
          g.poly(quad(a, a + 0.16, z, z + 10))
            .fill(tint(chips[(row * 3 + col) % chips.length], row === 0 ? 0.45 : 0))
            .stroke({ width: 1, color: EDGE })
        }
      }
      return
    }
    case 'brandPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.orange)
      // A big splash with a can in front of it.
      const middle = at(0.5, 62)
      splat(g, middle.x, middle.y - 2, 9, PALETTE.cream, 0.9)
      g.poly(quad(0.38, 0.62, 50, 70))
        .fill(PALETTE.can)
        .stroke({ width: 1.5, color: EDGE })
      g.poly(quad(0.38, 0.62, 56, 63)).fill(PALETTE.pigments[1])
      faceText(BRANDS.poster, at(0.5, 86), face, 10, PALETTE.cream)
      faceText('one-coat wonder', at(0.5, 41), face, 5, PALETTE.ink, '600')
      return
    }
    case 'primerPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.teal)
      // A brush with a fresh stroke of paint.
      g.poly(quad(0.24, 0.76, 50, 58)).fill(PALETTE.cream)
      const handle = at(0.66, 62)
      g.roundRect(handle.x - 3, handle.y - 14, 6, 14, 2)
        .fill(PALETTE.woodLight)
        .stroke({ width: 1.2, color: EDGE })
      g.poly(quad(0.56, 0.76, 58, 64))
        .fill(PALETTE.metal)
        .stroke({ width: 1.2, color: EDGE })
      faceText(BRANDS.primer, at(0.5, 88), face, 10, PALETTE.cream)
      faceText('PRIMER', at(0.5, 77), face, 6, PALETTE.doorLock)
      faceText('sticks like gossip', at(0.5, 41), face, 5, PALETTE.cream, '600')
      return
    }
    case 'exteriorPoster': {
      // Outdoor paint: a little house in the sun, freshly painted, over the name (low on the
      // poster, clear of a lamp hung above it).
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.orange)
      g.poly(quad(0.14, 0.86, 34, 50)).fill(PALETTE.cream)
      const sun = at(0.7, 88)
      g.circle(sun.x, sun.y, 4).fill(PALETTE.doorLock)
      // The house: walls, a roof, a door and a window, on a strip of lawn.
      g.poly(quad(0.2, 0.8, 52, 56)).fill(PALETTE.leaf)
      g.poly(quad(0.3, 0.66, 55, 71))
        .fill(PALETTE.cream)
        .stroke({ width: 1.2, color: EDGE, join: 'round' })
      const eaveL = at(0.26, 71)
      const eaveR = at(0.7, 71)
      const ridge = at(0.48, 82)
      g.poly([eaveL.x, eaveL.y, ridge.x, ridge.y, eaveR.x, eaveR.y])
        .fill(PALETTE.wainscot)
        .stroke({ width: 1.2, color: EDGE, join: 'round' })
      g.poly(quad(0.42, 0.5, 55, 65)).fill(PALETTE.teal)
      g.poly(quad(0.55, 0.63, 61, 67)).fill(0x9fd3e6)
      faceText('EXTERIOR', at(0.5, 44), face, 8, PALETTE.ink)
      faceText('rain or shine', at(0.5, 38), face, 4.5, shade(PALETTE.orange, 0.3), '600')
      return
    }
  }
}

/**
 * A point `out` tiles in front of a one-tile decoration's face, `a` tiles from its left edge (as
 * seen) and `z` pixels up: for things that stand off the wall, like lamps and plants.
 */
function offWall(face: DecorFace, a: number, out: number, z: number) {
  return face === 'south' ? worldToScreen(a, out, z) : worldToScreen(out, 1 - a, z)
}

/**
 * A window in the wall (`WINDOW`): a deep green frame (the beadboard's) round panes of daylight,
 * a garden outside (sky over a hedge and a tree), thin glazing bars between the four big panes,
 * glints on the glass and a deep cream sill standing out from the wall.
 */
function drawWindow(
  g: Graphics,
  face: DecorFace,
  quad: (a0: number, a1: number, z0: number, z1: number) => number[],
  at: (a: number, z: number) => { x: number; y: number }
): void {
  const { a0, a1, z0, z1, bar } = WINDOW
  const frame = 0.05
  const wood = PALETTE.wainscot
  g.poly(quad(a0 - frame + 0.03, a1 + frame + 0.03, z0 - 10, z1 + 2)).fill({
    color: PALETTE.shadow,
    alpha: 0.2,
  })
  g.poly(quad(a0 - frame, a1 + frame, z0 - 6, z1 + 7))
    .fill(wood)
    .stroke({ width: 1.5, color: edgeOf(wood), join: 'round' })
  // Daylight: blue sky, paler towards the horizon.
  const bands = 6
  for (let i = 0; i < bands; i++) {
    const b0 = z0 + ((z1 - z0) * i) / bands
    const b1 = z0 + ((z1 - z0) * (i + 1)) / bands
    g.poly(quad(a0, a1, b0, b1)).fill(mix(0xe4f2ee, 0x86c3e4, i / (bands - 1)))
  }
  const cloud = at(0.3, z1 - 14)
  g.ellipse(cloud.x, cloud.y, 11, 4).fill({ color: 0xffffff, alpha: 0.85 })
  g.ellipse(cloud.x + 8, cloud.y - 2, 7, 4).fill({ color: 0xffffff, alpha: 0.85 })
  // The garden: a tree on the far side, then a sunlit hedge along the bottom of the glass, its
  // top a row of bumps kept inside the panes.
  const tree = at(0.62, z0 + 38)
  for (const [dx, dy, r, color] of [
    [-6, 3, 8, 0x4f8a4a],
    [5, 2, 8, 0x3f7a40],
    [0, -6, 9, 0x5d9a52],
    [-3, -2, 5, 0x7ab060],
  ] as const) {
    g.circle(tree.x + dx, tree.y + dy, r).fill(color)
  }
  const hedgeTop = z0 + 18
  const bumps = 5
  const hedge: number[] = []
  const start = at(a0, z0)
  hedge.push(start.x, start.y)
  for (let i = 0; i <= bumps; i++) {
    const p = at(a0 + ((a1 - a0) * i) / bumps, hedgeTop - (i % 2 ? 0 : 4))
    hedge.push(p.x, p.y)
  }
  const end = at(a1, z0)
  hedge.push(end.x, end.y)
  g.poly(hedge).fill(0x46824a)
  for (let i = 0; i < bumps; i++) {
    const p = at(a0 + ((a1 - a0) * (i + 0.5)) / bumps, hedgeTop - 7)
    g.ellipse(p.x, p.y, 3, 2).fill({ color: 0x9cc76e, alpha: 0.7 })
  }
  // Glazing: the big cross bars, then thin bars halving each pane's height.
  const am = (a0 + a1) / 2
  const zm = (z0 + z1) / 2
  for (const z of [(z0 + zm) / 2, (zm + z1) / 2]) {
    g.poly(quad(a0, a1, z - 1, z + 1)).fill(wood)
  }
  g.poly(quad(am - bar.a, am + bar.a, z0, z1)).fill(wood)
  g.poly(quad(a0, a1, zm - bar.z, zm + bar.z)).fill(wood)
  g.poly(quad(a0, a1, z0, z1)).stroke({ width: 2, color: shade(wood, 0.35), join: 'round' })
  // Glints across the glass.
  for (const [s, e, width] of [
    [0.06, 0.22, 3],
    [0.16, 0.26, 1.5],
  ] as const) {
    const p = at(a0 + s, z1 - 5)
    const q = at(a0 + e, zm + 6)
    g.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ width, color: 0xffffff, alpha: 0.5, cap: 'round' })
  }
  // A deep sill standing out from the wall under the frame.
  const out = (a: number, depth: number, z: number) =>
    face === 'south' ? worldToScreen(a, depth, z) : worldToScreen(depth, 1 - a, z)
  const s0 = a0 - frame - 0.05
  const s1 = a1 + frame + 0.05
  const sillTop = z0 - 6
  const top = [
    out(s0, 0, sillTop),
    out(s1, 0, sillTop),
    out(s1, 0.14, sillTop),
    out(s0, 0.14, sillTop),
  ]
  const front = [
    out(s0, 0.14, sillTop),
    out(s1, 0.14, sillTop),
    out(s1, 0.14, sillTop - 5),
    out(s0, 0.14, sillTop - 5),
  ]
  g.poly(front.flatMap((p) => [p.x, p.y])).fill(shade(PALETTE.cream, 0.14))
  g.poly(top.flatMap((p) => [p.x, p.y])).fill(PALETTE.cream)
  g.poly(top.flatMap((p) => [p.x, p.y])).stroke({
    width: 1,
    color: edgeOf(PALETTE.cream),
    join: 'round',
  })
}

/** Heights of a wall lamp: its wall plate, and the rim of its shade; and its size. */
const LAMP_PLATE = 150
const LAMP_RIM = 128
const LAMP_SCALE = 1.6

/** A black dome wall lamp on a short arm, high on the wall, with its bulb glowing under it. */
function drawLamp(g: Graphics, face: DecorFace): void {
  const k = LAMP_SCALE
  const plate = offWall(face, 0.5, 0, LAMP_PLATE)
  const elbow = offWall(face, 0.5, 0.22, LAMP_PLATE + 2)
  const rim = offWall(face, 0.5, 0.26, LAMP_RIM)
  g.roundRect(plate.x - 4 * k, plate.y - 6 * k, 8 * k, 12 * k, 2 * k).fill(PALETTE.lampShade)
  g.moveTo(plate.x, plate.y)
    .quadraticCurveTo(elbow.x, elbow.y - 8 * k, rim.x, rim.y - 13 * k)
    .stroke({ width: 2.5 * k, color: PALETTE.lampShade, cap: 'round' })
  // The dome: a rounded cap over a flared rim.
  g.moveTo(rim.x - 11 * k, rim.y)
    .bezierCurveTo(
      rim.x - 10 * k,
      rim.y - 9 * k,
      rim.x - 6 * k,
      rim.y - 14 * k,
      rim.x,
      rim.y - 14 * k
    )
    .bezierCurveTo(
      rim.x + 6 * k,
      rim.y - 14 * k,
      rim.x + 10 * k,
      rim.y - 9 * k,
      rim.x + 11 * k,
      rim.y
    )
    .closePath()
    .fill(PALETTE.lampShade)
  g.moveTo(rim.x - 5 * k, rim.y - 11 * k)
    .quadraticCurveTo(rim.x - 8 * k, rim.y - 6 * k, rim.x - 8 * k, rim.y - 2 * k)
    .stroke({ width: 1.5 * k, color: 0xffffff, alpha: 0.25, cap: 'round' })
  // The inside of the shade's rim and the bulb in it, unlit: `lightViews.ts` lights them (so
  // they go dark with the lamps at lights out).
  g.ellipse(rim.x, rim.y, 11 * k, 3.5 * k).fill(0x6b625c)
  g.ellipse(rim.x, rim.y - 0.4 * k, 9.5 * k, 2.6 * k).fill(0x857a72)
  g.ellipse(rim.x, rim.y + 0.6 * k, 4.5 * k, 2.6 * k).fill(0xe6ddd0)
}

/** One broad glossy leaf from `base` to `tip`, `width` pixels across, lit on one half. */
function leaf(
  g: Graphics,
  base: { x: number; y: number },
  tip: { x: number; y: number },
  width: number,
  color: number
): void {
  const dx = tip.x - base.x
  const dy = tip.y - base.y
  const length = Math.hypot(dx, dy) || 1
  // Across the leaf, and its widest point a little past the middle.
  const nx = (-dy / length) * width
  const ny = (dx / length) * width
  const mx = base.x + dx * 0.55
  const my = base.y + dy * 0.55
  g.moveTo(base.x, base.y)
    .quadraticCurveTo(mx + nx, my + ny, tip.x, tip.y)
    .quadraticCurveTo(mx - nx, my - ny, base.x, base.y)
    .fill(color)
    .stroke({ width: 1, color: edgeOf(color), join: 'round' })
  // The lit half, and the midrib.
  g.moveTo(base.x, base.y)
    .quadraticCurveTo(mx + nx * 0.7, my + ny * 0.7, tip.x, tip.y)
    .quadraticCurveTo(mx + nx * 0.1, my + ny * 0.1, base.x, base.y)
    .fill({ color: 0xffffff, alpha: 0.16 })
  g.moveTo(base.x, base.y)
    .quadraticCurveTo(mx + nx * 0.05, my + ny * 0.05, tip.x, tip.y)
    .stroke({ width: 1, color: tint(color, 0.35), alpha: 0.7 })
}

/** Heart-shaped pothos leaves of a hanging plant, round the pot's top: offsets in pot pixels. */
const PLANT_LEAVES: { x: number; y: number; r: number; dark: boolean }[] = [
  { x: -14, y: -4, r: 6.5, dark: true },
  { x: 14, y: -4, r: 6.5, dark: true },
  { x: -9, y: -11, r: 7, dark: true },
  { x: 9, y: -12, r: 7, dark: false },
  { x: -2, y: -16, r: 7.5, dark: false },
  { x: 5, y: -7, r: 6.5, dark: false },
  { x: -6, y: -6, r: 6.5, dark: false },
  { x: -17, y: 2, r: 5.5, dark: false },
  { x: 17, y: 2, r: 5.5, dark: false },
]
/** How much bigger than listed the hanging plant's crown of leaves is drawn. */
const HANGING_SCALE = 1.3
/** Vines trailing from the pot: x offset, length in pixels, and sway. */
const PLANT_VINES = [
  { x: -15, length: 30, sway: -5 },
  { x: -10, length: 52, sway: 4 },
  { x: -4, length: 64, sway: -3 },
  { x: 3, length: 44, sway: 4 },
  { x: 9, length: 58, sway: -4 },
  { x: 15, length: 34, sway: 5 },
]

/** A pothos leaf: a heart shape pointing down, `r` pixels tall, tipped by `lean`. */
function heartLeaf(g: Graphics, x: number, y: number, r: number, color: number, lean = 0): void {
  const tipX = x + lean * r
  g.moveTo(x, y - r * 0.35)
    .bezierCurveTo(x - r * 0.9, y - r * 0.95, x - r * 0.95, y + r * 0.2, tipX, y + r * 0.65)
    .bezierCurveTo(x + r * 0.95, y + r * 0.2, x + r * 0.9, y - r * 0.95, x, y - r * 0.35)
    .fill(color)
  g.moveTo(x, y - r * 0.3)
    .lineTo(tipX, y + r * 0.5)
    .stroke({ width: 0.8, color: tint(color, 0.35), alpha: 0.6 })
  g.ellipse(x - r * 0.3, y - r * 0.15, r * 0.22, r * 0.14).fill({ color: 0xffffff, alpha: 0.22 })
}

/** A potted pothos hung on the wall from a bracket, a mass of leaves trailing down the tiles. */
function drawHangingPlant(g: Graphics, face: DecorFace): void {
  const hook = offWall(face, 0.5, 0, 142)
  const pot = offWall(face, 0.5, 0.22, 114)
  g.moveTo(hook.x, hook.y)
    .lineTo(pot.x, hook.y + 4)
    .lineTo(pot.x, pot.y - 18)
    .stroke({ width: 2, color: PALETTE.lampShade, cap: 'round', join: 'round' })
  for (const [index, vine] of PLANT_VINES.entries()) {
    const x0 = pot.x + vine.x
    const y0 = pot.y - 2
    g.moveTo(x0, y0)
      .quadraticCurveTo(
        x0 + vine.sway,
        y0 + vine.length * 0.6,
        x0 - vine.sway * 0.4,
        y0 + vine.length
      )
      .stroke({ width: 1.4, color: PALETTE.leafDark, cap: 'round' })
    const leaves = Math.round(vine.length / 9)
    for (let i = 1; i <= leaves; i++) {
      const t = i / (leaves + 0.4)
      const x = x0 + vine.sway * Math.sin(t * Math.PI) * 0.9
      const y = y0 + vine.length * t
      const side = (i + index) % 2 === 0 ? 1 : -1
      const r = 6.2 - t * 2
      heartLeaf(
        g,
        x + side * 3,
        y,
        r,
        (i + index) % 3 ? PALETTE.leaf : PALETTE.leafDark,
        side * 0.3
      )
    }
  }
  // Terracotta pot: a tapered body under a rim.
  g.moveTo(pot.x - 11, pot.y - 12)
    .lineTo(pot.x + 11, pot.y - 12)
    .lineTo(pot.x + 8, pot.y + 2)
    .quadraticCurveTo(pot.x, pot.y + 5, pot.x - 8, pot.y + 2)
    .closePath()
    .fill(PALETTE.pot)
    .stroke({ width: 1.5, color: shade(PALETTE.pot, 0.4), join: 'round' })
  g.roundRect(pot.x - 13, pot.y - 15, 26, 5, 2).fill(tint(PALETTE.pot, 0.15))
  g.rect(pot.x - 7, pot.y - 9, 3, 9).fill({ color: 0xffffff, alpha: 0.2 })
  for (const l of PLANT_LEAVES) {
    const k = HANGING_SCALE
    heartLeaf(
      g,
      pot.x + l.x * k,
      pot.y - 7 + l.y * k,
      l.r * k,
      l.dark ? PALETTE.leafDark : PALETTE.leaf
    )
  }
}

/**
 * Leaves of a potted plant, back to front: angle from straight up (radians), length and width in
 * pixels, and shade (0 dark at the back, 2 lit at the front).
 */
const POTTED_LEAVES: { angle: number; length: number; width: number; tone: 0 | 1 | 2 }[] = [
  { angle: -1.35, length: 30, width: 9, tone: 0 },
  { angle: 1.4, length: 30, width: 9, tone: 0 },
  { angle: -0.55, length: 40, width: 11, tone: 0 },
  { angle: 0.6, length: 40, width: 11, tone: 0 },
  { angle: 0.05, length: 46, width: 12, tone: 1 },
  { angle: -0.95, length: 36, width: 11, tone: 1 },
  { angle: 1.0, length: 36, width: 11, tone: 1 },
  { angle: -0.3, length: 36, width: 11, tone: 2 },
  { angle: 0.35, length: 34, width: 11, tone: 2 },
  { angle: -1.55, length: 24, width: 8, tone: 2 },
  { angle: 1.6, length: 24, width: 8, tone: 2 },
]
/** How much bigger than listed the potted plant's leaves are drawn. */
const POTTED_SCALE = 1.3
const LEAF_TONES = [PALETTE.leafDark, PALETTE.leaf, tint(PALETTE.leaf, 0.12)] as const

/** A big leafy plant in a cream pot, standing in the middle of its tile at height `z`. */
export function drawPottedPlant(g: Graphics, z: number): void {
  const base = worldToScreen(0.5, 0.5, z)
  const { rx, ry } = isoCircleRadii(0.2)
  g.ellipse(base.x + 4, base.y + 2, rx * 1.2, ry * 1.2).fill({ color: PALETTE.shadow, alpha: 0.2 })
  const top = base.y - 26
  const stem = { x: base.x, y: top + 1 }
  const drawLeaves = (front: boolean) => {
    for (const l of POTTED_LEAVES) {
      if (l.tone > 0 !== front) continue
      // Leaves arch out of the soil and droop more the further out they lean.
      const length = l.length * POTTED_SCALE
      const out = { x: stem.x + Math.sin(l.angle) * 6, y: stem.y - 5 }
      const tip = {
        x: out.x + Math.sin(l.angle) * length,
        y: out.y - Math.cos(l.angle) * length * 0.85 + Math.abs(Math.sin(l.angle)) * 10,
      }
      g.moveTo(stem.x, stem.y)
        .lineTo(out.x, out.y)
        .stroke({ width: 1.5, color: PALETTE.leafDark, cap: 'round' })
      leaf(g, out, tip, l.width * POTTED_SCALE, LEAF_TONES[l.tone])
    }
  }
  // The dark leaves at the back, the pot, then the rest of the plant out of its soil.
  drawLeaves(false)
  g.moveTo(base.x - rx, top)
    .lineTo(base.x - rx * 0.78, base.y)
    .quadraticCurveTo(base.x, base.y + ry * 0.9, base.x + rx * 0.78, base.y)
    .lineTo(base.x + rx, top)
    .closePath()
    .fill(PALETTE.cream)
    .stroke({ width: 1.5, color: edgeOf(PALETTE.cream), join: 'round' })
  g.rect(base.x + rx * 0.3, top + 2, rx * 0.5, 22).fill({ color: PALETTE.shadow, alpha: 0.08 })
  g.rect(base.x - rx * 0.65, top + 3, rx * 0.22, 20).fill({ color: 0xffffff, alpha: 0.35 })
  g.ellipse(base.x, top, rx, ry)
    .fill(shade(PALETTE.cream, 0.08))
    .stroke({ width: 1.5, color: edgeOf(PALETTE.cream) })
  g.ellipse(base.x, top + 1, rx * 0.8, ry * 0.7).fill(0x5a3e2b)
  drawLeaves(true)
}
