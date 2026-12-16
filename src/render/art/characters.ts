import { Graphics } from 'pixi.js'
import type { CharacterLook, CharacterPart, CharacterView } from '../artKeys'
import { PALETTE, shade } from '../palette'
import { INK, splat } from './kit'

/*
 * The players and customers (see `drawArt.ts`), drawn around their feet.
 */

export const LOOKS: Record<
  CharacterLook,
  { apron: number; skin: number; hair: number; bun: boolean }
> = {
  teal: { apron: PALETTE.teal, skin: 0xf1c6a1, hair: 0x3b2a20, bun: false },
  orange: { apron: PALETTE.orange, skin: 0xc68a63, hair: 0x6b2f1c, bun: true },
}

/**
 * Soft shading on a round head of radius `r` at (x, y), lit from above (the lamps): a crescent of
 * shadow round its lower edge and a sheen near its top. Symmetric, since a character walking left
 * is the same drawing mirrored. Drawn inside the outline, over the hair and face.
 */
function shadeHead(g: Graphics, x: number, y: number, r: number): void {
  g.circle(x, y, r - 1.2).fill({ color: PALETTE.shadow, alpha: 0.14 })
  g.circle(x, y - r * 0.16, r * 0.98).cut()
  g.ellipse(x - r * 0.12, y - r * 0.62, r * 0.3, r * 0.12).fill({ color: 0xffffff, alpha: 0.28 })
}

/** Shade along the bottom of a body of `width` (the hem, under the lamps), centred on x = 0. */
function shadeBody(g: Graphics, width: number, bottom: number): void {
  g.roundRect(-width / 2 + 3, bottom - 9, width - 6, 7, 3).fill({
    color: PALETTE.shadow,
    alpha: 0.1,
  })
}

/** Every part of a character, back to front as a whole figure is drawn. */
const PARTS: readonly CharacterPart[] = [
  'shadow',
  'legL',
  'legR',
  'armL',
  'armR',
  'handL',
  'handR',
  'torso',
  'head',
]

/** A short, big-headed shop worker in an apron, feet at (0, 0), facing down-right or away. */
export function drawCharacter(g: Graphics, look: CharacterLook, view: CharacterView): void {
  for (const part of PARTS) drawCharacterPart(g, look, view, part)
}

/**
 * One part of a shop worker, where it is on the whole figure (feet at (0, 0)): the renderer
 * turns each round its joint (`characterRig.ts`) to animate them.
 */
