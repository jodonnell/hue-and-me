import type { Graphics } from 'pixi.js'
import { worldToScreen } from '../iso'
import { isoRoundedRect } from '../isoShapes'
import { PALETTE, shade, tint } from '../palette'
import { facePoint, type WallFace } from './geometry'

/*
 * Materials for the art kit: a top and side colour and a finish, which paints the surface detail
 * of whatever is built from it (`paintSurface`). Every finish works on any size of surface and is
 * laid out in tile units, so neighbouring pieces of the same material line up, and it is
 * deterministic (no randomness: the same shape always looks the same on both players' screens).
 */

export type Finish = 'matte' | 'wood' | 'marble' | 'metal' | 'gloss'

export interface Material {
  /** Colour of the top face, and of the sides (shaded darker towards the floor). */
  top: number
  side: number
  finish: Finish
  /** A different finish for the top (a wooden cabinet with a marble top); default `finish`. */
  topFinish?: Finish
}

/** The store's materials: name one when drawing, or derive a variant with `withColors`. */
export const MATERIALS = {
  wood: { top: PALETTE.woodLight, side: PALETTE.wood, finish: 'wood' },
  darkWood: { top: shade(PALETTE.wood, 0.12), side: shade(PALETTE.wood, 0.28), finish: 'wood' },
  /** The counters: painted green (beadboard, drawn by the counter) with a marble top. */
  marble: {
    top: PALETTE.counterTop,
    side: PALETTE.counterBody,
    finish: 'matte',
    topFinish: 'marble',
  },
  /** Retail shelving: wooden sides with a marble top. */
  woodMarble: { top: PALETTE.counterTop, side: PALETTE.wood, finish: 'wood', topFinish: 'marble' },
  steel: { top: PALETTE.metal, side: PALETTE.metalDark, finish: 'metal' },
  cardboard: { top: 0xe0b27a, side: 0xc9955c, finish: 'matte' },
  cream: { top: PALETTE.cream, side: shade(PALETTE.cream, 0.1), finish: 'gloss' },
} as const satisfies Record<string, Material>

/** A material with its colours replaced (a painted machine is `gloss` in its body colour). */
export function withColors(material: Material, top: number, side = top): Material {
  return { ...material, top, side }
}

/** A glossy painted material in one colour (machines, bins). */
export function painted(color: number, top = tint(color, 0.12)): Material {
  return { top, side: color, finish: 'gloss' }
}

/** A surface to finish: a block's top, or one of its two faces the viewer sees. */
export type Surface =
  | { kind: 'top'; u0: number; v0: number; u1: number; v1: number; z: number }
  | { kind: 'side'; face: WallFace; at: number; a0: number; a1: number; z0: number; z1: number }

/** Paints `material`'s finish over a surface already filled with its colour. */
export function paintSurface(g: Graphics, material: Material, surface: Surface): void {
  const finish = surface.kind === 'top' ? (material.topFinish ?? material.finish) : material.finish
  switch (finish) {
    case 'wood':
      woodGrain(g, material, surface)
      break
    case 'marble':
      if (surface.kind === 'top') marbleVeins(g, surface)
      break
    case 'metal':
      brushedMetal(g, surface)
      break
    case 'gloss':
      gloss(g, surface)
      break
    case 'matte':
      break
  }
}

