import { Group } from 'three'
import { BASE_RACK, MIXER_RACK } from '../artHeights'
import { BASE_CAPS, baseIngredient } from '../baseLook'
import { PALETTE, shade } from '../palette'
import type { CarriedSupply } from '../supplyLabels'
import type { BaseTank, CanisterTube, StationStock, StockSpot } from '../supplyStock'
import { Builder, type Look } from './builder'
import type { Materials } from './materials'
import type { Pictures } from './pictures'

/*
 * What stands on the supplies, mixers and warehouse shelves in 3D (laid out by `supplyStock.ts`),
 * and what players carry from the warehouse. Nothing depends on colour alone: canisters and base
 * supplies carry their symbols. The glassware and what's in it are separate objects, since every drop
 * poured changes how full it is, and the glassware takes much longer to build.
 */

const INK: Look = { color: PALETTE.ink }
const STEEL: Look = { color: PALETTE.canLid, finish: 'metal' }
/** The far side of a glass container, seen through it: pale, so an empty one looks empty. */
const FAR_GLASS: Look = { color: 0xb4c6ce }
/** From the camera, the far half of something round: where a lathe starts, and how far it goes. */
const FAR_HALF = { from: Math.PI * 0.75, sweep: Math.PI, sides: 14 } as const
const gloss = (color: number): Look => ({ color, finish: 'gloss' })
const satin = (color: number): Look => ({ color, finish: 'satin' })

/** Where something that isn't there would stand. */
function bare(b: Builder, spot: StockSpot, r: number): void {
  b.ring(spot.u, spot.v, spot.z + 0.8, r, 0.007, { color: shade(PALETTE.wood, 0.45) })
}

function emptyCan(
  b: Builder,
  u: number,
  v: number,
  z0: number,
  r: number,
  h: number,
  band: number
) {
  b.tube({ u, v, r, z0, h, sides: 24 }, gloss(PALETTE.can))
  b.tube({ u, v, r: r + 0.004, z0: z0 + h * 0.25, h: h * 0.45, sides: 24 }, gloss(band))
  b.ring(u, v, z0 + h, r - 0.006, 0.011, STEEL)
  b.tube({ u, v, r: r * 0.86, z0: z0 + h - 1.6, h: 2, sides: 24 }, STEEL)
}

/** A glass tube, or a square bin: where it stands, its sizes and its colours. */
interface Glassware {
  at: { u: number; v: number; r: number; fraction: number }
  size: { shelf: number; glass: number; cap: number }
  look: { color: number; cap: number; clear: boolean; square: boolean }
}

/** A solid column of it, `radius` wide. */
function column(b: Builder, { at, look }: Glassware, radius: number, z0: number, h: number) {
  const { u, v } = at
  return (finish: Look) => {
    if (look.square)
      b.box(
        { u0: u - radius, u1: u + radius, v0: v - radius, v1: v + radius, z0, h, r: 0.012 },
        finish
      )
    else b.tube({ u, v, r: radius, z0, h }, finish)
  }
}

/** The inside of its far wall, up to `h`: what's seen through clear glass or water. */
function farWall(
  b: Builder,
  { at, size, look }: Glassware,
  inset: number,
  h: number,
  finish: Look
) {
  const { u, v, r } = at
  const [z0, k] = [size.shelf + 2, r - inset]
  if (look.square) {
    b.box({ u0: u - k, u1: u - k + 0.004, v0: v - k, v1: v + k, z0, h, r: 0 }, finish)
    b.box({ u0: u - k, u1: u + k, v0: v - k, v1: v - k + 0.004, z0, h, r: 0 }, finish)
    return
  }
  // (Top to bottom, so it faces in.)
  const wall = [
    [k, z0 + h],
    [k, z0],
  ] as const
  b.lathe(u, v, wall, finish, FAR_HALF)
}

