import { Container, Graphics, Text } from 'pixi.js'
import type { DecorFace } from '../artKeys'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from '../iso'
import { isoCircleRadii, isoRoundedRect } from '../isoShapes'
import { PALETTE, mix, shade } from '../palette'
import { paintSurface, type Material } from './materials'

export * from './geometry'

/*
 * The art kit: the shapes every piece of code-drawn art is built from, on the isometric grid.
 * Shapes are described in tiles on the floor plane (u east, v south) and pixels up (z), drawn
 * into a Pixi `Graphics` around an anchor at (0, 0). A block or cylinder can carry a `Material`
 * (`materials.ts`), which paints its surface (wood grain, marble veins, brushed metal, gloss), so
 * new equipment gets the same look by naming a material rather than redrawing details.
 */

/** Characters keep the bold ink outline; everything else gets a softer, warm brown edge. */
export const INK = PALETTE.ink
export const EDGE = PALETTE.edge
export const OUTLINE = 2.2

/** The edge colour for a shape of `color`: its own colour, darkened, leaning brown. */
export function edgeOf(color: number): number {
  return mix(shade(color, 0.6), EDGE, 0.35)
}
export const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'

/**
 * Where `faceText` puts lettering while an image is being drawn: over all of its shapes (only
 * used where nothing in the same image stands in front of the words).
 */
let lettering: Container | null = null

/**
 * Runs `draw` with `faceText` putting its words into `words` (laid over the image's shapes), then
 * stops: lettering outside a drawing is ignored.
 */
export function withLettering(words: Container, draw: () => void): void {
  lettering = words
  try {
    draw()
  } finally {
    lettering = null
  }
}

export interface BlockSpec {
  u0: number
  v0: number
  u1: number
  v1: number
  /** Height of the block, and of its base above the floor, in pixels. */
  h: number
  z0?: number
  /** Corner radius in tiles. */
  r?: number
  /** Colours of the top and sides; default the material's. One of them or a material is needed. */
  top?: number
  side?: number
  /** Paints the surface (grain, veins, gloss...) and gives the default colours. */
  material?: Material
  outline?: number
}

/**
 * A rounded block: the footprint extruded upwards, sides shaded darker towards the floor, with
 * an ink outline around the whole silhouette. The outline is drawn as thick strokes under every
 * slice, which the slice fills then cover, so only the outer edge stays visible.
 */
export function block(g: Graphics, spec: BlockSpec): void {
  const { u0, v0, u1, v1, h, material } = spec
  const top = spec.top ?? material?.top ?? PALETTE.cream
  const side = spec.side ?? material?.side ?? top
  const z0 = spec.z0 ?? 0
  const r = spec.r ?? 0.1
  const outline = spec.outline ?? OUTLINE
  const steps = Math.max(1, Math.ceil(h / 3))
  const slice = (i: number) => isoRoundedRect(u0, v0, u1, v1, z0 + (h * i) / steps, r)
  const edge = edgeOf(side)
  for (let i = 0; i <= steps; i++) {
    g.poly(slice(i)).stroke({ width: outline * 2, color: edge, join: 'round' })
  }
  for (let i = 0; i <= steps; i++) {
    g.poly(slice(i)).fill(mix(shade(side, 0.28), side, i / steps))
  }
  // Clean vertical edges at the left, right and front of the silhouette (the stacked slice
  // outlines alone leave them slightly ragged).
  const bottom = slice(0)
  const { left, right, front } = extremes(bottom)
  for (const index of [left, right]) {
    g.moveTo(bottom[index], bottom[index + 1]).lineTo(bottom[index], bottom[index + 1] - h)
  }
  g.stroke({ width: outline, color: edge, cap: 'round' })
  if (material && h >= 4) {
    const z1 = z0 + h
    paintSurface(g, material, {
      kind: 'side',
      face: 'south',
      at: v1,
      a0: u0 + r,
      a1: u1 - r,
      z0,
      z1,
    })
    paintSurface(g, material, {
      kind: 'side',
      face: 'east',
      at: u1,
      a0: v0 + r,
      a1: v1 - r,
      z0,
      z1,
    })
  }
  if (r <= 0.02) {
    // A sharp front corner between the two visible faces.
    g.moveTo(bottom[front], bottom[front + 1])
      .lineTo(bottom[front], bottom[front + 1] - h)
      .stroke({ width: Math.max(1, outline * 0.6), color: shade(side, 0.45) })
  }
  g.poly(slice(steps))
    .fill(top)
    .stroke({ width: 2, color: shade(top, 0.35), join: 'round' })
  if (material) {
    paintSurface(g, material, {
      kind: 'top',
      u0: u0 + r / 2,
      v0: v0 + r / 2,
      u1: u1 - r / 2,
      v1: v1 - r / 2,
      z: z0 + h,
    })
  } else {
    // Soft highlight on the top face, towards the light (north-west).
    g.poly(isoRoundedRect(u0 + 0.06, v0 + 0.06, (u0 + u1) / 2, (v0 + v1) / 2, z0 + h, r)).fill({
      color: 0xffffff,
      alpha: 0.18,
    })
  }
}

