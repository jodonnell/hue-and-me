import { Graphics } from 'pixi.js'
import { CONFIG, type Direction } from '@/src/sim'
import type { StationLook } from '../artKeys'
import { worldToScreen } from '../iso'
import { eastFace, isoCircleRadii, isoRoundedRect, southFace } from '../isoShapes'
import { PALETTE, shade, tint } from '../palette'
import { ART_HEIGHTS, BASE_RACK, CARTRIDGE_RACK, MIXER_RACK, WAREHOUSE_SHELF } from '../artHeights'
import { shelfParts, type ShelfPart } from '../shelfArt'
import {
  EDGE,
  block,
  cylinder,
  faceQuad,
  facePoint,
  faceText,
  panel,
  shadow,
  type CylinderSpec,
} from './kit'
import { MATERIALS, painted, withColors, type Material } from './materials'
import {
  registerLayout,
  registerMonitorFaces,
  type Point3,
  type RegisterLayout,
} from '../registerArt'
import { BRANDS } from './decor'

/*
 * The stations (see `drawArt.ts`): counters, the register, shelves and racks, the supplies, the
 * mixers, base station, shakers and lid stations.
 */

type StationArt = (g: Graphics, w: number, h: number, facing: Direction) => void

function counterBody(g: Graphics, w: number, h: number, top?: number): void {
  shadow(g, 0, 0, w, h)
  block(g, {
    u0: 0.03,
    v0: 0.08,
    u1: w - 0.03,
    v1: h - 0.08,
    h: ART_HEIGHTS.counter,
    r: 0.08,
    // A marble top, or (the storage counter) a wooden one, on the teal body.
    material:
      top === undefined ? MATERIALS.marble : withColors(MATERIALS.wood, top, PALETTE.counterBody),
  })
  beadboardFronts(g, w, h)
}

/** Board grooves across a counter, in tiles, and the height of its dark toe kick. */
const COUNTER_BOARD = 0.11
const TOE_KICK = 5

/**
 * The counter's two visible sides as the wall's beadboard: a groove between each pair of narrow
 * boards with a lit bead beside it, a dark toe kick along the floor and the marble lip's shadow
 * under the top. Panel seams mark each tile on the customer-facing front.
 */
function beadboardFronts(g: Graphics, w: number, h: number): void {
  const top = ART_HEIGHTS.counter
  const body = PALETTE.counterBody
  const faces = [
    { face: 'south' as const, at: h - 0.08, a0: 0.11, a1: w - 0.11 },
    { face: 'east' as const, at: w - 0.03, a0: 0.16, a1: h - 0.16 },
  ]
  for (const { face, at, a0, a1 } of faces) {
    g.poly(faceQuad(face, at, a0, a1, 0, TOE_KICK)).fill({ color: 0x000000, alpha: 0.28 })
    g.poly(faceQuad(face, at, a0, a1, top - 5, top - 1)).fill({ color: 0x000000, alpha: 0.2 })
    const count = Math.floor((a1 - a0) / COUNTER_BOARD)
    const step = (a1 - a0) / Math.max(1, count)
    for (let i = 1; i < count; i++) {
      const p0 = facePoint(face, at, a0 + i * step, TOE_KICK + 1)
      const p1 = facePoint(face, at, a0 + i * step, top - 5)
      g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
    }
    g.stroke({ width: 1.2, color: shade(body, 0.45), alpha: 0.8 })
    for (let i = 1; i < count; i++) {
      const p0 = facePoint(face, at, a0 + i * step + 0.02, TOE_KICK + 2)
      const p1 = facePoint(face, at, a0 + i * step + 0.02, top - 6)
      g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
    }
    g.stroke({ width: 1, color: tint(body, 0.35), alpha: 0.35 })
  }
  // Panel seams between tiles on the customer-facing front.
  for (let i = 1; i < w; i++) {
    const a = worldToScreen(i, h - 0.08, TOE_KICK)
    const b = worldToScreen(i, h - 0.08, top - 5)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke({ width: 2, color: shade(body, 0.5) })
}

/**
 * Draws the register's monitor (`registerMonitorFaces`): the glass in screen green, the back in
 * metal with an amber price display for customers, the sides darker.
 */
function registerMonitor(g: Graphics, layout: RegisterLayout, z: number): void {
  const charcoal = 0x3b404b
  const colors = { glass: PALETTE.screen, back: charcoal, side: shade(charcoal, 0.25) }
  for (const face of registerMonitorFaces(layout, z)) {
    if (!face.visible) continue
    const project = ([u, v, pz]: Point3): [number, number] => {
      const p = worldToScreen(u, v, pz)
      return [p.x, p.y]
    }
    panel(g, face.points.flatMap(project), colors[face.kind], 2)
    if (face.kind === 'back') {
      // A small amber price readout in the middle of the back.
      const [a, b] = face.points
      const at = (t: number, dz: number): [number, number] =>
        project([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z + dz])
      // A glowing amber price readout on the dark back.
      g.poly([...at(0.18, 4), ...at(0.82, 4), ...at(0.82, 16), ...at(0.18, 16)]).fill({
        color: 0xf2b33d,
        alpha: 0.35,
      })
      panel(g, [...at(0.25, 6), ...at(0.75, 6), ...at(0.75, 14), ...at(0.25, 14)], 0xf2b33d, 1)
      g.poly([...at(0.3, 9), ...at(0.6, 9), ...at(0.6, 11), ...at(0.3, 11)]).fill(0x7a4a0a)
    }
  }
}

/** One layer of a storage shelf's wooden frame (`shelfParts`). */
export function shelfFrame(
  g: Graphics,
  w: number,
  h: number,
  facing: Direction,
  layer: ShelfPart['layer'],
  tall = false
): void {
  const wood = { material: MATERIALS.wood, outline: 2 }
  for (const part of shelfParts(w, h, facing, tall)) {
    if (part.layer !== layer) continue
    const { u0, v0, u1, v1, z0, h: height } = part
    // Posts are slim with sharp corners; boards slightly rounded.
    const r = u1 - u0 <= 0.1 ? 0.02 : 0.03
    block(g, { u0, v0, u1, v1, z0, h: height, r, ...wood })
  }
}

/** A wooden supply crate, slatted, with the supplier's name on a label across the front. */
function crate(g: Graphics, height: number, brand?: string): void {
  shadow(g, 0, 0, 1, 1)
  block(g, {
    u0: 0.08,
    v0: 0.08,
    u1: 0.92,
    v1: 0.92,
    h: height,
    r: 0.05,
    material: MATERIALS.wood,
    outline: 2,
  })
  for (const z of [height * 0.35, height * 0.7]) {
    const a = worldToScreen(0.1, 0.92, z)
    const b = worldToScreen(0.9, 0.92, z)
    const c = worldToScreen(0.92, 0.1, z)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y)
  }
  g.stroke({ width: 1.5, color: shade(PALETTE.wood, 0.35) })
  if (brand) {
    g.poly(southFace(0.2, 0.8, 0.92, height * 0.38, height * 0.67)).fill(PALETTE.cream)
    faceText(brand, worldToScreen(0.5, 0.92, height * 0.525), 'south', 6, PALETTE.ink)
  }
}

