import type { Graphics } from 'pixi.js'
import { ART_HEIGHTS, CARTRIDGE_RACK, WAREHOUSE_SHELF } from './artHeights'
import { worldToScreen } from './iso'
import { isoCircleRadii, isoRoundedRect, southFace } from './isoShapes'
import { PALETTE, shade, tint } from './palette'
import { block, cylinder } from './art/kit'
import {
  cartridgeRackBoard,
  cartridgeRackPosts,
  ingredientSymbol,
  warehouseShelfBoard,
  warehouseShelfPosts,
} from './placeholderArt'
import type { CanisterTube, StationStock, StockSpot } from './supplyStock'

/*
 * Draws what stands on a supply station (6.5, laid out by `supplyStock.ts`) into one Graphics in
 * the station's own image's frame (its north corner at (0, 0)), so it's placed at the station
 * sprite's position and drawn just over it (`IN_STATION_DEPTH.stock`). A warehouse shelf's upper
 * board and posts are drawn again here, over the lower level's cases, so the stock sits inside it.
 */

const INK = PALETTE.ink
/** A bare spot: a faint outline where a can, tub, case or cartridge would stand. */
const BARE = { width: 1.5, color: INK, alpha: 0.35 }
/** Mixer canisters: the glass, and where the symbol's label sits below the tube's top. */
const GLASS = 0x2e3a46
const LABEL_FROM_TOP = 10
const LABEL_HALF_HEIGHT = 7
const WARNING = { low: PALETTE.orange, out: PALETTE.focusWarning } as const

/** Draws `stock` into `g` (cleared first). */
export function drawStationStock(g: Graphics, stock: Readonly<StationStock>): void {
  g.clear()
  switch (stock.kind) {
    case 'canSupply':
      for (const spot of stock.spots) drawSupplyItem(g, spot, stock.size, 24, PALETTE.canLid)
      break
    case 'sheenSupply':
      for (const spot of stock.spots) drawSupplyItem(g, spot, stock.size, 15, PALETTE.cream)
      break
    case 'mixer':
      for (const tube of stock.tubes) drawTube(g, tube, stock.size)
      break
    case 'canCases':
    case 'sheenCases':
      drawShelf(
        g,
        stock,
        WAREHOUSE_SHELF.boards.length,
        warehouseShelfBoard,
        (s) => drawCase(g, s, stock),
        () => warehouseShelfPosts(g, stock.width, stock.height)
      )
      break
    case 'cartridgeRack':
      drawShelf(
        g,
        stock,
        CARTRIDGE_RACK.boards.length,
        cartridgeRackBoard,
        (s) => drawCartridge(g, s, stock.size),
        () => cartridgeRackPosts(g, stock.width)
      )
      break
  }
}

/**
 * The lower level's items, the upper board over them, then the upper level's. A case shelf's posts
 * stand at its front, so they go over everything; the rack's stand at its back, so they go first,
 * under every cartridge.
 */
function drawShelf(
  g: Graphics,
  stock: Readonly<StationStock>,
  levels: number,
  board: (g: Graphics, w: number, h: number, level: number) => void,
  item: (spot: StockSpot) => void,
  posts: () => void
): void {
  const front = stock.kind !== 'cartridgeRack'
  if (!front) posts()
  for (let level = 0; level < levels; level++) {
    if (level > 0) board(g, stock.width, stock.height, level)
    for (const spot of stock.spots) if (spot.level === level) item(spot)
  }
  if (front) posts()
}

/** A can or tub on a supply crate, or a faint ring where one would stand. */
function drawSupplyItem(g: Graphics, spot: StockSpot, r: number, h: number, top: number): void {
  if (!spot.filled) {
    const { rx, ry } = isoCircleRadii(r)
    const p = worldToScreen(spot.u, spot.v, spot.z)
    g.ellipse(p.x, p.y, rx, ry).stroke(BARE)
    return
  }
  cylinder(g, {
    u: spot.u,
    v: spot.v,
    r,
    z0: spot.z,
    h,
    body: PALETTE.can,
    top,
    band: spot.color,
  })
}