/** Indices (of x values) in a flat point list of the leftmost, rightmost and lowest points. */
function extremes(points: number[]): { left: number; right: number; front: number } {
  let left = 0
  let right = 0
  let front = 0
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] < points[left]) left = i
    if (points[i] > points[right]) right = i
    if (points[i + 1] > points[front + 1]) front = i
  }
  return { left, right, front }
}

/**
 * A soft shadow on the floor around a footprint: widening layers that fade out, over a tight dark
 * contact shadow right at the object's foot (where it meets the floor).
 */
export function shadow(
  g: Graphics,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  alpha = 0.28
): void {
  for (const [grow, share] of [
    [0.2, 0.22],
    [0.12, 0.3],
    [0.05, 0.4],
  ]) {
    g.poly(
      isoRoundedRect(
        u0 - 0.03 - grow / 2,
        v0 + 0.02 - grow / 2,
        u1 + 0.08 + grow,
        v1 + 0.1 + grow,
        0,
        0.25 + grow
      )
    ).fill({ color: PALETTE.shadow, alpha: alpha * share })
  }
  g.poly(isoRoundedRect(u0 + 0.01, v0 + 0.04, u1 + 0.04, v1 + 0.05, 0, 0.12)).fill({
    color: PALETTE.shadow,
    alpha: alpha * 0.8,
  })
}

export interface CylinderSpec {
  u: number
  v: number
  /** Radius in tiles. */
  r: number
  z0: number
  h: number
  body: number
  top: number
  band?: number
  /** `metal` adds brushed streaks down the body (the plain body already has a gloss stripe). */
  finish?: 'metal'
}

/** An upright cylinder (cans, tubs, bins), outlined, with a highlight stripe. */
export function cylinder(g: Graphics, spec: CylinderSpec): void {
  const { rx, ry } = isoCircleRadii(spec.r)
  const base = worldToScreen(spec.u, spec.v, spec.z0)
  const topY = base.y - spec.h
  const edge = edgeOf(spec.body)
  g.ellipse(base.x, base.y, rx, ry)
    .fill(shade(spec.body, 0.25))
    .stroke({ width: OUTLINE * 0.8, color: edge })
  g.rect(base.x - rx, topY, rx * 2, spec.h).fill(shade(spec.body, 0.08))
  if (spec.band !== undefined) {
    g.rect(base.x - rx, topY + spec.h * 0.35, rx * 2, spec.h * 0.35).fill(spec.band)
  }
  if (spec.finish === 'metal') {
    for (const t of [-0.75, -0.45, -0.1, 0.2, 0.55, 0.8]) {
      g.moveTo(base.x + t * rx, base.y + ry * 0.4 * Math.sqrt(1 - t * t)).lineTo(
        base.x + t * rx,
        topY + ry * 0.4 * Math.sqrt(1 - t * t)
      )
    }
    g.stroke({ width: 1, color: 0xffffff, alpha: 0.18 })
  }
  // Rounded shading: a highlight towards the light, the far side in shade.
  g.rect(base.x - rx * 0.6, topY, rx * 0.35, spec.h).fill({ color: 0xffffff, alpha: 0.3 })
  g.rect(base.x + rx * 0.4, topY, rx * 0.6, spec.h).fill({ color: PALETTE.shadow, alpha: 0.12 })
  g.moveTo(base.x - rx, base.y)
    .lineTo(base.x - rx, topY)
    .moveTo(base.x + rx, base.y)
    .lineTo(base.x + rx, topY)
    .stroke({ width: OUTLINE * 0.8, color: edge })
  g.ellipse(base.x, topY, rx, ry)
    .fill(spec.top)
    .stroke({ width: OUTLINE * 0.8, color: edgeOf(spec.top) })
}

/** A filled, outlined polygon. */
export function panel(g: Graphics, points: number[], color: number, outline = 2): void {
  g.poly(points).fill(color)
  if (outline > 0) g.stroke({ width: outline, color: EDGE, join: 'round' })
}

/** How much a vertical face's horizontal lines slope on screen (2:1 tiles). */
export const FACE_SKEW = Math.atan2(TILE_HEIGHT, TILE_WIDTH)

/**
 * Words painted on a vertical face, centred on `at`: a south face (its lines slope down to the
 * right) or an east face (up to the right, read from the south-east).
 */
export function faceText(
  text: string,
  at: { x: number; y: number },
  face: DecorFace,
  size: number,
  fill: number,
  weight: '600' | '800' = '800'
): void {
  if (!lettering) return
  const words = new Text({
    text,
    resolution: 2,
    style: { fontFamily: FONT, fontSize: size, fontWeight: weight, fill, letterSpacing: 0.5 },
  })
  words.anchor.set(0.5)
  words.position.set(at.x, at.y)
  words.skew.y = face === 'south' ? FACE_SKEW : -FACE_SKEW
  lettering.addChild(words)
}

/** A paint splat: a blob with a few flecks around it. */
export function splat(
  g: Graphics,
  x: number,
  y: number,
  r: number,
  color: number,
  alpha = 1
): void {
  g.circle(x, y, r).fill({ color, alpha })
  g.circle(x + r * 1.35, y - r * 0.55, r * 0.38).fill({ color, alpha })
  g.circle(x - r * 1.15, y + r * 0.85, r * 0.3).fill({ color, alpha })
  g.circle(x + r * 0.3, y + r * 1.45, r * 0.26).fill({ color, alpha })
}