/** Draws cylinders back to front so nearer ones overlap further ones. */
function cylinders(g: Graphics, specs: CylinderSpec[]): void {
  for (const spec of [...specs].sort((a, b) => a.u + a.v - (b.u + b.v))) cylinder(g, spec)
}

/** Which visible face shows a station's front: east for east/west-facing, else south. */
function frontFace(
  facing: Direction,
  w: number,
  h: number,
  inset: number
): (a: number, b: number, z0: number, z1: number) => number[] {
  if (facing === 'east' || facing === 'west') {
    return (a, b, z0, z1) => eastFace(w - inset, a * h, b * h, z0, z1)
  }
  return (a, b, z0, z1) => southFace(a * w, b * w, h - inset, z0, z1)
}

export const STATION_ART: Record<StationLook, StationArt> = {
  expressShaker(g) {
    drawShaker(g, 0, 0, PALETTE.orange)
    bolt(g, 0.96, 0.5, 28)
  },

  dualShaker(g, w, h) {
    // Two shakers side by side along its working side, one per slot.
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) drawShaker(g, u, v, PALETTE.teal)
  },

  advancedMixer(g, w, h) {
    drawMixer(g, PALETTE.advancedMixerBody, w, h, true)
  },

  autoLidHammer(g) {
    drawLidBench(g, MATERIALS.steel, false)
    // A press on a post behind the lid spot, its head hanging over the can.
    block(g, {
      u0: 0.66,
      v0: 0.14,
      u1: 0.86,
      v1: 0.34,
      z0: 40,
      h: 58,
      r: 0.03,
      material: painted(shade(PALETTE.shakerBody, 0.2), PALETTE.shakerBody),
      outline: 2,
    })
    block(g, {
      u0: 0.2,
      v0: 0.22,
      u1: 0.86,
      v1: 0.36,
      z0: 98,
      h: 10,
      r: 0.03,
      material: painted(shade(PALETTE.shakerBody, 0.2), PALETTE.shakerBody),
      outline: 2,
    })
    const light = worldToScreen(0.94, 0.6, 30)
    g.circle(light.x, light.y, 5).fill(PALETTE.plant).stroke({ width: 1.5, color: EDGE })
  },

  canSupply(g) {
    // 6.5: the empty cans on top follow the supply's stock (`supplyArt.ts`).
    crate(g, ART_HEIGHTS.supplyCrate, BRANDS.cans)
  },

  baseStation(g, w, h, facing) {
    drawBaseStation(g, w, h, facing)
  },

  mixer(g, w, h) {
    drawMixer(g, PALETTE.mixerBody, w, h, false)
  },

  lidStation(g) {
    drawLidBench(g, MATERIALS.wood, true)
  },

  shaker(g) {
    drawShaker(g, 0, 0, PALETTE.shakerBody)
  },

  shelf(g, w, h, facing) {
    if (facing === 'north') {
      // A storage counter at the back of the front desk, worked from behind it: the desk's body
      // with a wooden top (cans stand on it at counter height).
      counterBody(g, w, h, PALETTE.woodLight)
      return
    }
    shadow(g, 0, 0, w, h)
    // The top board and front posts are a second image, drawn over the cans (`shelfParts`).
    shelfFrame(g, w, h, facing, 'back')
    // The spots cans stand on are drawn with the slots (`shelfSlotSpots`), as their number grows.
  },

  tallShelf(g, w, h, facing) {
    // A shelf upgraded to 4 slots (playtest): the desk's storage counter just takes more cans;
    // a standing shelf grows a second tier (its board, cap and front posts are separate images
    // drawn over its cans, see `shelfParts`).
    if (facing === 'north') {
      counterBody(g, w, h, PALETTE.woodLight)
      return
    }
    shadow(g, 0, 0, w, h)
    shelfFrame(g, w, h, facing, 'back', true)
  },

  disposalBin(g) {
    // A brushed-steel pedal bin with a domed lid and a paint drip down its side.
    shadow(g, 0.15, 0.15, 0.85, 0.85)
    const steel = PALETTE.metal
    cylinder(g, {
      u: 0.5,
      v: 0.5,
      r: 0.3,
      z0: 0,
      h: 44,
      body: steel,
      top: shade(steel, 0.35),
      finish: 'metal',
    })
    cylinder(g, {
      u: 0.5,
      v: 0.5,
      r: 0.32,
      z0: 44,
      h: 5,
      body: shade(steel, 0.15),
      top: tint(steel, 0.25),
      finish: 'metal',
    })
    const c = worldToScreen(0.5, 0.5, 0)
    const lid = worldToScreen(0.5, 0.5, 49)
    const { rx, ry } = isoCircleRadii(0.32)
    g.ellipse(lid.x, lid.y - 2, rx * 0.7, ry * 0.9).fill(tint(steel, 0.35))
    g.ellipse(lid.x - rx * 0.25, lid.y - 4, rx * 0.25, ry * 0.3).fill({
      color: 0xffffff,
      alpha: 0.5,
    })
    // A paint drip down the front, and the pedal.
    g.roundRect(c.x + 6, c.y - 40, 4, 16, 2).fill(PALETTE.pigments[1])
    g.circle(c.x + 8, c.y - 24, 3).fill(PALETTE.pigments[1])
    g.roundRect(c.x - 8, c.y + 1, 16, 6, 2)
      .fill(PALETTE.metalDark)
      .stroke({ width: 1.5, color: EDGE })
  },

  pickupArea(g, w, h) {
    counterBody(g, w, h)
    const z = ART_HEIGHTS.counter
    g.poly(isoRoundedRect(0.15, 0.22, w - 0.15, h - 0.22, z, 0.08))
      .fill(tint(PALETTE.teal, 0.55))
      .stroke({ width: 2, color: PALETTE.teal })
    for (let u = 0.35; u < w - 0.2; u += 0.3) {
      const a = worldToScreen(u, 0.24, z)
      const b = worldToScreen(u + 0.12, h - 0.24, z)
      g.moveTo(a.x, a.y).lineTo(b.x, b.y)
    }
    g.stroke({ width: 2, color: tint(PALETTE.teal, 0.2), alpha: 0.6 })
    // Service bell.
    const bell = worldToScreen(w - 0.3, h - 0.32, z)
    g.ellipse(bell.x, bell.y, 9, 4).fill(PALETTE.metalDark).stroke({ width: 1.5, color: EDGE })
    g.moveTo(bell.x - 7, bell.y - 1)
      .arc(bell.x, bell.y - 1, 7, Math.PI, 0)
      .closePath()
      .fill(PALETTE.doorLock)
      .stroke({ width: 1.5, color: EDGE })
  },

  register(g, w, h, facing) {
    counterBody(g, w, h)
    // 6.1: keypad, drawer and screen face the cashier (`facing`); customers see the monitor's
    // back with its price display (`registerLayout`).
    const layout = registerLayout(facing)
    const z = ART_HEIGHTS.counter
    const till = 16
    const { body } = layout
    block(g, { ...body, z0: z, h: till, r: 0.06, material: MATERIALS.steel })
    // The cash drawer's front, when the cashier's side is one of the visible faces.
    if (layout.operatorSide === 'south') {
      panel(
        g,
        southFace(body.u0 + 0.12, body.u1 - 0.12, body.v1, z + 3, z + till - 5),
        PALETTE.metal,
        1.5
      )
    } else if (layout.operatorSide === 'east') {
      panel(
        g,
        eastFace(body.u1, body.v0 + 0.12, body.v1 - 0.12, z + 3, z + till - 5),
        PALETTE.metal,
        1.5
      )
    }
    // Keypad keys at the cashier's edge.
    for (const key of layout.keys) {
      const p = worldToScreen(key.u, key.v, z + till)
      g.ellipse(p.x, p.y, 3.5, 2).fill(PALETTE.cream).stroke({ width: 1, color: EDGE })
    }
    registerMonitor(g, layout, z + till)
  },

  frontCounter(g, w, h) {
    counterBody(g, w, h)
    // Spots for setting cans down.
    for (let i = 0; i < w; i++) {
      g.poly(isoRoundedRect(i + 0.18, 0.24, i + 0.82, h - 0.24, ART_HEIGHTS.counter, 0.1)).stroke({
        width: 2,
        color: PALETTE.customerFloorLine,
      })
    }
  },

  counter(g, w, h) {
    counterBody(g, w, h)
    const z = ART_HEIGHTS.counter
    // A potted plant and a fan of colour chips.
    cylinder(g, {
      u: w - 0.45,
      v: h / 2,
      r: 0.14,
      z0: z,
      h: 16,
      body: PALETTE.orange,
      top: shade(PALETTE.wood, 0.4),
    })
    const leaf = worldToScreen(w - 0.45, h / 2, z + 16)
    for (const [dx, dy] of [
      [-10, -10],
      [10, -12],
      [0, -20],
    ]) {
      g.ellipse(leaf.x + dx, leaf.y + dy, 8, 13)
        .fill(PALETTE.plant)
        .stroke({ width: 1.5, color: EDGE })
    }
    const fan = worldToScreen(0.6, h / 2, z)
    PALETTE.pigments.slice(0, 5).forEach((color, i) => {
      const angle = -Math.PI / 2 + (i - 2) * 0.32
      g.moveTo(fan.x, fan.y)
        .lineTo(fan.x + Math.cos(angle - 0.12) * 24, fan.y + Math.sin(angle - 0.12) * 14)
        .lineTo(fan.x + Math.cos(angle + 0.12) * 24, fan.y + Math.sin(angle + 0.12) * 14)
        .closePath()
        .fill(tint(color, 0.3))
        .stroke({ width: 1, color: EDGE })
    })
  },

  brushAisle(g, w, h, facing) {
    gondola(g, w, h)
    const face = frontFace(facing, w, h, 0.12)
    for (const z of [12, 40]) {
      for (let i = 0; i < 6; i++) {
        const a = 0.08 + i * 0.15
        // A brush hung bristles up: handle, a metal ferrule, then the coloured bristles.
        g.poly(face(a + 0.02, a + 0.04, z - 4, z)).fill(shade(PALETTE.wood, 0.5))
        panel(g, face(a, a + 0.06, z, z + 11), PALETTE.woodLight, 1.5)
        panel(g, face(a - 0.005, a + 0.065, z + 11, z + 15), PALETTE.metal, 1.2)
        panel(g, face(a - 0.01, a + 0.07, z + 15, z + 23), PALETTE.pigments[(i + z) % 8], 1.5)
      }
    }
  },

  worktable(g, w, h) {
    shadow(g, 0, 0, w, h)
    const wood = { material: MATERIALS.wood, outline: 2 }
    const z = ART_HEIGHTS.counter
    for (const [u, v] of [
      [0.08, 0.1],
      [w - 0.18, 0.1],
      [0.08, h - 0.2],
      [w - 0.18, h - 0.2],
    ]) {
      block(g, { u0: u, v0: v, u1: u + 0.1, v1: v + 0.1, h: z - 8, r: 0.02, ...wood })
    }
    block(g, { u0: 0.04, v0: 0.06, u1: w - 0.04, v1: h - 0.06, z0: z - 8, h: 8, r: 0.05, ...wood })
    // Old paint on the top: splashes, a ring where a wet can stood, a drip down the front.
    const splash = worldToScreen(w * 0.3, h * 0.7, z)
    g.ellipse(splash.x, splash.y, 10, 4).fill({ color: PALETTE.orange, alpha: 0.7 })
    const blue = worldToScreen(w * 0.72, h * 0.35, z)
    g.ellipse(blue.x, blue.y, 7, 3).fill({ color: PALETTE.pigments[1], alpha: 0.6 })
    g.circle(blue.x + 9, blue.y + 1, 1.6).fill({ color: PALETTE.pigments[1], alpha: 0.6 })
    const ring = worldToScreen(w * 0.55, h * 0.6, z)
    const { rx, ry } = isoCircleRadii(0.13)
    g.ellipse(ring.x, ring.y, rx, ry).stroke({ width: 2, color: PALETTE.pigments[0], alpha: 0.55 })
    const drip = worldToScreen(w * 0.3, h - 0.06, z - 2)
    g.roundRect(drip.x - 2, drip.y - 2, 4, 9, 2).fill({ color: PALETTE.orange, alpha: 0.8 })
  },

  supplyRack(g, w, h) {
    // Metal shelving with jugs of ingredients and tubs of sheen on two shelves.
    shadow(g, 0, 0, w, h)
    const metal = { material: MATERIALS.steel, outline: 2 }
    const post = (u: number, v: number) =>
      block(g, { u0: u, v0: v, u1: u + 0.08, v1: v + 0.08, h: 92, r: 0.02, ...metal })
    post(0.06, 0.12)
    post(w - 0.14, 0.12)
    for (const z of [4, 46, 86]) {
      block(g, { u0: 0.06, v0: 0.12, u1: w - 0.06, v1: h - 0.12, z0: z, h: 5, r: 0.02, ...metal })
    }
    const jugs: CylinderSpec[] = []
    const along = Math.max(w, h)
    for (const [z, row] of [
      [9, 0],
      [51, 1],
    ] as const) {
      for (let i = 0; i < along * 2; i++) {
        const t = (i + 0.5) / 2
        const color = CONFIG.ingredients[(i + row * 2) % CONFIG.ingredients.length].swatch
        jugs.push({
          u: w >= h ? t : w / 2,
          v: w >= h ? h / 2 : t,
          r: 0.13,
          z0: z,
          h: 26,
          body: PALETTE.can,
          top: PALETTE.canLid,
          band: color,
        })
      }
    }
    cylinders(g, jugs)
    post(0.06, h - 0.2)
    post(w - 0.14, h - 0.2)
  },

  // 6.5: the cases and cartridges on the warehouse shelves follow the stock (`supplyArt.ts`);
  // the shelves themselves are drawn empty here.
  canCases(g, w, h) {
    warehouseShelf(g, w, h)
  },

  // 8.4: resin cartridges and bags of matting powder, the same shelf as the can cases.
  baseShelf(g, w, h) {
    warehouseShelf(g, w, h)
  },

  cartridgeRack(g, w, h) {
    shadow(g, 0, 0, w, h)
    for (let level = 0; level < CARTRIDGE_RACK.boards.length; level++) {
      cartridgeRackBoard(g, w, h, level)
    }
    cartridgeRackPosts(g, w)
  },

  bulkStorage(g, w, h) {
    // Pallets of boxed supplies, stacked two and three high.
    shadow(g, 0, 0, w, h)
    for (let u = 0; u < w; u++) {
      for (let v = 0; v < h; v++) {
        block(g, {
          u0: u + 0.04,
          v0: v + 0.06,
          u1: u + 0.96,
          v1: v + 0.94,
          h: 8,
          r: 0.02,
          material: MATERIALS.darkWood,
          outline: 2,
        })
        const levels = (u + v) % 2 === 0 ? 3 : 2
        for (let level = 0; level < levels; level++) {
          block(g, {
            u0: u + 0.1,
            v0: v + 0.12,
            u1: u + 0.9,
            v1: v + 0.88,
            z0: 8 + level * 26,
            h: 24,
            r: 0.04,
            material: MATERIALS.cardboard,
            outline: 2,
          })
        }
        // The front row's cartons carry a (made-up) maker's name and stripe.
        if (v === h - 1) {
          const brand = BRANDS.cartons[u % BRANDS.cartons.length]
          const stripe = u % 2 === 0 ? PALETTE.orange : PALETTE.teal
          g.poly(southFace(u + 0.1, u + 0.9, v + 0.88, 12, 18)).fill(stripe)
          faceText(brand, worldToScreen(u + 0.5, v + 0.88, 24), 'south', 7, PALETTE.ink)
        }
        // Tape across the top box.
        const z = 8 + levels * 26 - 2
        const a = worldToScreen(u + 0.5, v + 0.12, z)
        const b = worldToScreen(u + 0.5, v + 0.88, z)
        g.moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ width: 4, color: tint(PALETTE.wood, 0.2) })
      }
    }
  },

  sampleAisle(g, w, h, facing) {
    gondola(g, w, h)
    const face = frontFace(facing, w, h, 0.12)
    const chips = [...PALETTE.pigments.map((c) => tint(c, 0.45)), ...PALETTE.pigments]
    let n = 0
    // Cubbies: a dark recess round each colour card, which sits in it under the shelf's shadow.
    for (const z of [8, 30, 52]) {
      for (let i = 0; i < 6; i++) {
        const a = 0.06 + i * 0.155
        g.poly(face(a - 0.015, a + 0.135, z - 2.5, z + 18.5)).fill(shade(PALETTE.wood, 0.5))
        panel(g, face(a, a + 0.12, z, z + 16), chips[n++ % chips.length], 1.5)
        g.poly(face(a, a + 0.12, z + 12, z + 16)).fill({ color: PALETTE.shadow, alpha: 0.28 })
        g.poly(face(a + 0.015, a + 0.04, z + 2, z + 11)).fill({ color: 0xffffff, alpha: 0.3 })
      }
    }
  },
}

