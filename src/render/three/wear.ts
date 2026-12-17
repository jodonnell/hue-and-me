import { SphereGeometry, TorusGeometry } from 'three'
import { BODY } from './acting'
import { shade } from '../palette'
import { Builder, type Look } from './builder'
import { rise } from './space'
import type { Hair, Hat, Top } from './outfits'

/*
 * What customers wear over their look (5.2, 5.3 of the characters plan), and their dogs (5.4): hair,
 * hats, sunglasses, a scarf, jackets, vests and raincoats with their sleeves, a folded umbrella (and an
 * open one, for passers-by: 7.4). Each
 * is one shape shared by everyone, drawn in white and greys that the crowd tints with the wearer's
 * own colour (`characters.ts`), so a new colour is never a new shape or a new group to draw. Each
 * sits on the part it moves with (the head, the body, an arm, a hand), a little proud of it, so it
 * follows every pose without passing through.
 */

/** The head: its middle (world pixels up) and radius (tiles). */
export const HEAD = { z: BODY.headZ, r: 0.305 } as const

/** A place on the face, `turn` to its side and `up` from its middle (radians), `out` tiles proud. */
export function onFace(turn: number, up: number, out = 0): [number, number, number] {
  const { r, z } = HEAD
  const c = Math.cos(up)
  const k = r + out
  return [Math.sin(turn) * c * k, Math.cos(turn) * c * k, z + Math.sin(up) * k * 78 * 0.96]
}

/** Shades of white, which the tint makes shades of the wearer's colour. */
const WHITE: Look = { color: 0xffffff }
const LIGHT: Look = { color: 0xe6e6e6 }
const SHADED: Look = { color: 0xbdbdbd }
const DARK: Look = { color: 0x8a8a8a }

/** The usual hair: a dome a little bigger than the head, tipped back off the face. */
function dome(b: Builder, look: Look, grow = 0.018, tip = -0.48, cover = 0.56): void {
  const { r, z } = HEAD
  const shape = new SphereGeometry(r + grow, 28, 18, 0, Math.PI * 2, 0, Math.PI * cover)
  b.at(shape.scale(1, 0.98, 1).rotateX(tip), 0, 0, z + 1, look)
}

/**
 * A lump of hair: a ball with few faces, as there are many of them, mostly half hidden in the hair
 * under them.
 */
const lumpOf = (r: number, squash: number) => new SphereGeometry(r, 10, 7).scale(1, squash, 1)

/** A sweep of fringe across the forehead. */
function fringe(b: Builder, look: Look): void {
  for (const [turn, up, size] of [
    [-0.55, 0.52, 0.1],
    [-0.15, 0.62, 0.11],
    [0.3, 0.6, 0.1],
    [0.7, 0.48, 0.085],
  ]) {
    const [u, v, z] = onFace(turn, up, -0.055)
    b.at(lumpOf(size, 0.75), u, v, z, look)
  }
}

/**
 * Hair, on the head (bald has none): white to be tinted, or in `color` (the players', built into
 * their heads).
 */
export function buildHair(b: Builder, hair: Exclude<Hair, 'bald'>, color = 0xffffff): void {
  const [WHITE, LIGHT] = [{ color }, { color: shade(color, 0.1) }]
  if (hair === 'curly') {
    // Curls all over the top and back, clear of the face.
    for (let ring = 0; ring < 4; ring++) {
      const up = 1.35 - ring * 0.32
      const around = [1, 6, 9, 11][ring]
      for (let i = 0; i < around; i++) {
        const turn = Math.PI + ((i - (around - 1) / 2) / around) * Math.PI * (ring === 3 ? 1.3 : 2)
        if (ring > 0 && Math.cos(turn) > 0.45 && up < 0.75) continue
        const [u, v, fz] = onFace(turn, up, -0.02)
        b.at(lumpOf(0.1, 0.9), u, v, fz, i % 2 ? WHITE : LIGHT)
      }
    }
    dome(b, LIGHT, 0.02)
    return
  }
  dome(b, WHITE)
  fringe(b, WHITE)
  if (hair === 'bun') b.ball(0, -0.06, HEAD.z + 28, 0.115, WHITE)
  if (hair === 'ponytail' || hair === 'bob') buildHairUnderHat(b, hair, color)
}