/** What's in it, to its level. */
function fillWith(b: Builder, glassware: Glassware): void {
  const { at, size, look } = glassware
  const level = at.fraction * (size.glass - 3)
  if (level <= 0.5) return
  const paint: Look = { color: look.color, finish: look.clear ? 'glass' : 'paint' }
  column(b, glassware, at.r - 0.014, size.shelf + 2, level)(paint)
  // Water is too clear to show by itself: it colours what's seen through it.
  if (look.clear) farWall(b, glassware, 0.008, level, { color: look.color })
}

/** The glass itself, marks at each quarter and a cap. */
function container(b: Builder, glassware: Glassware): void {
  const { at, size, look } = glassware
  const { u, v, r } = at
  const { shelf, glass, cap } = size
  column(b, glassware, r + 0.008, shelf, 2)(STEEL)
  // Otherwise a dark backboard behind would show through as if it were the contents.
  farWall(b, glassware, 0.004, glass - 2, FAR_GLASS)
  // (Dark itself, so it adds its shine and not a milky film over the colour inside.)
  column(b, glassware, r, shelf + 2, glass - 2)({ color: 0x66757c, finish: 'glass' })
  for (const share of [0.25, 0.5, 0.75]) {
    const z = shelf + 2 + share * (glass - 3)
    const mark = { z0: z - 0.5, h: 1, r: 0 }
    // Short marks on the side the camera sees.
    if (look.square)
      b.box({ u0: u - r, u1: u - r * 0.3, v0: v + r, v1: v + r + 0.006, ...mark }, INK)
    else {
      b.lathe(
        u,
        v,
        [
          [r + 0.004, z - 0.6],
          [r + 0.004, z + 0.6],
        ],
        INK,
        // (Turning the other way would face them into the tube, unseen.)
        { from: -0.65, sweep: 0.9, sides: 8 }
      )
    }
  }
  column(b, glassware, r + 0.012, shelf + glass, cap)(gloss(look.cap))
}

const tubeGlass = (t: CanisterTube): Glassware => ({
  at: t,
  size: MIXER_RACK,
  look: { color: t.swatch, cap: t.swatch, clear: false, square: false },
})

function tankGlass(t: BaseTank): Glassware {
  const look = baseIngredient(t.id)
  const square = t.id === 'powder'
  return {
    at: { ...t, r: BASE_RACK.radius * (square ? 0.9 : 1) },
    size: BASE_RACK,
    look: { color: look.color, cap: BASE_CAPS[t.id], clear: look.opacity < 0.5, square },
  }
}

function tube(b: Builder, group: Group, pictures: Pictures, t: CanisterTube): void {
  container(b, tubeGlass(t))
  const z = MIXER_RACK.shelf + MIXER_RACK.glass + MIXER_RACK.cap / 2
  pictures.symbol(group, t.symbol, t.swatch, { u: t.u, v: t.v, z, r: 8, off: t.r + 0.012 })
}

function tank(b: Builder, group: Group, pictures: Pictures, t: BaseTank): void {
  const glassware = tankGlass(t)
  container(b, glassware)
  const z = BASE_RACK.shelf + BASE_RACK.glass + BASE_RACK.cap / 2
  const off = (glassware.at.r + 0.012) * (glassware.look.square ? Math.SQRT2 : 1)
  pictures.symbol(group, baseIngredient(t.id).symbol, BASE_CAPS[t.id], {
    u: t.u,
    v: t.v,
    z,
    r: 8,
    off,
  })
}

/** A shrink-wrapped tray of cans. */
function canCase(b: Builder, u: number, v: number, z0: number, du: number, dv: number): void {
  b.box({ u0: u - du, u1: u + du, v0: v - dv, v1: v + dv, z0, h: 7, r: 0.01 }, { color: 0xc99a66 })
  for (const a of [-0.5, 0.5]) {
    for (const c of [-0.5, 0.5]) {
      emptyCan(b, u + a * du, v + c * dv, z0 + 2, Math.min(du, dv) * 0.47, 25, PALETTE.teal)
    }
  }
}