const SHELF_METAL = { material: MATERIALS.steel, outline: 2 }

/** A low metal shelf in the warehouse (5.10), two levels high, empty (6.5: see `supplyArt.ts`). */
function warehouseShelf(g: Graphics, w: number, h: number): void {
  shadow(g, 0, 0, w, h)
  for (let level = 0; level < WAREHOUSE_SHELF.boards.length; level++) {
    warehouseShelfBoard(g, w, h, level)
  }
  warehouseShelfPosts(g, w, h)
}

/** One board (`level` 0 the lower) of a warehouse case shelf. */
export function warehouseShelfBoard(g: Graphics, w: number, h: number, level: number): void {
  const z = WAREHOUSE_SHELF.boards[level]
  block(g, {
    u0: 0.05,
    v0: 0.12,
    u1: w - 0.05,
    v1: h - 0.12,
    z0: z,
    h: WAREHOUSE_SHELF.board,
    r: 0.02,
    ...SHELF_METAL,
  })
}

/** The front posts of a warehouse case shelf. */
export function warehouseShelfPosts(g: Graphics, w: number, h: number): void {
  for (const [u, v] of [
    [0.05, h - 0.2],
    [w - 0.13, h - 0.2],
  ]) {
    block(g, {
      u0: u,
      v0: v,
      u1: u + 0.08,
      v1: v + 0.08,
      h: WAREHOUSE_SHELF.post,
      r: 0.02,
      ...SHELF_METAL,
    })
  }
}

