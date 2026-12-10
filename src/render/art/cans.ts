import { Graphics } from 'pixi.js'
import { SEALED_STATES, canBeHammered, type CanState } from '@/src/sim'
import { worldToScreen } from '../iso'
import { isoCircleRadii } from '../isoShapes'
import { PALETTE, shade } from '../palette'
import { ART_HEIGHTS } from '../artHeights'
import { POWDER_SPECK, baseIngredient, mixedBaseLook, parseBaseLookKey } from '../baseLook'
import { EDGE, cylinder } from './kit'

/*
 * The cans (see `drawArt.ts`): empty, filled, lidded and sealed, with their paint or base.
 */

/**
 * A paint can, its bottom centre at (0, 0): white body with a teal label and a wire handle. Open
 * (a metal rim around what's inside: bare metal when empty, pale paint otherwise) until a lid
 * goes on: a loose lid sits askew on top, a hammered one sits flat with a rim of dents. 8.2: a
 * base shows what's in it (`look`, from `baseLookKey`): clear water over the bare metal, a milky
 * swirl of resin and a little white heap of powder until it's mixed, then a uniform off-white,
 * cloudier and duller the more powder it has.
 */
export function drawCan(g: Graphics, state: CanState, look?: string): void {
  const r = 0.14
  const h = ART_HEIGHTS.can
  cylinder(g, {
    u: 0,
    v: 0,
    r,
    z0: 0,
    h,
    body: PALETTE.can,
    top: PALETTE.canLid,
    band: PALETTE.teal,
  })
  const top = worldToScreen(0, 0, h)
  const { rx, ry } = isoCircleRadii(r)
  const base = look ? parseBaseLookKey(look) : null
  if (canBeHammered({ state })) {
    // Paint shows round the edge of a lid sitting crooked on top.
    g.ellipse(top.x, top.y, rx * 0.78, ry * 0.78).fill(PALETTE.whitePaint)
    g.ellipse(top.x + rx * 0.18, top.y - 4, rx * 0.95, ry * 0.8)
      .fill(PALETTE.metal)
      .stroke({ width: 2, color: EDGE })
    g.ellipse(top.x + rx * 0.18, top.y - 4, rx * 0.55, ry * 0.45).stroke({
      width: 1.5,
      color: PALETTE.metalDark,
    })
  } else if (SEALED_STATES.has(state)) {
    g.ellipse(top.x, top.y, rx * 0.92, ry * 0.92)
      .fill(PALETTE.metal)
      .stroke({ width: 1.5, color: PALETTE.metalDark })
    g.ellipse(top.x, top.y, rx * 0.6, ry * 0.6).stroke({ width: 1.5, color: PALETTE.metalDark })
    g.ellipse(top.x - rx * 0.25, top.y - ry * 0.2, rx * 0.22, ry * 0.15).fill({
      color: 0xffffff,
      alpha: 0.8,
    })
  } else if (base) {
    drawBaseInCan(g, top, rx * 0.78, ry * 0.78, state === 'baseMixed', base)
  } else {
    g.ellipse(top.x, top.y, rx * 0.78, ry * 0.78)
      .fill(state === 'empty' ? shade(PALETTE.canLid, 0.15) : PALETTE.whitePaint)
      .stroke({ width: 1.5, color: shade(PALETTE.canLid, 0.25) })
    g.ellipse(top.x - rx * 0.25, top.y - ry * 0.2, rx * 0.25, ry * 0.18).fill({
      color: 0xffffff,
      alpha: 0.9,
    })
  }
  g.moveTo(top.x - rx, top.y)
    .quadraticCurveTo(top.x, top.y - h * 0.75, top.x + rx, top.y)
    .stroke({ width: 2, color: EDGE, cap: 'round' })
}

/**
 * A base seen from above in an open can (8.2), in the ellipse at `c` with radii `rx`, `ry`.
 * Unmixed, each part shows: the bare metal through clear water, a milky swirl of resin, and a
 * small white heap of powder with fine specks, bigger with more scoops. Mixed, it's one uniform
 * off-white over the metal at the base's opacity, its glint as strong as its gloss.
 */
function drawBaseInCan(
  g: Graphics,
  c: { x: number; y: number },
  rx: number,
  ry: number,
  mixed: boolean,
  base: { water: boolean; resin: boolean; scoops: number }
): void {
  const rim = { width: 1.5, color: shade(PALETTE.canLid, 0.25) }
  const metal = shade(PALETTE.canLid, 0.15)
  g.ellipse(c.x, c.y, rx, ry).fill(metal)
  if (mixed) {
    const look = mixedBaseLook(base.scoops)
    g.ellipse(c.x, c.y, rx, ry).fill({ color: look.color, alpha: look.opacity }).stroke(rim)
    g.ellipse(c.x - rx * 0.32, c.y - ry * 0.25, rx * 0.34, ry * 0.22).fill({
      color: 0xffffff,
      alpha: look.gloss,
    })
    g.ellipse(c.x + rx * 0.3, c.y + ry * 0.3, rx * 0.14, ry * 0.08).fill({
      color: 0xffffff,
      alpha: look.gloss * 0.7,
    })
    return
  }
  const water = baseIngredient('water')
  const resin = baseIngredient('resin')
  if (base.water) {
    g.ellipse(c.x, c.y, rx, ry).fill({ color: water.color, alpha: 0.45 })
  }
  if (base.resin) {
    if (base.water) {
      // A milky cloud of resin swirling in the clear water.
      g.ellipse(c.x - rx * 0.22, c.y + ry * 0.05, rx * 0.5, ry * 0.5).fill({
        color: resin.color,
        alpha: resin.opacity,
      })
      g.moveTo(c.x + rx * 0.2, c.y - ry * 0.2)
        .quadraticCurveTo(c.x + rx * 0.5, c.y + ry * 0.2, c.x + rx * 0.05, c.y + ry * 0.35)
        .stroke({ width: 2, color: resin.color, alpha: 0.9, cap: 'round' })
    } else {
      g.ellipse(c.x, c.y, rx, ry).fill({ color: resin.color, alpha: resin.opacity })
    }
  }
  g.ellipse(c.x, c.y, rx, ry).stroke(rim)
  if (base.water || base.resin) {
    // Liquid shines.
    g.ellipse(c.x - rx * 0.3, c.y - ry * 0.3, rx * 0.26, ry * 0.16).fill({
      color: 0xffffff,
      alpha: 0.8,
    })
  }
  if (base.scoops > 0) {
    // The powder sits in a heap on top, a little bigger with each scoop.
    const k = Math.min(4, base.scoops)
    const hx = c.x + rx * 0.22
    const hy = c.y + ry * 0.05
    const hr = rx * (0.18 + 0.06 * k)
    g.ellipse(hx, hy, hr, hr * 0.55)
      .fill(baseIngredient('powder').color)
      .stroke({ width: 1, color: POWDER_SPECK })
    g.ellipse(hx - hr * 0.2, hy - hr * 0.15, hr * 0.45, hr * 0.22).fill(0xffffff)
    for (let i = 0; i < 3 + k * 2; i++) {
      const a = i * 2.4
      const d = 0.35 + ((i * 37) % 10) / 16
      g.circle(hx + Math.cos(a) * hr * d, hy + Math.sin(a) * hr * 0.55 * d, 0.8).fill(POWDER_SPECK)
    }
  }
}