function cartridge(
  b: Builder,
  u: number,
  v: number,
  z0: number,
  r: number,
  body: number,
  cap: number
) {
  b.tube({ u, v, r, z0, h: 24, sides: 18 }, gloss(body))
  b.tube({ u, v, r: r + 0.003, z0: z0 + 5, h: 6, sides: 18 }, gloss(cap))
  b.tube({ u, v, r: r * 0.95, rTop: r * 0.7, z0: z0 + 24, h: 8, sides: 18 }, gloss(cap))
}

function sack(b: Builder, u: number, v: number, z0: number, r: number, band: number): void {
  b.box(
    { u0: u - r, u1: u + r, v0: v - r * 0.75, v1: v + r * 0.75, z0, h: 25, r: 0.06 },
    {
      color: 0xf4f2ea,
    }
  )
  b.box(
    {
      u0: u - r - 0.004,
      u1: u + r + 0.004,
      v0: v - r * 0.75 - 0.004,
      v1: v + r * 0.75 + 0.004,
      z0: z0 + 5,
      h: 5,
    },
    satin(band)
  )
  b.tube({ u, v, r: r * 0.35, rTop: r * 0.5, z0: z0 + 23, h: 8, sides: 12 }, { color: 0xeceae2 })
  b.ring(u, v, z0 + 25, r * 0.38, 0.012, satin(band))
}

/** What's in a supply station's canisters and containers, to their levels, from its north corner. */
export function createLevels(stock: Readonly<StationStock>, materials: Materials): Group {
  const b = new Builder()
  for (const t of stock.tubes) fillWith(b, tubeGlass(t))
  for (const t of stock.tanks) fillWith(b, tankGlass(t))
  return b.build(materials)
}

/** Everything standing on one supply station but that (`createLevels`), from its north corner. */
export function createStock(
  stock: Readonly<StationStock>,
  materials: Materials,
  pictures: Pictures
): Group {
  const b = new Builder()
  const labels = new Group()
  const { size } = stock
  for (const t of stock.tubes) tube(b, labels, pictures, t)
  for (const t of stock.tanks) tank(b, labels, pictures, t)
  for (const spot of stock.spots) {
    const { u, v, z } = spot
    if (!spot.filled) {
      bare(b, spot, stock.kind === 'canCases' ? 0.2 : size * 0.9)
    } else if (stock.kind === 'canSupply') {
      emptyCan(b, u, v, z, size, 24, spot.color)
    } else if (stock.kind === 'canCases') {
      const wide = stock.width >= stock.height
      canCase(b, u, v, z, wide ? size : 0.3, wide ? 0.3 : size)
    } else if (stock.kind === 'cartridgeRack') {
      cartridge(b, u, v, z, size, PALETTE.can, spot.color)
    } else if (spot.product === 'resin') {
      const r = size * 0.75
      cartridge(b, u, v, z, r, baseIngredient('resin').color, spot.color)
      pictures.symbol(labels, 'hexagon', spot.color, { u, v, z: z + 16, r: 5.5, off: r })
    } else {
      sack(b, u, v, z, size * 0.95, spot.color)
      pictures.symbol(labels, 'grains', spot.color, { u, v, z: z + 17, r: 5.5, off: size * 1.2 })
    }
  }
  const group = b.build(materials)
  group.add(labels)
  return group
}

/** A case, cartridge or bag in a player's hands, standing at the origin. */
export function createCarried(item: Readonly<CarriedSupply>, materials: Materials): Group {
  const b = new Builder()
  if (item.form === 'case') canCase(b, 0, 0, 0, 0.23, 0.19)
  else if (item.form === 'bag') sack(b, 0, 0, 0, 0.18, item.swatch)
  else {
    const resin = item.product === 'resin'
    const body = resin ? baseIngredient('resin').color : PALETTE.can
    cartridge(b, 0, 0, 0, 0.1, body, item.swatch)
  }
  return b.build(materials)
}