/** One board of the cartridge rack. */
export function cartridgeRackBoard(g: Graphics, w: number, h: number, level: number): void {
  const z = CARTRIDGE_RACK.boards[level]
  block(g, {
    u0: 0.06,
    v0: 0.2,
    u1: w - 0.06,
    v1: h - 0.2,
    z0: z,
    h: CARTRIDGE_RACK.board,
    r: 0.02,
    ...SHELF_METAL,
  })
}

/** The cartridge rack's posts (at its back). */
export function cartridgeRackPosts(g: Graphics, w: number): void {
  for (const [u, v] of [
    [0.06, 0.2],
    [w - 0.14, 0.2],
  ]) {
    block(g, {
      u0: u,
      v0: v,
      u1: u + 0.08,
      v1: v + 0.08,
      h: CARTRIDGE_RACK.post,
      r: 0.02,
      ...SHELF_METAL,
    })
  }
}

/**
 * The mixer (playtest: two tiles long, with room on top): a long glossy cabinet on a dark plinth
 * over its whole footprint, along u (`w` ≥ `h`) or v. Along its back as seen (the north or west
 * edge) a rack stands on its top: a backboard and a raised shelf the ingredient canisters stand
 * on (drawn with their levels by `supplyArt.ts`, 6.5; `MIXER_RACK`), so they stand clear of the
 * can in front of them. On the long front face, a dispensing alcove with a nozzle in the middle,
 * vents to one side and a control panel (a little screen and two knobs) to the other; an advanced
 * mixer has a lightning bolt on its end.
 */
