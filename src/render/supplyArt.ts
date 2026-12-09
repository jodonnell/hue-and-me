import type { Graphics } from 'pixi.js'
import { CARTRIDGE_RACK, MIXER_RACK, WAREHOUSE_SHELF } from './artHeights'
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
/**
 * A mixer canister's empty glass: the same frosted glass on every canister, hatched, so an empty
 * part never reads as paint (white paint included), and its level marks.
 */
const CANISTER_GLASS = { fill: 0xe3eaef, hatch: 0x9aa6b2, tick: 0x6b7784 } as const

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
      for (const tube of stock.tubes) drawTube(g, tube)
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
 * A mixer canister (playtest: every one the same size, its level readable at a glance): a glass
 * tube on the mixer's rack, its empty part frosted and hatched the same on every canister, its
 * paint a solid column in the ingredient's colour outlined in ink up to its level, with level
 * marks at each quarter, under a cap in the ingredient's colour carrying its symbol (the Mixing
 * spec: never by colour alone). No warning colours: the fill says it all.
 */
function drawTube(g: Graphics, tube: CanisterTube): void {
  const { rx, ry } = isoCircleRadii(tube.r)
  const { glass, cap } = MIXER_RACK
  const base = worldToScreen(tube.u, tube.v, MIXER_RACK.shelf)
  const glassTop = base.y - glass
  const capTop = glassTop - cap
  const line = { width: 2, color: INK }
  const level = Math.round(tube.fraction * glass)
  const surface = base.y - level
  // The empty glass, hatched down to the paint.
  g.ellipse(base.x, base.y, rx, ry).fill(CANISTER_GLASS.fill)
  g.rect(base.x - rx, glassTop, rx * 2, glass).fill(CANISTER_GLASS.fill)
  for (let y = glassTop + 7; y + 4 <= surface - ry; y += 6) {
    g.moveTo(base.x - rx + 1.5, y + 3).lineTo(base.x + rx - 1.5, y - 3)
  }
  g.stroke({ width: 1.2, color: CANISTER_GLASS.hatch })
  // The paint, up to its level, rounded (lit on the left, in shade on the right) and outlined.
  if (level > 0) {
    g.ellipse(base.x, base.y, rx, ry).fill(tube.swatch)
    g.rect(base.x - rx, surface, rx * 2, level).fill(tube.swatch)
    g.rect(base.x + rx * 0.35, surface, rx * 0.65, level).fill({
      color: shade(tube.swatch, 0.5),
      alpha: 0.35,
    })
    g.ellipse(base.x, surface, rx, ry)
      .fill(tint(tube.swatch, 0.35))
      .stroke({ width: 2, color: INK })
  }
  // Level marks at each quarter.
  for (const q of [0.25, 0.5, 0.75]) {
    const y = base.y - glass * q
    g.moveTo(base.x - rx, y).lineTo(base.x - rx * 0.3, y)
  }
  g.stroke({ width: 1.5, color: CANISTER_GLASS.tick })
  // A glint down the glass.
  g.rect(base.x - rx * 0.62, glassTop + 3, rx * 0.22, glass - 6).fill({
    color: 0xffffff,
    alpha: 0.35,
  })
  // The outline: both sides and the bottom's front half.
  g.moveTo(base.x - rx, base.y).lineTo(base.x - rx, glassTop)
  g.moveTo(base.x + rx, base.y).lineTo(base.x + rx, glassTop)
  const steps = 12
  g.moveTo(base.x + rx, base.y)
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * Math.PI
    g.lineTo(base.x + rx * Math.cos(a), base.y + ry * Math.sin(a))
  }
  g.stroke(line)
  // The cap, in the ingredient's colour, with its symbol on a round label.
  const capRx = rx + 1
  g.ellipse(base.x, glassTop, capRx, ry + 0.5).fill(shade(tube.swatch, 0.2))
  g.rect(base.x - capRx, capTop, capRx * 2, cap).fill(tube.swatch)
  g.rect(base.x + capRx * 0.35, capTop, capRx * 0.65, cap).fill({
    color: shade(tube.swatch, 0.5),
    alpha: 0.3,
  })
  g.moveTo(base.x - capRx, glassTop)
    .lineTo(base.x - capRx, capTop)
    .moveTo(base.x + capRx, glassTop)
    .lineTo(base.x + capRx, capTop)
  g.moveTo(base.x + capRx, glassTop)
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * Math.PI
    g.lineTo(base.x + capRx * Math.cos(a), glassTop + (ry + 0.5) * Math.sin(a))
  }
  g.stroke(line)
  g.ellipse(base.x, capTop, capRx, ry + 0.5)
    .fill(tint(tube.swatch, 0.25))
    .stroke(line)
  const labelY = capTop + cap / 2 + 1
  const labelR = Math.min(capRx - 1, cap / 2)
  g.circle(base.x, labelY, labelR).fill(PALETTE.cream).stroke({ width: 1, color: INK })
  ingredientSymbol(g, tube.symbol, base.x, labelY, labelR * 1.9, tube.swatch)
}