/**
 * What shows of hair under a hat, which covers the top and the fringe (they'd poke through it): a bob's
 * back and sides, or a ponytail. Short hair is all under it.
 */
export function buildHairUnderHat(b: Builder, hair: 'ponytail' | 'bob', color = 0xffffff): void {
  const { r, z } = HEAD
  const [WHITE, LIGHT] = [{ color }, { color: shade(color, 0.1) }]
  if (hair === 'ponytail') {
    // Tied at the back of the head, hanging down behind.
    // Tied high at the back of the head, swinging out and down behind it.
    b.ball(0, -r + 0.03, z + 13, 0.055, LIGHT)
    b.rod([0, -r - 0.03, z + 12], [0, -r - 0.12, z - 4], 0.045, WHITE)
    b.ball(0, -r - 0.125, z - 6, 0.035, WHITE)
  } else {
    // Down over the back and sides to the jaw, open at the face (which looks along +v).
    const open = 1.0
    const back = new SphereGeometry(
      r + 0.02,
      24,
      12,
      Math.PI / 2 + open,
      Math.PI * 2 - open * 2,
      0.4 * Math.PI,
      0.33 * Math.PI
    )
    b.at(back.scale(1, 1.05, 1), 0, 0, z - 1, WHITE)
  }
}

/** A hat, over the hair. */
export function buildHat(b: Builder, hat: Hat): void {
  const { r, z } = HEAD
  if (hat === 'cap') {
    dome(b, WHITE, 0.024, -0.18)
    const brim = new SphereGeometry(0.2, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.14, 1)
    b.at(brim.rotateX(0.12), 0, r * 0.95, z + 6, SHADED)
    b.ball(0, -0.04, z + 25, 0.025, SHADED)
    return
  }
  if (hat === 'beret') {
    // A soft round crown, deep enough that the head never shows through, worn a little to one side.
    const top = new SphereGeometry(r * 1.05, 22, 10).scale(1, 0.42, 1).rotateZ(0.18).rotateX(-0.16)
    b.at(top, 0.02, -0.02, z + 17, WHITE)
    b.ring(0, -0.01, z + 13, r * 0.78, 0.022, SHADED)
    b.ball(0.035, -0.03, z + 27, 0.018, DARK)
    return
  }
  // A woolly hat: high on the forehead, so the brows show under its turned-up edge.
  const tip = -0.25
  const cover = 0.42
  dome(b, WHITE, 0.035, tip, cover)
  const edge = Math.PI * cover
  const cuff = new TorusGeometry(Math.sin(edge) * (r + 0.035), 0.03, 6, 28)
    .rotateX(Math.PI / 2)
    .translate(0, Math.cos(edge) * (r + 0.035) * 0.98, 0)
    .rotateX(tip)
  b.at(cuff, 0, 0, z + 1, SHADED)
  b.ball(0, -0.05, z + 30, 0.075, LIGHT)
}

/** Sunglasses: two dark lenses over the eyes, under the brows, and the arms back to the ears. */
export function buildSunglasses(b: Builder): void {
  const lens: Look = { color: 0x1c2330 }
  const frame: Look = { color: 0x24201d }
  for (const side of [-1, 1]) {
    const [u, v, z] = onFace(side * 0.3, -0.06, 0.012)
    const shape = new SphereGeometry(0.062, 14, 8).scale(1, 0.62, 0.45)
    b.at(shape.rotateY(side * 0.3), u, v, z, lens)
    const ear = onFace(side * 1.25, -0.04, 0.006)
    b.rod(onFace(side * 0.52, -0.04, 0.012), ear, 0.008, frame)
  }
  b.rod(onFace(-0.12, -0.03, 0.022), onFace(0.12, -0.03, 0.022), 0.008, frame)
}

/** The body's outline (`characters.ts`), hem to collar: [radius, height]. */
const BODY_OUTLINE = [
  [0.15, 20],
  [0.19, 22.5],
  [0.205, 30],
  [0.205, 42],
  [0.185, 53],
  [0.13, 61],
  [0.07, 65],
] as const