function drawMixer(g: Graphics, body: number, w: number, h: number, advanced: boolean): void {
  const alongU = w >= h
  const length = alongU ? w : h
  const depth = alongU ? h : w
  /** A box given along the mixer's length (`a`) and across it from the back (`c`). */
  const box = (a0: number, a1: number, c0: number, c1: number) =>
    alongU ? { u0: a0, u1: a1, v0: c0, v1: c1 } : { u0: c0, u1: c1, v0: a0, v1: a1 }
  /** A quad on the long front face as seen (south, or east), at `c` across. */
  const front = (a0: number, a1: number, c: number, z0: number, z1: number) =>
    alongU ? southFace(a0, a1, c, z0, z1) : eastFace(c, a0, a1, z0, z1)
  const at = (a: number, c: number, z: number) =>
    alongU ? worldToScreen(a, c, z) : worldToScreen(c, a, z)
  const top = ART_HEIGHTS.mixer
  const inA = 0.06
  const inC = 0.1
  const frontC = depth - inC
  const mid = length / 2
  shadow(g, 0, 0, w, h)
  block(g, {
    ...box(inA + 0.02, length - inA - 0.02, inC + 0.02, frontC - 0.02),
    h: 8,
    r: 0.08,
    top: shade(body, 0.5),
    side: shade(body, 0.55),
    outline: 2,
  })
  block(g, {
    ...box(inA, length - inA, inC, frontC),
    z0: 6,
    h: top - 6,
    r: 0.1,
    material: painted(body, tint(body, 0.45)),
  })
  // The dispensing alcove under the can: a dark recess with a nozzle and a drip of tint.
  panel(g, front(mid - 0.2, mid + 0.2, frontC, 14, 46), shade(body, 0.6), 1.5)
  g.poly(front(mid - 0.18, mid + 0.18, frontC, 14, 18)).fill(PALETTE.metal)
  const nozzle = at(mid, frontC, 44)
  g.roundRect(nozzle.x - 4, nozzle.y - 2, 8, 9, 2)
    .fill(PALETTE.metal)
    .stroke({ width: 1.2, color: EDGE })
  const drip = at(mid, frontC, 25)
  g.ellipse(drip.x, drip.y - 2, 2.5, 4).fill(PALETTE.pigments[0])
  // The control panel towards the far end: a screen and two knobs.
  const p0 = mid + 0.36
  const p1 = length - inA - 0.18
  panel(g, front(p0, p1, frontC, 30, 54), shade(body, 0.45), 1.5)
  // The screen glows: a soft halo on the panel round it, then a recipe readout of tint bars.
  const s0 = p0 + 0.05
  const s1 = p0 + (p1 - p0) * 0.62
  g.poly(front(s0 - 0.02, s1 + 0.02, frontC, 34.5, 51.5)).fill({
    color: PALETTE.screen,
    alpha: 0.35,
  })
  g.poly(front(s0, s1, frontC, 36, 50)).fill(tint(PALETTE.screen, 0.2))
  const bars = [PALETTE.pigments[0], PALETTE.pigments[2], PALETTE.pigments[1]]
  bars.forEach((color, i) => {
    const b0 = s0 + 0.03 + i * ((s1 - s0 - 0.06) / bars.length)
    const height = [7, 10, 5][i]
    g.poly(front(b0, b0 + 0.035, frontC, 38, 38 + height)).fill(color)
  })
  g.poly(front(s0 + 0.02, s1 - 0.02, frontC, 47.5, 48.5)).fill({ color: 0xffffff, alpha: 0.7 })
  for (const [share, color] of [
    [0.76, PALETTE.doorLock],
    [0.9, PALETTE.focusWarning],
  ] as const) {
    const k = at(p0 + (p1 - p0) * share, frontC, 43)
    g.circle(k.x, k.y, 3.2).fill(color).stroke({ width: 1, color: EDGE })
  }
  // Vents towards the near end.
  for (let i = 0; i < 5; i++) {
    const a = inA + 0.22 + i * 0.12
    for (const z of [16, 22]) {
      const v0 = at(a, frontC, z)
      const v1 = at(a + 0.08, frontC, z)
      g.moveTo(v0.x, v0.y).lineTo(v1.x, v1.y)
    }
  }
  g.stroke({ width: 1.5, color: shade(body, 0.5), cap: 'round' })
  if (advanced) {
    const end = at(length - inA, depth * 0.55, 34)
    boltAt(g, end)
  }
  // The canister rack along the back: a backboard, two end brackets and the shelf.
  const rack = MIXER_RACK
  const shelfFront = rack.back + rack.radius + 0.1
  const board = shade(body, 0.3)
  block(g, {
    ...box(inA + 0.04, length - inA - 0.04, inC + 0.02, inC + 0.08),
    z0: top,
    h: rack.shelf + rack.glass + rack.cap - 6 - top,
    r: 0.02,
    material: painted(board, tint(board, 0.25)),
    outline: 2,
  })
  for (const a of [inA + 0.06, length - inA - 0.14]) {
    block(g, {
      ...box(a, a + 0.08, inC + 0.08, shelfFront - 0.04),
      z0: top,
      h: rack.shelf - 5 - top,
      r: 0.02,
      material: MATERIALS.steel,
      outline: 1.5,
    })
  }
  block(g, {
    ...box(inA + 0.04, length - inA - 0.04, inC + 0.04, shelfFront),
    z0: rack.shelf - 5,
    h: 5,
    r: 0.03,
    material: MATERIALS.steel,
    outline: 2,
  })
  // 6.5: the canisters on the shelf show their levels, so they're drawn with them
  // (`supplyArt.ts`).
}

