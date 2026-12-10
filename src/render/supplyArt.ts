import type { Graphics } from 'pixi.js'
import { BASE_RACK, CARTRIDGE_RACK, MIXER_RACK, WAREHOUSE_SHELF } from './artHeights'
import { BASE_CAPS, POWDER_SPECK, baseIngredient, type BaseIngredientId } from './baseLook'
import { worldToScreen } from './iso'
import { eastFace, isoCircleRadii, isoRoundedRect, southFace } from './isoShapes'
import { PALETTE, shade, tint } from './palette'
import { block, cylinder } from './art/kit'
import {
  cartridgeRackBoard,
  cartridgeRackPosts,
  warehouseShelfBoard,
  warehouseShelfPosts,
} from './art/stations'
import { baseSymbol, ingredientSymbol } from './art/symbols'
import type { BaseTank, CanisterTube, StationStock, StockSpot } from './supplyStock'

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
    case 'baseStation':
      for (const tank of stock.tanks) drawBaseTank(g, tank)
      break
    case 'mixer':
      for (const tube of stock.tubes) drawTube(g, tube)
      break
    case 'canCases':
      drawShelf(
        g,
        stock,
        WAREHOUSE_SHELF.boards.length,
        warehouseShelfBoard,
        (s) => drawCase(g, s, stock),
        () => warehouseShelfPosts(g, stock.width, stock.height)
      )
      break
    case 'baseShelf':
      drawShelf(
        g,
        stock,
        WAREHOUSE_SHELF.boards.length,
        warehouseShelfBoard,
        (s) => drawBaseSupply(g, s, stock.size),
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
 * A resin cartridge or a bag of matting powder on the base shelf (8.4), or a faint outline where
 * one would stand. The cartridge is a milky-white bottle under the resin canister's amber cap; the
 * bag a white sack tied at the top, banded in the powder hopper's grey. Each carries its symbol
 * on a round label (never by colour alone).
 */
function drawBaseSupply(g: Graphics, spot: StockSpot, size: number): void {
  const resin = spot.product === 'resin'
  if (!spot.filled) {
    const { rx, ry } = isoCircleRadii(size * (resin ? 0.7 : 0.9))
    const p = worldToScreen(spot.u, spot.v, spot.z)
    g.ellipse(p.x, p.y, rx, ry).stroke(BARE)
    return
  }
  const id = resin ? 'resin' : 'powder'
  if (resin) {
    const r = size * 0.7
    const h = 30
    cylinder(g, {
      u: spot.u,
      v: spot.v,
      r,
      z0: spot.z,
      h,
      body: baseIngredient('resin').color,
      top: spot.color,
      band: spot.color,
    })
    const p = worldToScreen(spot.u, spot.v, spot.z + h * 0.45)
    const { rx } = isoCircleRadii(r)
    capLabel(g, id, p.x, p.y, Math.min(5, rx * 0.55))
    return
  }
  // A sack: a soft block narrowing to a tied neck.
  const half = size * 0.9
  const depth = size * 0.7
  const h = 24
  block(g, {
    u0: spot.u - half,
    v0: spot.v - depth,
    u1: spot.u + half,
    v1: spot.v + depth,
    z0: spot.z,
    h,
    r: 0.08,
    top: tint(baseIngredient('powder').color, 0.1),
    side: 0xeceae2,
    outline: 2,
  })
  g.poly(
    southFace(spot.u - half, spot.u + half, spot.v + depth, spot.z + h * 0.15, spot.z + h * 0.35)
  )
    .fill(spot.color)
    .stroke({ width: 1, color: shade(spot.color, 0.4) })
  const neck = worldToScreen(spot.u, spot.v, spot.z + h)
  g.poly([
    neck.x - 5,
    neck.y + 2,
    neck.x + 5,
    neck.y + 2,
    neck.x + 3,
    neck.y - 5,
    neck.x - 3,
    neck.y - 5,
  ])
    .fill(0xeceae2)
    .stroke({ width: 1.5, color: INK })
  g.moveTo(neck.x - 4, neck.y - 1)
    .lineTo(neck.x + 4, neck.y - 1)
    .stroke({ width: 2, color: spot.color })
  const label = worldToScreen(spot.u, spot.v + depth, spot.z + h * 0.68)
  capLabel(g, id, label.x, label.y, 4.5)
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

/**
 * A container on the base station (8.2), the same size as its neighbours: the water tank and the
 * resin canister are glass tubes like a mixer canister's, the powder hopper a square glass bin.
 * The empty part is frosted and hatched as on the mixer. Water is clear (the hatching shows
 * through it, only tinted), resin milky white and opaque, the powder a white heap with specks.
 */
function drawBaseTank(g: Graphics, tank: BaseTank): void {
  if (tank.id === 'powder') drawHopper(g, tank)
  else drawLiquidTank(g, tank)
}

function drawLiquidTank(g: Graphics, tank: BaseTank): void {
  const look = baseIngredient(tank.id)
  const { rx, ry } = isoCircleRadii(BASE_RACK.radius)
  const { glass, cap } = BASE_RACK
  const base = worldToScreen(tank.u, tank.v, BASE_RACK.shelf)
  const glassTop = base.y - glass
  const line = { width: 2, color: INK }
  const level = Math.round(tank.fraction * glass)
  const surface = base.y - level
  const clear = look.opacity < 0.5
  // The frosted glass, hatched: all the way down behind clear water, down to the resin otherwise.
  g.ellipse(base.x, base.y, rx, ry).fill(CANISTER_GLASS.fill)
  g.rect(base.x - rx, glassTop, rx * 2, glass).fill(CANISTER_GLASS.fill)
  const hatchTo = clear ? base.y : surface - ry
  for (let y = glassTop + 7; y + 4 <= hatchTo; y += 6) {
    g.moveTo(base.x - rx + 1.5, y + 3).lineTo(base.x + rx - 1.5, y - 3)
  }
  g.stroke({ width: 1.2, color: CANISTER_GLASS.hatch })
  if (level > 0) {
    const body = { color: look.color, alpha: clear ? 0.45 : look.opacity }
    g.ellipse(base.x, base.y, rx, ry).fill(body)
    g.rect(base.x - rx, surface, rx * 2, level).fill(body)
    g.rect(base.x + rx * 0.35, surface, rx * 0.65, level).fill({
      color: shade(look.color, 0.5),
      alpha: clear ? 0.12 : 0.22,
    })
    g.ellipse(base.x, surface, rx, ry)
      .fill({ color: tint(look.color, 0.4), alpha: clear ? 0.7 : 1 })
      .stroke({ width: 2, color: INK })
    // Water glints: a couple of bright ripples on its surface.
    if (clear) {
      g.moveTo(base.x - rx * 0.5, surface - 1).quadraticCurveTo(
        base.x - rx * 0.2,
        surface - 3,
        base.x + rx * 0.1,
        surface - 1
      )
      g.stroke({ width: 1.5, color: 0xffffff, alpha: 0.9, cap: 'round' })
    }
  }
  tankMarks(g, base.x - rx, base.y)
  g.rect(base.x - rx * 0.62, glassTop + 3, rx * 0.22, glass - 6).fill({
    color: 0xffffff,
    alpha: 0.35,
  })
  g.moveTo(base.x - rx, base.y).lineTo(base.x - rx, glassTop)
  g.moveTo(base.x + rx, base.y).lineTo(base.x + rx, glassTop)
  halfEllipse(g, base.x, base.y, rx, ry)
  g.stroke(line)
  // The cap, with the symbol on a round label.
  const color = BASE_CAPS[tank.id]
  const capRx = rx + 1
  const capTop = glassTop - cap
  g.ellipse(base.x, glassTop, capRx, ry + 0.5).fill(shade(color, 0.2))
  g.rect(base.x - capRx, capTop, capRx * 2, cap).fill(color)
  g.rect(base.x + capRx * 0.35, capTop, capRx * 0.65, cap).fill({
    color: shade(color, 0.5),
    alpha: 0.3,
  })
  g.moveTo(base.x - capRx, glassTop).lineTo(base.x - capRx, capTop)
  g.moveTo(base.x + capRx, glassTop).lineTo(base.x + capRx, capTop)
  halfEllipse(g, base.x, glassTop, capRx, ry + 0.5)
  g.stroke(line)
  g.ellipse(base.x, capTop, capRx, ry + 0.5)
    .fill(tint(color, 0.25))
    .stroke(line)
  capLabel(g, tank.id, base.x, capTop + cap / 2 + 1, Math.min(capRx - 1, cap / 2))
}

/** The powder hopper: a square glass bin with a lid, the powder heaped inside to its level. */
function drawHopper(g: Graphics, tank: BaseTank): void {
  const look = baseIngredient('powder')
  const r = BASE_RACK.radius * 0.9
  const u0 = tank.u - r
  const u1 = tank.u + r
  const v0 = tank.v - r
  const v1 = tank.v + r
  const z0 = BASE_RACK.shelf
  const z1 = z0 + BASE_RACK.glass
  const zLevel = z0 + Math.round(tank.fraction * BASE_RACK.glass)
  const line = { width: 2, color: INK }
  // The glass's two seen faces, frosted.
  g.poly(southFace(u0, u1, v1, z0, z1)).fill(CANISTER_GLASS.fill)
  g.poly(eastFace(u1, v0, v1, z0, z1)).fill(shade(CANISTER_GLASS.fill, 0.06))
  // Hatching above the powder, along the faces.
  for (let z = zLevel + 7; z + 3 <= z1; z += 6) {
    const a = worldToScreen(u0, v1, z)
    const b = worldToScreen(u1, v1, z)
    const c = worldToScreen(u1, v0, z)
    g.moveTo(a.x + 2, a.y)
      .lineTo(b.x, b.y)
      .lineTo(c.x, c.y - 1)
  }
  g.stroke({ width: 1.2, color: CANISTER_GLASS.hatch, alpha: 0.8 })
  if (zLevel > z0) {
    g.poly(southFace(u0, u1, v1, z0, zLevel)).fill(look.color)
    g.poly(eastFace(u1, v0, v1, z0, zLevel)).fill(shade(look.color, 0.12))
    // The heap's top, slightly mounded in the middle.
    const top = isoRoundedRect(u0, v0, u1, v1, zLevel, 0.01)
    g.poly(top).fill(tint(look.color, 0.5)).stroke({ width: 1.5, color: INK })
    const mid = worldToScreen(tank.u, tank.v, zLevel + 3)
    g.ellipse(mid.x, mid.y, 8, 3.5).fill(0xffffff)
    // Fine specks through the powder on the front.
    const specks = [
      [0.2, 0.25],
      [0.55, 0.15],
      [0.8, 0.4],
      [0.35, 0.6],
      [0.7, 0.75],
      [0.15, 0.85],
      [0.5, 0.45],
    ]
    for (const [a, k] of specks) {
      const z = z0 + (zLevel - z0) * k
      if (z > zLevel - 2) continue
      const p = worldToScreen(u0 + (u1 - u0) * a, v1, z)
      g.circle(p.x, p.y, 1).fill(POWDER_SPECK)
    }
  }
  tankMarks(g, worldToScreen(u0, v1, z0).x + 1, worldToScreen(u0, v1, z0).y)
  // A glint down the front glass.
  g.poly(southFace(u0 + 0.03, u0 + 0.06, v1, z0 + 3, z1 - 3)).fill({ color: 0xffffff, alpha: 0.35 })
  // The outline: the seen edges.
  const p = (u: number, v: number, z: number) => worldToScreen(u, v, z)
  const corners = [p(u0, v1, z0), p(u1, v1, z0), p(u1, v0, z0)]
  g.moveTo(corners[0].x, corners[0].y)
    .lineTo(corners[1].x, corners[1].y)
    .lineTo(corners[2].x, corners[2].y)
  for (const [u, v] of [
    [u0, v1],
    [u1, v1],
    [u1, v0],
  ]) {
    const a = p(u, v, z0)
    const b = p(u, v, z1)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke(line)
  // The lid: a low block overhanging the bin, the label on its front.
  const color = BASE_CAPS.powder
  block(g, {
    u0: u0 - 0.012,
    v0: v0 - 0.012,
    u1: u1 + 0.012,
    v1: v1 + 0.012,
    z0: z1,
    h: BASE_RACK.cap,
    r: 0.01,
    top: tint(color, 0.25),
    side: color,
    outline: 2,
  })
  const label = worldToScreen(tank.u, v1 + 0.012, z1 + BASE_RACK.cap / 2)
  capLabel(g, 'powder', label.x - 4, label.y + 2, BASE_RACK.cap / 2)
}

/** Level marks at each quarter up a base container's glass, from its bottom-left (`x`, `y`). */
function tankMarks(g: Graphics, x: number, y: number): void {
  for (const q of [0.25, 0.5, 0.75]) {
    const at = y - BASE_RACK.glass * q
    g.moveTo(x, at).lineTo(x + 6, at)
  }
  g.stroke({ width: 1.5, color: CANISTER_GLASS.tick })
}

/** The front half of an ellipse's outline (a tube's bottom edge). */
function halfEllipse(g: Graphics, x: number, y: number, rx: number, ry: number): void {
  const steps = 12
  g.moveTo(x + rx, y)
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * Math.PI
    g.lineTo(x + rx * Math.cos(a), y + ry * Math.sin(a))
  }
}

/** A round cream label with a base ingredient's symbol. */
function capLabel(g: Graphics, id: BaseIngredientId, x: number, y: number, r: number): void {
  g.circle(x, y, r).fill(PALETTE.cream).stroke({ width: 1, color: INK })
  baseSymbol(g, baseIngredient(id).symbol, x, y, r * 1.9, BASE_CAPS[id])
}