/** The outline `out` tiles proud, from `from` to `to` world pixels up. */
function shell(out: number, from: number, to: number): [number, number][] {
  const at = (z: number) => {
    for (let i = 1; i < BODY_OUTLINE.length; i++) {
      const [r1, z1] = BODY_OUTLINE[i]
      const [r0, z0] = BODY_OUTLINE[i - 1]
      if (z <= z1) return r0 + ((r1 - r0) * (z - z0)) / (z1 - z0)
    }
    return BODY_OUTLINE[BODY_OUTLINE.length - 1][0]
  }
  const heights = [from, ...BODY_OUTLINE.map(([, z]) => z).filter((z) => z > from && z < to), to]
  return heights.map((z) => [Math.max(at(z), z < 22 ? 0.2 : 0) + out, z])
}

/** Something worn over the shirt, on the body. */
export function buildTop(b: Builder, top: Top): void {
  if (top === 'raincoat') {
    // Down past the hips, closed, with a flared hem, toggles down the front and a hood behind.
    const body = shell(0.018, 23, 62)
    b.lathe(0, 0, [[0.228, 11], [0.224, 17], ...body], WHITE)
    b.ring(0, 0, 62, 0.13, 0.03, LIGHT)
    for (const z of [22, 33, 44])
      b.box({ u0: -0.03, u1: 0.03, v0: 0.215, v1: 0.24, z0: z, h: 3, r: 0.01 }, DARK)
    b.rod([0, 0.226, 12], [0, 0.222, 55], 0.006, SHADED)
    b.ball(0, -0.17, 60, 0.12, SHADED, 0.65)
    return
  }
  if (top === 'vest') {
    // A knitted vest, open in a deep V at the front so the shirt's collar and buttons show.
    b.lathe(0, 0, shell(0.014, 27, 58), WHITE, { from: 0.55, sweep: Math.PI * 2 - 1.1 })
    b.lathe(0, 0, shell(0.02, 27, 31), SHADED, { from: 0.55, sweep: Math.PI * 2 - 1.1 })
    return
  }
  // A jacket, open at the front, with a turned-down collar.
  b.lathe(0, 0, shell(0.016, 21, 62), WHITE, { from: 0.36, sweep: Math.PI * 2 - 0.72 })
  for (const side of [-1, 1]) {
    b.rod([side * 0.075, 0.17, 60], [side * 0.11, 0.2, 48], 0.022, SHADED)
  }
  b.ring(0, -0.02, 61, 0.11, 0.026, SHADED)
}

/** A sleeve over the shirt's, on an arm hanging from its shoulder at the origin, the hand left bare. */
export function buildSleeve(b: Builder): void {
  const hand = -BODY.armPx
  b.rod([0, 0, 1], [0, 0, hand + 8], 0.072, WHITE)
  b.ring(0, 0, hand + 7, 0.066, 0.014, SHADED)
}

/** A scarf round the neck, an end hanging down the front, on the body. */
export function buildScarf(b: Builder): void {
  b.ring(0, 0.0, 62, 0.115, 0.042, WHITE)
  b.rod([0.07, 0.13, 60], [0.1, 0.205, 45], 0.032, LIGHT)
  for (const z of [47, 50]) b.ring(0.098, 0.2, z, 0.024, 0.006, SHADED)
}

/** How long a folded umbrella hangs (world pixels): clear of the floor from a hand at the side. */
export const UMBRELLA_PX = 25
/** Where a folded umbrella hangs from its crook: a little ahead of it (tiles), and how thick it is. */
export const UMBRELLA = { ahead: 0.03, r: 0.042 } as const
/** The furthest anything worn reaches from the body's middle (tiles): a raincoat's toggles. */
export const COAT_REACH = 0.245