/** The base station's cabinet colour (8.2): a soft sage, apart from the mixer's blue. */
export const BASE_STATION_BODY = 0x8fb8a4

/**
 * The base station (8.2): a cabinet the mixer's height, the can standing on its top in front of a
 * raised shelf along its back (`BASE_RACK`) that holds the water tank, the resin canister and the
 * powder hopper (drawn with their levels by `supplyArt.ts`). On its front, a drip tray under the
 * can and a little scoop hanging on a hook, for the powder.
 */
function drawBaseStation(g: Graphics, w: number, h: number, facing: Direction): void {
  const alongU = !(facing === 'east' || facing === 'west')
  const length = alongU ? w : h
  const depth = alongU ? h : w
  const box = (a0: number, a1: number, c0: number, c1: number) =>
    alongU ? { u0: a0, u1: a1, v0: c0, v1: c1 } : { u0: c0, u1: c1, v0: a0, v1: a1 }
  const front = (a0: number, a1: number, c: number, z0: number, z1: number) =>
    alongU ? southFace(a0, a1, c, z0, z1) : eastFace(c, a0, a1, z0, z1)
  const at = (a: number, c: number, z: number) =>
    alongU ? worldToScreen(a, c, z) : worldToScreen(c, a, z)
  const body = BASE_STATION_BODY
  const top = BASE_RACK.top
  const inA = 0.04
  const inC = 0.08
  const frontC = depth - inC
  const mid = length / 2
  shadow(g, 0, 0, w, h)
  block(g, {
    ...box(inA + 0.02, length - inA - 0.02, inC + 0.02, frontC - 0.02),
    h: 8,
    r: 0.06,
    top: shade(body, 0.5),
    side: shade(body, 0.55),
    outline: 2,
  })
  block(g, {
    ...box(inA, length - inA, inC, frontC),
    z0: 6,
    h: top - 6,
    r: 0.08,
    material: painted(body, tint(body, 0.45)),
  })
  // Two cupboard doors on the front, with round knobs.
  for (const [a0, a1] of [
    [inA + 0.1, mid - 0.03],
    [mid + 0.03, length - inA - 0.1],
  ]) {
    panel(g, front(a0, a1, frontC, 14, top - 14), shade(body, 0.12), 1.5)
  }
  for (const a of [mid - 0.08, mid + 0.08]) {
    const k = at(a, frontC, top - 26)
    g.circle(k.x, k.y, 2.6).fill(PALETTE.metal).stroke({ width: 1, color: EDGE })
  }
  // A drip tray on the top, under the can.
  const tray = alongU
    ? {
        u0: mid - 0.2,
        u1: mid + 0.2,
        v0: BASE_RACK.can * depth - 0.17,
        v1: BASE_RACK.can * depth + 0.17,
      }
    : {
        u0: BASE_RACK.can * depth - 0.17,
        u1: BASE_RACK.can * depth + 0.17,
        v0: mid - 0.2,
        v1: mid + 0.2,
      }
  g.poly(isoRoundedRect(tray.u0, tray.v0, tray.u1, tray.v1, top, 0.04))
    .fill(PALETTE.metal)
    .stroke({ width: 1.5, color: EDGE })
  g.poly(
    isoRoundedRect(tray.u0 + 0.03, tray.v0 + 0.03, tray.u1 - 0.03, tray.v1 - 0.03, top, 0.03)
  ).fill(shade(PALETTE.metal, 0.18))
  // The scoop on a hook at the near end of the front.
  const hook = at(length - inA - 0.08, frontC, top - 8)
  g.moveTo(hook.x, hook.y - 4)
    .lineTo(hook.x, hook.y + 4)
    .stroke({ width: 2, color: PALETTE.metalDark, cap: 'round' })
  g.roundRect(hook.x - 1.5, hook.y + 3, 3, 8, 1.5).fill(PALETTE.metalDark)
  g.ellipse(hook.x, hook.y + 15, 5, 4.5)
    .fill(PALETTE.metal)
    .stroke({ width: 1.5, color: EDGE })
  g.ellipse(hook.x, hook.y + 13.5, 3.2, 2).fill(0xffffff)
  // The shelf along the back: a backboard, two end brackets and the shelf board.
  const shelfFront = BASE_RACK.back + BASE_RACK.radius + 0.06
  const board = shade(body, 0.3)
  block(g, {
    ...box(inA + 0.03, length - inA - 0.03, inC + 0.01, inC + 0.06),
    z0: top,
    h: BASE_RACK.shelf + BASE_RACK.glass + BASE_RACK.cap - 4 - top,
    r: 0.02,
    material: painted(board, tint(board, 0.25)),
    outline: 2,
  })
  for (const a of [inA + 0.04, length - inA - 0.1]) {
    block(g, {
      ...box(a, a + 0.06, inC + 0.06, shelfFront - 0.03),
      z0: top,
      h: BASE_RACK.shelf - 5 - top,
      r: 0.02,
      material: MATERIALS.steel,
      outline: 1.5,
    })
  }
  block(g, {
    ...box(inA + 0.03, length - inA - 0.03, inC + 0.03, shelfFront),
    z0: BASE_RACK.shelf - 5,
    h: 5,
    r: 0.03,
    material: MATERIALS.steel,
    outline: 2,
  })
  // The containers on the shelf show their levels, so they're drawn with them (`supplyArt.ts`).
}