/** A repeatable number in 0..1 from two coordinates (for grain that varies but never changes). */
export function hash2(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

function line(g: Graphics, a: { x: number; y: number }, b: { x: number; y: number }): void {
  g.moveTo(a.x, a.y).lineTo(b.x, b.y)
}

/** Grain: wavy streaks along the length of the wood, darker and lighter. */
function woodGrain(g: Graphics, material: Material, surface: Surface): void {
  const dark = shade(material.side, 0.3)
  if (surface.kind === 'side') {
    const { face, at, a0, a1, z0, z1 } = surface
    const height = z1 - z0
    const rows = Math.max(1, Math.floor(height / 7))
    for (let i = 1; i < rows + 1; i++) {
      const z = z0 + (height * i) / (rows + 1) + (hash2(i, a0) - 0.5) * 3
      const start = a0 + (a1 - a0) * hash2(a0, i) * 0.3
      const end = a1 - (a1 - a0) * hash2(i, a1) * 0.3
      line(g, facePoint(face, at, start, z), facePoint(face, at, end, z + 1))
    }
    g.stroke({ width: 1, color: dark, alpha: 0.35 })
    return
  }
  const { u0, v0, u1, v1, z } = surface
  const alongU = u1 - u0 >= v1 - v0
  const across = alongU ? v1 - v0 : u1 - u0
  const rows = Math.max(2, Math.round(across / 0.07))
  for (let i = 1; i < rows; i++) {
    const t = i / rows + (hash2(i, u0 + v0) - 0.5) * 0.03
    const s0 = 0.05 + hash2(t, 1) * 0.25
    const s1 = 0.95 - hash2(t, 2) * 0.25
    const p = (s: number) =>
      alongU
        ? worldToScreen(u0 + (u1 - u0) * s, v0 + across * t, z)
        : worldToScreen(u0 + across * t, v0 + (v1 - v0) * s, z)
    line(g, p(s0), p(s1))
  }
  g.stroke({ width: 1, color: dark, alpha: 0.22 })
  // A soft sheen towards the light.
  g.poly(isoRoundedRect(u0 + 0.04, v0 + 0.04, (u0 + u1) / 2, (v0 + v1) / 2, z, 0.05)).fill({
    color: 0xffffff,
    alpha: 0.1,
  })
}

/** Grey veins across a marble top, one or two per tile of its length. */
function marbleVeins(g: Graphics, surface: Extract<Surface, { kind: 'top' }>): void {
  const { u0, v0, u1, v1, z } = surface
  const w = u1 - u0
  const h = v1 - v0
  const along = w >= h
  const count = Math.max(1, Math.round(Math.max(w, h)))
  for (let i = 0; i < count; i++) {
    const at = (a: number, b: number) =>
      along
        ? worldToScreen(u0 + (i + a) * (w / count), v0 + 0.06 + b * (h - 0.12), z)
        : worldToScreen(u0 + 0.06 + b * (w - 0.12), v0 + (i + a) * (h / count), z)
    const wobble = hash2(i, u0 + v0)
    const p0 = at(0.1 + wobble * 0.1, 0.15)
    const p1 = at(0.45, 0.5 + wobble * 0.2)
    const p2 = at(0.85, 0.8)
    g.moveTo(p0.x, p0.y).quadraticCurveTo(p1.x, p1.y - 3, p2.x, p2.y)
    const q0 = at(0.5, 0.12)
    const q1 = at(0.68 + wobble * 0.1, 0.42)
    line(g, q0, q1)
  }
  g.stroke({ width: 1, color: PALETTE.counterVein, alpha: 0.7, cap: 'round' })
  g.poly(isoRoundedRect(u0 + 0.03, v0 + 0.03, u0 + w * 0.6, v0 + h * 0.6, z, 0.04)).fill({
    color: 0xffffff,
    alpha: 0.18,
  })
}

/** Brushed metal: fine vertical streaks on the sides and a bright band across the top. */
function brushedMetal(g: Graphics, surface: Surface): void {
  if (surface.kind === 'side') {
    const { face, at, a0, a1, z0, z1 } = surface
    const count = Math.max(2, Math.round((a1 - a0) / 0.05))
    for (let i = 1; i < count; i++) {
      const a = a0 + ((a1 - a0) * i) / count
      line(g, facePoint(face, at, a, z0 + 2), facePoint(face, at, a, z1 - 2))
    }
    g.stroke({ width: 1, color: 0xffffff, alpha: 0.12 })
    const band = a0 + (a1 - a0) * 0.18
    g.poly([
      ...xy(facePoint(face, at, band, z0)),
      ...xy(facePoint(face, at, band + (a1 - a0) * 0.12, z0)),
      ...xy(facePoint(face, at, band + (a1 - a0) * 0.12, z1)),
      ...xy(facePoint(face, at, band, z1)),
    ]).fill({ color: 0xffffff, alpha: 0.22 })
    return
  }
  const { u0, v0, u1, v1, z } = surface
  const a = worldToScreen(u0 + (u1 - u0) * 0.2, v0, z)
  const b = worldToScreen(u0 + (u1 - u0) * 0.45, v0, z)
  const c = worldToScreen(u0, v0 + (v1 - v0) * 0.45, z)
  const d = worldToScreen(u0, v0 + (v1 - v0) * 0.2, z)
  g.poly([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y]).fill({ color: 0xffffff, alpha: 0.25 })
}

/** Gloss paint: a bright stripe down each side towards the light, and a shine on top. */
function gloss(g: Graphics, surface: Surface): void {
  if (surface.kind === 'side') {
    const { face, at, a0, a1, z0, z1 } = surface
    const span = a1 - a0
    const height = z1 - z0
    const strip = (s0: number, s1: number, alpha: number) =>
      g
        .poly([
          ...xy(facePoint(face, at, a0 + span * s0, z0 + height * 0.12)),
          ...xy(facePoint(face, at, a0 + span * s1, z0 + height * 0.12)),
          ...xy(facePoint(face, at, a0 + span * s1, z1 - height * 0.08)),
          ...xy(facePoint(face, at, a0 + span * s0, z1 - height * 0.08)),
        ])
        .fill({ color: 0xffffff, alpha })
    strip(0.08, 0.2, 0.22)
    strip(0.24, 0.28, 0.16)
    return
  }
  const { u0, v0, u1, v1, z } = surface
  g.poly(
    isoRoundedRect(
      u0 + (u1 - u0) * 0.12,
      v0 + (v1 - v0) * 0.12,
      u0 + (u1 - u0) * 0.42,
      v0 + (v1 - v0) * 0.3,
      z,
      0.04
    )
  ).fill({ color: 0xffffff, alpha: 0.3 })
}

function xy(p: { x: number; y: number }): [number, number] {
  return [p.x, p.y]
}