/** A folded umbrella hanging from its crook, which is at the origin (on a hand, kept upright). */
export function buildUmbrella(b: Builder): void {
  const crook = new TorusGeometry(0.03, 0.009, 6, 12, Math.PI).rotateY(Math.PI / 2)
  b.at(crook, 0, 0, -1, DARK)
  b.rod([0, 0.03, -1], [0, 0.03, -6], 0.009, DARK)
  b.tube(
    { u: 0, v: UMBRELLA.ahead, r: 0.012, rTop: UMBRELLA.r, z0: -UMBRELLA_PX + 4, h: 15 },
    WHITE
  )
  b.tube({ u: 0, v: 0.03, r: 0.042, rTop: 0.03, z0: -11, h: 4 }, LIGHT)
  b.ring(0, 0.03, -14, 0.04, 0.008, SHADED)
  b.rod([0, 0.03, -UMBRELLA_PX + 4], [0, 0.03, -UMBRELLA_PX], 0.006, DARK)
}

/**
 * An umbrella held up outside (a passer-by's, 7.4): how far the arm holding it is raised ahead
 * (radians from hanging), and its canopy: its middle (tiles to the side of the hand holding it and
 * ahead of the body's middle), its radius, and the heights of its rim and its top (world pixels),
 * clear over the head and any hat.
 */
export const OPEN_UMBRELLA = {
  raise: 1.35,
  middle: { u: 0.15, v: 0.2 },
  r: 0.5,
  rim: 146,
  top: 163,
} as const

/**
 * An open umbrella over someone's head, in their body's space, held in the hand on the `side` (1 their
 * left, at +x; -1 their right) raised by `OPEN_UMBRELLA.raise`: its stick from the hand up to the
 * canopy, eight panels.
 */
export function buildOpenUmbrella(b: Builder, side: 1 | -1): void {
  const { raise, middle, r, rim, top } = OPEN_UMBRELLA
  const shoulder = BODY.shoulder
  const hand: [number, number, number] = [
    side * shoulder.x,
    Math.sin(raise) * rise(BODY.armPx),
    shoulder.z - Math.cos(raise) * BODY.armPx,
  ]
  const u = side * middle.u
  b.rod(hand, [u, middle.v, top + 4], 0.016, DARK)
  b.lathe(
    u,
    middle.v,
    [
      [r, rim],
      [r * 0.9, rim + 3.5],
      [r * 0.66, rim + 8.5],
      [r * 0.34, top - 2],
      [0, top],
    ],
    WHITE,
    { sides: 8 }
  )
}

/** A dog's sizes: tiles along and across, world pixels up. */
export const DOG = {
  /** Its hips over the floor, and its legs' length to them. */
  hipZ: 12,
  /** From its hips forward to its shoulders. */
  length: 0.27,
  /** Its legs: how far apart, side to side. */
  apart: 0.05,
  leg: 0.022,
} as const

/**
 * A dog's body and head in one, from its hips at the origin, looking along +v: a round body, a big
 * head with a snout and floppy ears, eyes and a dark nose.
 */
export function buildDogBody(b: Builder): void {
  const { length } = DOG
  b.rod([0, 0, 1.5], [0, length, 2.5], 0.072, WHITE)
  b.ball(0, length + 0.05, 9, 0.088, WHITE)
  b.rod([0, length + 0.09, 9], [0, length + 0.17, 7], 0.042, LIGHT)
  b.ball(0, length + 0.21, 7.5, 0.02, { color: 0x202020 })
  for (const side of [-1, 1]) {
    b.rod([side * 0.06, length + 0.03, 14], [side * 0.085, length + 0.01, 4], 0.026, SHADED)
    b.ball(side * 0.035, length + 0.125, 12.5, 0.013, { color: 0x1a1a1a }, 1.2)
  }
}

/** A leg hanging from the origin, with a paw. */
export function buildDogLeg(b: Builder): void {
  b.rod([0, 0, 0], [0, 0, -DOG.hipZ + 2], DOG.leg, WHITE)
  b.ball(0, 0.012, -DOG.hipZ + 1.5, DOG.leg * 1.25, LIGHT, 0.7)
}

/** A tail from the origin, up and back. */
export function buildDogTail(b: Builder): void {
  b.rod([0, 0, 0], [0, -0.07, 9], 0.02, WHITE)
}