/** A case on a warehouse shelf (shrink-wrapped cans, or a carton banded in its sheen's colour). */
function drawCase(g: Graphics, spot: StockSpot, stock: Readonly<StationStock>): void {
  const wide = stock.width >= stock.height
  const half = stock.size
  const depth = 0.3
  const du = wide ? half : depth
  const dv = wide ? depth : half
  const u0 = spot.u - du
  const u1 = spot.u + du
  const v0 = spot.v - dv
  const v1 = spot.v + dv
  if (!spot.filled) {
    g.poly(isoRoundedRect(u0, v0, u1, v1, spot.z, 0.04)).stroke(BARE)
    return
  }
  const cans = spot.product === 'emptyCans'
  const h = cans ? 30 : 26
  const body = cans ? PALETTE.can : PALETTE.woodLight
  block(g, {
    u0,
    v0,
    u1,
    v1,
    z0: spot.z,
    h,
    r: 0.04,
    top: tint(body, cans ? 0.2 : 0.3),
    side: body,
    outline: 2,
  })
  if (cans) {
    // The cans' lids through the plastic.
    const { rx, ry } = isoCircleRadii(Math.min(du, dv) * 0.36)
    for (const [a, b] of [
      [-0.5, -0.45],
      [0.5, -0.45],
      [-0.5, 0.45],
      [0.5, 0.45],
    ]) {
      const p = worldToScreen(spot.u + a * du, spot.v + b * dv, spot.z + h)
      g.ellipse(p.x, p.y, rx, ry).fill(PALETTE.canLid).stroke({ width: 1.5, color: INK })
    }
  }
  // A band in its colour across the front.
  g.poly(southFace(u0, u1, v1, spot.z + h * 0.3, spot.z + h * 0.6))
    .fill(spot.color)
    .stroke({ width: 1, color: shade(spot.color, 0.4) })
}

/** A cartridge in the rack, its cap the ingredient's colour (or a ring for a bare spot). */
function drawCartridge(g: Graphics, spot: StockSpot, r: number): void {
  if (!spot.filled) {
    const { rx, ry } = isoCircleRadii(r)
    const p = worldToScreen(spot.u, spot.v, spot.z)
    g.ellipse(p.x, p.y, rx, ry).stroke({ ...BARE, color: shade(spot.color, 0.3), alpha: 0.6 })
    return
  }
  cylinder(g, {
    u: spot.u,
    v: spot.v,
    r,
    z0: spot.z,
    h: 32,
    body: PALETTE.can,
    top: spot.color,
    band: spot.color,
  })
}

/**
 * A mixer canister: a clear tube standing on the mixer, filled to its level in the ingredient's
 * colour, its symbol on a label near the top (the Mixing spec: never by colour alone). A low one's
 * outline is orange, an empty one's red and thicker.
 */
function drawTube(g: Graphics, tube: CanisterTube, radius: number): void {
  const { rx, ry } = isoCircleRadii(radius)
  const base = worldToScreen(tube.u, tube.v, ART_HEIGHTS.mixer)
  const topY = base.y - tube.h
  // The glass, dark so a pale paint shows in it.
  g.ellipse(base.x, base.y, rx, ry).fill({ color: GLASS, alpha: 0.75 })
  g.rect(base.x - rx, topY, rx * 2, tube.h).fill({ color: GLASS, alpha: 0.75 })
  // The paint, up to its level.
  const level = Math.round(tube.fraction * tube.h)
  if (level > 0) {
    const surface = base.y - level
    const inset = 2
    g.ellipse(base.x, base.y, rx - inset, ry - inset / 2).fill(tube.swatch)
    g.rect(base.x - rx + inset, surface, (rx - inset) * 2, level).fill(tube.swatch)
    g.ellipse(base.x, surface, rx - inset, ry - inset / 2)
      .fill(tint(tube.swatch, 0.3))
      .stroke({ width: 1, color: shade(tube.swatch, 0.45) })
  }
  // A glint down the glass.
  g.rect(base.x - rx * 0.6, topY + 2, rx * 0.28, tube.h - 2).fill({ color: 0xffffff, alpha: 0.35 })
  // The outline: ink, or the warning colour for a low or empty canister.
  const warn = tube.level === 'ok' ? null : WARNING[tube.level]
  const stroke = {
    width: tube.level === 'out' ? 4 : tube.level === 'low' ? 3 : 2,
    color: warn ?? INK,
  }
  g.moveTo(base.x - rx, base.y)
    .lineTo(base.x - rx, topY)
    .moveTo(base.x + rx, base.y)
    .lineTo(base.x + rx, topY)
    .stroke(stroke)
  // The bottom's front half.
  const steps = 12
  g.moveTo(base.x + rx, base.y)
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * Math.PI
    g.lineTo(base.x + rx * Math.cos(a), base.y + ry * Math.sin(a))
  }
  g.stroke(stroke)
  g.ellipse(base.x, topY, rx, ry).stroke(stroke)
  // The symbol's label near the top.
  const labelY = topY + LABEL_FROM_TOP
  const inset = 1.5
  g.rect(
    base.x - rx + inset,
    labelY - LABEL_HALF_HEIGHT,
    (rx - inset) * 2,
    LABEL_HALF_HEIGHT * 2
  ).fill(PALETTE.cream)
  ingredientSymbol(g, tube.symbol, base.x, labelY, rx * 1.5, tube.swatch)
}