/**
 * One shaker on the tile at (`u`, `v`) of a station's footprint, like a little washing machine: a
 * glossy body on feet, a clamp plate on top, a chrome-ringed porthole on the front and a control
 * strip with a dial and lights.
 */
function drawShaker(g: Graphics, u: number, v: number, body: number): void {
  shadow(g, u, v, u + 1, v + 1)
  const height = ART_HEIGHTS.shaker
  for (const [fu, fv] of [
    [0.16, 0.84],
    [0.84, 0.84],
    [0.84, 0.16],
  ]) {
    const f = worldToScreen(u + fu, v + fv, 0)
    g.roundRect(f.x - 4, f.y - 5, 8, 6, 2).fill(PALETTE.metalDark)
  }
  block(g, {
    u0: u + 0.08,
    v0: v + 0.08,
    u1: u + 0.92,
    v1: v + 0.92,
    z0: 4,
    h: height - 4,
    r: 0.12,
    material: painted(body, tint(body, 0.4)),
  })
  // The control strip across the top of the front.
  g.poly(southFace(u + 0.16, u + 0.84, v + 0.92, height - 14, height - 4)).fill(shade(body, 0.35))
  const dial = worldToScreen(u + 0.3, v + 0.92, height - 9)
  g.circle(dial.x, dial.y, 4).fill(PALETTE.cream).stroke({ width: 1, color: EDGE })
  for (const [a, color] of [
    [0.62, PALETTE.plant],
    [0.72, PALETTE.doorLock],
  ] as const) {
    const l = worldToScreen(u + a, v + 0.92, height - 9)
    g.circle(l.x, l.y, 2.2).fill(color)
  }
  block(g, {
    u0: u + 0.26,
    v0: v + 0.26,
    u1: u + 0.74,
    v1: v + 0.74,
    z0: height,
    h: ART_HEIGHTS.shakerClamp - height,
    material: MATERIALS.steel,
    outline: 2,
  })
  // Porthole: chrome ring, dark glass with a swirl of paint, and a shine.
  const win = worldToScreen(u + 0.5, v + 0.92, 26)
  g.ellipse(win.x, win.y, 22, 17).fill(PALETTE.metal).stroke({ width: 1.5, color: EDGE })
  g.ellipse(win.x, win.y, 17, 13).fill(0x2c3644).stroke({ width: 1.5, color: PALETTE.metalDark })
  g.moveTo(win.x - 10, win.y + 3)
    .quadraticCurveTo(win.x, win.y - 9, win.x + 10, win.y + 2)
    .stroke({ width: 3, color: PALETTE.pigments[1], alpha: 0.5, cap: 'round' })
  g.ellipse(win.x - 6, win.y - 5, 6, 3).fill({ color: 0xffffff, alpha: 0.55 })
  // A side dial for the timer.
  const timer = worldToScreen(u + 0.92, v + 0.5, 34)
  g.circle(timer.x, timer.y, 6).fill(PALETTE.cream).stroke({ width: 1.5, color: EDGE })
  g.moveTo(timer.x, timer.y)
    .lineTo(timer.x + 3, timer.y - 3)
    .stroke({ width: 1.5, color: EDGE })
}