export function drawCharacterPart(
  g: Graphics,
  look: CharacterLook,
  view: CharacterView,
  part: CharacterPart
): void {
  const { apron, skin, hair, bun } = LOOKS[look]
  const line = { width: 2.5, color: INK, join: 'round' as const }
  switch (part) {
    case 'shadow':
      g.ellipse(0, 0, 25, 11).fill({ color: PALETTE.shadow, alpha: 0.18 })
      g.ellipse(0, 0, 15, 6.5).fill({ color: PALETTE.shadow, alpha: 0.22 })
      return
    case 'legL':
    case 'legR': {
      const x = part === 'legL' ? -8.5 : 8.5
      g.roundRect(x - 5.5, -26, 11, 24, 5)
        .fill(PALETTE.trousers)
        .stroke(line)
      g.ellipse(x + 0.5, -3, 8, 4.5).fill(INK)
      return
    }
    case 'armL':
    case 'armR': {
      const x = part === 'armL' ? -22 : 22
      g.roundRect(x - 6, -58, 12, 30, 6)
        .fill(PALETTE.shirt)
        .stroke(line)
      return
    }
    case 'handL':
    case 'handR':
      g.circle(part === 'handL' ? -22 : 22, -28, 6)
        .fill(skin)
        .stroke(line)
      return
    case 'torso':
      g.roundRect(-20, -64, 40, 44, 15).fill(PALETTE.shirt).stroke(line)
      if (view === 'front') {
        g.moveTo(-10, -54)
          .lineTo(-6, -64)
          .moveTo(10, -54)
          .lineTo(6, -64)
          .stroke({ width: 3, color: apron })
        g.roundRect(-15, -55, 30, 36, 8)
          .fill(apron)
          .stroke({ ...line, width: 2 })
        g.roundRect(-8, -38, 16, 9, 3).fill(shade(apron, 0.2))
      } else {
        // Apron straps crossing the back and a bow at the waist.
        g.moveTo(-14, -62)
          .lineTo(14, -38)
          .moveTo(14, -62)
          .lineTo(-14, -38)
          .stroke({ width: 3, color: apron })
        g.moveTo(-20, -36).lineTo(20, -36).stroke({ width: 4, color: apron })
        g.ellipse(-6, -36, 6, 4)
          .fill(apron)
          .stroke({ ...line, width: 1.5 })
        g.ellipse(6, -36, 6, 4)
          .fill(apron)
          .stroke({ ...line, width: 1.5 })
      }
      apronStains(g, look, view)
      shadeBody(g, 40, -20)
      return
    case 'head': {
      // Oversized head.
      const headY = -90
      if (bun)
        g.circle(view === 'front' ? -4 : 0, headY - 28, 11)
          .fill(hair)
          .stroke(line)
      g.circle(0, headY, 28).fill(skin).stroke(line)
      if (view === 'front') {
        g.moveTo(-28, headY - 2)
          .arc(0, headY - 2, 28, Math.PI, 0)
          .quadraticCurveTo(14, headY - 4, 6, headY - 14)
          .quadraticCurveTo(-8, headY - 2, -28, headY - 2)
          .closePath()
          .fill(hair)
          .stroke(line)
        // Face, turned slightly to the right.
        g.ellipse(-3, headY + 4, 3.2, 4.6).fill(INK)
        g.ellipse(12, headY + 4, 3.2, 4.6).fill(INK)
        g.ellipse(-9, headY + 13, 5, 3).fill({ color: 0xf08a8a, alpha: 0.5 })
        g.ellipse(19, headY + 13, 5, 3).fill({ color: 0xf08a8a, alpha: 0.5 })
        g.moveTo(1, headY + 14)
          .quadraticCurveTo(5.5, headY + 19, 10, headY + 14)
          .stroke({ width: 2, color: INK, cap: 'round' })
      } else {
        g.circle(0, headY - 1, 27)
          .fill(hair)
          .stroke(line)
      }
      shadeHead(g, 0, headY, 28)
      return
    }
  }
}

/**
 * Customer looks: shirt, trousers, skin, hair, and a hair style. Customers wear no apron, so they
 * never pass for staff.
 */
export const CUSTOMER_LOOKS: {
  shirt: number
  trousers: number
  skin: number
  hair: number
  style: 'short' | 'cap' | 'bun' | 'bald'
}[] = [
  { shirt: 0x7c5cbf, trousers: 0x3e3a52, skin: 0xf1c6a1, hair: 0x2b1d14, style: 'short' },
  { shirt: 0xd8504d, trousers: 0x55606e, skin: 0x8d5a3b, hair: 0x1d1612, style: 'cap' },
  { shirt: 0x4f9d5d, trousers: 0x6b4f35, skin: 0xe5b48f, hair: 0xc9892f, style: 'bun' },
  { shirt: 0xe9b949, trousers: 0x2f4a6b, skin: 0xb27a55, hair: 0x3a2a20, style: 'bald' },
  { shirt: 0x4b86c8, trousers: 0x4a4038, skin: 0xf6d2b5, hair: 0x9b4a2a, style: 'short' },
  { shirt: 0xe07fae, trousers: 0x3b4a3f, skin: 0x6f4630, hair: 0x15110e, style: 'bun' },
]

/** A big-headed customer in a plain shirt (no apron), feet at (0, 0), facing down-right or away. */
export function drawCustomer(g: Graphics, lookIndex: number, view: CharacterView): void {
  for (const part of PARTS) drawCustomerPart(g, lookIndex, view, part)
}