/** A lightning bolt on a machine's face at (`u`, `v`, `z`) (the express shaker). */
function bolt(g: Graphics, u: number, v: number, z: number): void {
  boltAt(g, worldToScreen(u, v, z))
}

/** A lightning bolt centred on a point of the image (the advanced mixer's end). */
function boltAt(g: Graphics, p: { x: number; y: number }): void {
  g.poly([
    p.x - 3,
    p.y - 12,
    p.x + 5,
    p.y - 12,
    p.x + 1,
    p.y - 3,
    p.x + 6,
    p.y - 3,
    p.x - 4,
    p.y + 12,
    p.x - 1,
    p.y + 1,
    p.x - 6,
    p.y + 1,
  ])
    .fill(PALETTE.doorLock)
    .stroke({ width: 1.5, color: EDGE, join: 'round' })
}

/** The lid station's bench with its stack of lids (and, for the manual one, a mallet). */
function drawLidBench(g: Graphics, material: Material, mallet: boolean): void {
  shadow(g, 0, 0, 1, 1)
  block(g, { u0: 0.06, v0: 0.12, u1: 0.94, v1: 0.88, h: 40, r: 0.06, material })
  for (const z of [40, 45, 50]) {
    cylinder(g, {
      u: 0.34,
      v: 0.42,
      r: 0.17,
      z0: z,
      h: 4,
      body: PALETTE.metal,
      top: tint(PALETTE.metal, 0.3),
    })
  }
  if (!mallet) return
  block(g, {
    u0: 0.5,
    v0: 0.58,
    u1: 0.86,
    v1: 0.66,
    z0: 40,
    h: 5,
    r: 0.03,
    material: MATERIALS.wood,
    outline: 2,
  })
  block(g, {
    u0: 0.76,
    v0: 0.48,
    u1: 0.9,
    v1: 0.76,
    z0: 40,
    h: 12,
    r: 0.04,
    material: MATERIALS.steel,
    outline: 2,
  })
}

/** A double-sided retail shelf unit. */
function gondola(g: Graphics, w: number, h: number): void {
  shadow(g, 0, 0, w, h)
  block(g, {
    u0: 0.12,
    v0: 0.04,
    u1: w - 0.12,
    v1: h - 0.04,
    h: 74,
    r: 0.06,
    material: MATERIALS.woodMarble,
  })
}