/** One part of a customer, where it is on the whole figure, as `drawCharacterPart`. */
export function drawCustomerPart(
  g: Graphics,
  lookIndex: number,
  view: CharacterView,
  part: CharacterPart
): void {
  const look = CUSTOMER_LOOKS[Math.abs(Math.trunc(lookIndex)) % CUSTOMER_LOOKS.length]
  const line = { width: 2.5, color: INK, join: 'round' as const }
  switch (part) {
    case 'shadow':
      g.ellipse(0, 0, 23, 10).fill({ color: PALETTE.shadow, alpha: 0.18 })
      g.ellipse(0, 0, 14, 6).fill({ color: PALETTE.shadow, alpha: 0.22 })
      return
    case 'legL':
    case 'legR': {
      const x = part === 'legL' ? -8 : 8
      g.roundRect(x - 5, -24, 10, 22, 5)
        .fill(look.trousers)
        .stroke(line)
      g.ellipse(x, -3, 7.5, 4.5).fill(INK)
      return
    }
    case 'armL':
    case 'armR': {
      const x = part === 'armL' ? -20.5 : 20.5
      g.roundRect(x - 5.5, -54, 11, 28, 6)
        .fill(look.shirt)
        .stroke(line)
      return
    }
    case 'handL':
    case 'handR':
      g.circle(part === 'handL' ? -20 : 20, -26, 5.5)
        .fill(look.skin)
        .stroke(line)
      return
    case 'torso':
      g.roundRect(-19, -60, 38, 40, 14).fill(look.shirt).stroke(line)
      if (view === 'front') {
        // A collar and a pocket, so the plain shirt reads as a shirt.
        g.moveTo(-7, -59)
          .lineTo(0, -51)
          .lineTo(7, -59)
          .stroke({ width: 2, color: shade(look.shirt, 0.35), cap: 'round', join: 'round' })
        g.roundRect(4, -46, 9, 8, 2).stroke({ width: 1.5, color: shade(look.shirt, 0.3) })
      }
      shadeBody(g, 38, -20)
      return
    case 'head': {
      const headY = -84
      if (look.style === 'bun') {
        g.circle(view === 'front' ? 3 : 0, headY - 27, 10)
          .fill(look.hair)
          .stroke(line)
      }
      g.circle(0, headY, 26).fill(look.skin).stroke(line)
      if (view === 'front') {
        if (look.style === 'cap') {
          g.moveTo(-26, headY - 4)
            .arc(0, headY - 4, 26, Math.PI, 0)
            .closePath()
            .fill(look.shirt)
            .stroke(line)
          g.ellipse(14, headY - 4, 16, 5)
            .fill(shade(look.shirt, 0.2))
            .stroke(line)
        } else if (look.style !== 'bald') {
          g.moveTo(-26, headY - 3)
            .arc(0, headY - 3, 26, Math.PI, 0)
            .quadraticCurveTo(-4, headY - 6, -26, headY - 3)
            .closePath()
            .fill(look.hair)
            .stroke(line)
        }
        g.ellipse(-3, headY + 5, 3, 4.3).fill(INK)
        g.ellipse(11, headY + 5, 3, 4.3).fill(INK)
        g.ellipse(-8, headY + 13, 4.5, 2.6).fill({ color: 0xf08a8a, alpha: 0.4 })
        g.ellipse(17, headY + 13, 4.5, 2.6).fill({ color: 0xf08a8a, alpha: 0.4 })
        g.moveTo(1, headY + 15)
          .lineTo(9, headY + 15)
          .stroke({ width: 2, color: INK, cap: 'round' })
      } else if (look.style === 'cap') {
        g.circle(0, headY - 2, 25)
          .fill(look.shirt)
          .stroke(line)
      } else if (look.style !== 'bald') {
        g.circle(0, headY - 1, 25)
          .fill(look.hair)
          .stroke(line)
      }
      shadeHead(g, 0, headY, 26)
      return
    }
  }
}

/** Old paint on each apron (front, then a fleck on the back), in character pixels. */
const APRON_STAINS: Record<CharacterLook, { x: number; y: number; r: number; color: number }[]> = {
  teal: [
    { x: -7, y: -47, r: 3.2, color: PALETTE.pigments[2] },
    { x: 8, y: -27, r: 2.6, color: PALETTE.pigments[0] },
    { x: 7, y: -51, r: 1.7, color: PALETTE.whitePaint },
  ],
  orange: [
    { x: 7, y: -46, r: 3.2, color: PALETTE.pigments[1] },
    { x: -8, y: -29, r: 2.6, color: PALETTE.pigments[3] },
    { x: -5, y: -52, r: 1.7, color: PALETTE.whitePaint },
  ],
}

/** The paint stains on an apron, seen from the front or (a fleck on the bow) from behind. */
function apronStains(g: Graphics, look: CharacterLook, view: CharacterView): void {
  const stains = APRON_STAINS[look]
  if (view === 'front') {
    for (const s of stains) splat(g, s.x, s.y, s.r, s.color)
  } else {
    splat(g, -9, -37, 1.6, stains[0].color)
  }
}
