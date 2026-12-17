import { CylinderGeometry, Group, TorusGeometry } from 'three'
import { CONFIG, type Station } from '@/src/sim'
import { BRANDS } from '../storeDecor'
import {
  ART_HEIGHTS,
  BASE_RACK,
  CARTRIDGE_RACK,
  MIXER_FRONT,
  MIXER_RACK,
  WAREHOUSE_SHELF,
} from '../artHeights'
import { stationLook, type StationLook } from '../looks'
import { PALETTE, shade, tint } from '../palette'
import { REGISTER_MONITOR, registerLayout } from '../registerArt'
import { shelfParts } from '../shelfArt'
import { Builder, type Box, type Look } from './builder'
import { roundedShape } from './building'
import { AUTO_HAMMER } from './hammer'
import type { Materials } from './materials'
import type { Pictures } from './pictures'

/*
 * The stations in 3D: counters, the register,
 * shelves, supplies, mixers, the base station, shakers and lid stations. Each is built from its
 * north corner at (0, 0); what stands on it follows the stock (`stock.ts`).
 */

const COUNTER = ART_HEIGHTS.counter
const STEEL: Look = { color: PALETTE.metal, finish: 'metal' }
const DARK_STEEL: Look = { color: PALETTE.metalDark, finish: 'metal' }
const WOOD: Look = { color: PALETTE.wood, finish: 'wood' }
const PALE_WOOD: Look = { color: PALETTE.woodLight, finish: 'wood' }
const MARBLE: Look = { color: PALETTE.counterTop, finish: 'marble' }

interface Plan {
  b: Builder
  w: number
  h: number
  station: Readonly<Station>
  /** For labels, which can't be merged. */
  extras: Group
  pictures: Pictures
}

const gloss = (color: number): Look => ({ color, finish: 'gloss' })
const satin = (color: number): Look => ({ color, finish: 'satin' })

/**
 * A long machine's own directions: `a` along it and `c` across from its back as seen (the north
 * edge, or the west edge for one lying along v).
 */
function lengthwise(alongU: boolean) {
  return (a0: number, a1: number, c0: number, c1: number) =>
    alongU ? { u0: a0, u1: a1, v0: c0, v1: c1 } : { u0: c0, u1: c1, v0: a0, v1: a1 }
}

/** A knob or light `out` of a front face: a short round peg lying along v (or u). */
function knob(
  b: Builder,
  alongU: boolean,
  a: number,
  c: number,
  z: number,
  r: number,
  look: Look
): void {
  const peg = new CylinderGeometry(r, r, 0.05, 20)
  if (alongU) b.at(peg.rotateX(Math.PI / 2), a, c, z, look)
  else b.at(peg.rotateZ(Math.PI / 2), c, a, z, look)
}

/** Green beadboard under a stone (or wooden) top. */
function counter(b: Builder, w: number, h: number, top: Look = MARBLE): void {
  const body = { u0: 0.05, v0: 0.1, u1: w - 0.05, v1: h - 0.1 }
  const green = satin(PALETTE.counterBody)
  b.box(
    { ...body, u0: 0.09, u1: w - 0.09, v0: 0.14, v1: h - 0.14, h: 6, r: 0 },
    {
      color: shade(PALETTE.counterBody, 0.65),
    }
  )
  b.box({ ...body, z0: 5, h: COUNTER - 10, r: 0 }, { color: shade(PALETTE.counterBody, 0.4) })
  const beads = (length: number, place: (a0: number, a1: number) => Omit<Box, 'h'>) => {
    const count = Math.round(length / 0.11)
    for (let i = 0; i < count; i++) {
      const [a0, a1] = [(i * length) / count, ((i + 1) * length) / count]
      b.box({ ...place(a0 + 0.006, a1 - 0.006), z0: 5, h: COUNTER - 10, r: 0.012 }, green)
    }
  }
  const { u0, v0, u1, v1 } = body
  beads(u1 - u0, (a0, a1) => ({ u0: u0 + a0, u1: u0 + a1, v0: v1 - 0.01, v1: v1 + 0.018 }))
  beads(u1 - u0, (a0, a1) => ({ u0: u0 + a0, u1: u0 + a1, v0: v0 - 0.018, v1: v0 + 0.01 }))
  beads(v1 - v0, (a0, a1) => ({ v0: v0 + a0, v1: v0 + a1, u0: u1 - 0.01, u1: u1 + 0.018 }))
  b.box({ u0: 0, v0: 0.04, u1: w, v1: h - 0.04, z0: COUNTER - 6, h: 6, r: 0.03 }, top)
}

/** A thin flat shape lying on a surface at `z`. */
function inlay(
  b: Builder,
  [u0, v0, u1, v1]: readonly [number, number, number, number],
  z: number,
  r: number,
  look: Look,
  line = 0
): void {
  b.at(roundedShape(u0, v0, u1, v1, r, line), 0, 0, z + 0.4, look)
}

function shaker(b: Builder, u: number, v: number, color: number): void {
  const top = ART_HEIGHTS.shaker
  for (const [fu, fv] of [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.2, 0.8],
    [0.8, 0.8],
  ]) {
    b.tube({ u: u + fu, v: v + fv, r: 0.05, h: 6, sides: 12 }, { color: PALETTE.ink })
  }
  const box = { u0: u + 0.08, u1: u + 0.92, v0: v + 0.08, v1: v + 0.92 }
  b.box({ ...box, z0: 4, h: top - 4, r: 0.07 }, gloss(color))
  // The control strip: a knob and two buttons. (No lights: the dial on top has the only ones.)
  b.box(
    { u0: u + 0.16, u1: u + 0.84, v0: v + 0.9, v1: v + 0.935, z0: top - 15, h: 10 },
    {
      color: shade(color, 0.45),
      finish: 'satin',
    }
  )
  knob(b, true, u + 0.28, v + 0.94, top - 10, 0.045, satin(PALETTE.cream))
  knob(b, true, u + 0.62, v + 0.93, top - 10, 0.025, satin(shade(color, 0.2)))
  knob(b, true, u + 0.73, v + 0.93, top - 10, 0.025, satin(shade(color, 0.2)))
  // The porthole: a chrome ring round dark glass, with a curl of paint inside.
  const ring = new TorusGeometry(0.2, 0.035, 12, 36)
  b.at(ring, u + 0.5, v + 0.925, 25, STEEL)
  const glass = new CylinderGeometry(0.19, 0.19, 0.03, 32).rotateX(Math.PI / 2)
  b.at(glass, u + 0.5, v + 0.925, 25, gloss(0x24303f))
  const curl = new TorusGeometry(0.1, 0.018, 8, 20, Math.PI * 1.1).rotateZ(0.3)
  b.at(curl, u + 0.5, v + 0.94, 23, gloss(PALETTE.pigments[1]))
  // The clamp plate on top.
  const clamp = ART_HEIGHTS.shakerClamp
  b.box({ u0: u + 0.28, u1: u + 0.72, v0: v + 0.28, v1: v + 0.72, z0: top, h: clamp - top }, STEEL)
}

/** A long glossy cabinet with a canister rack along its back. */
function mixer(plan: Plan, color: number, advanced: boolean): void {
  const { b, w, h } = plan
  const alongU = w >= h
  const [length, depth] = alongU ? [w, h] : [h, w]
  const box = lengthwise(alongU)
  const top = ART_HEIGHTS.mixer
  const [inA, inC] = [MIXER_FRONT.end, MIXER_FRONT.front]
  const front = depth - inC
  const middle = length / 2
  const { alcove, panel, plinth } = MIXER_FRONT
  b.box(
    { ...box(inA + 0.05, length - inA - 0.05, inC + 0.05, front - 0.05), h: plinth, r: 0 },
    {
      color: shade(color, 0.65),
    }
  )
  b.box({ ...box(inA, length - inA, inC, front), z0: 7, h: top - 7, r: 0.07 }, gloss(color))
  // A worktop in pale steel, with a drip tray under the can.
  b.box(
    { ...box(inA + 0.05, length - inA - 0.05, inC + 0.05, front - 0.05), z0: top - 1, h: 2 },
    {
      color: tint(color, 0.35),
      finish: 'satin',
    }
  )
  // The dispensing alcove: a dark recess with a nozzle over a steel shelf.
  b.box(
    {
      ...box(middle - alcove.half, middle + alcove.half, front - 0.02, front + 0.012),
      z0: alcove.z0,
      h: alcove.z1 - alcove.z0,
    },
    {
      color: shade(color, 0.7),
      finish: 'satin',
    }
  )
  b.box({ ...box(middle - 0.17, middle + 0.17, front, front + 0.06), z0: 14, h: 4 }, STEEL)
  b.box({ ...box(middle - 0.045, middle + 0.045, front, front + 0.05), z0: 37, h: 9 }, STEEL)
  // The control panel: a glowing readout of tint bars, and two knobs.
  const [p0, p1] = [middle + panel.from, length - inA - panel.end]
  b.box(
    { ...box(p0, p1, front - 0.02, front + 0.02), z0: panel.z0, h: panel.z1 - panel.z0 },
    satin(shade(color, 0.5))
  )
  const [s0, s1] = [p0 + 0.04, p0 + (p1 - p0) * 0.62]
  b.box(
    { ...box(s0, s1, front, front + 0.03), z0: 34, h: 17, r: 0 },
    {
      color: shade(PALETTE.screen, 0.15),
      finish: 'glow',
    }
  )
  ;[PALETTE.pigments[0], PALETTE.pigments[2], PALETTE.pigments[1]].forEach((bar, i) => {
    const a = s0 + 0.04 + (i * (s1 - s0 - 0.05)) / 3
    b.box(
      { ...box(a, a + 0.05, front + 0.02, front + 0.036), z0: 36, h: [8, 12, 6][i], r: 0 },
      {
        color: bar,
        finish: 'glow',
      }
    )
  })
  const end = p1 - 0.08
  knob(b, alongU, end, front + 0.02, 48, 0.035, gloss(PALETTE.doorLock))
  knob(b, alongU, end, front + 0.02, 37, 0.035, gloss(PALETTE.focusWarning))
  // Vents.
  const { vents } = MIXER_FRONT
  for (let i = 0; i < vents.count; i++) {
    b.box(
      {
        ...box(inA + vents.from, middle - vents.to, front, front + 0.008),
        z0: vents.z0 + i * vents.step,
        h: vents.h,
        r: 0,
      },
      {
        color: shade(color, 0.6),
      }
    )
  }
  if (advanced) {
    b.box(
      { ...box(length - inA - 0.01, length - inA + 0.03, 0.4, 0.6), z0: 22, h: 24 },
      {
        color: PALETTE.doorLock,
        finish: 'glow',
      }
    )
  }
  rack(plan, box, { length, inset: inA + 0.04, wall: inC, color, ...MIXER_RACK, top })
}

/** A backboard and a raised steel shelf along the back of a cabinet, for its containers. */
function rack(
  { b }: Plan,
  box: ReturnType<typeof lengthwise>,
  r: {
    length: number
    inset: number
    wall: number
    back: number
    color: number
    top: number
    shelf: number
    glass: number
    cap: number
    radius: number
  }
): void {
  const front = r.back + r.radius + 0.09
  const [a0, a1] = [r.inset, r.length - r.inset]
  b.box(
    { ...box(a0, a1, r.wall + 0.01, r.wall + 0.05), z0: r.top, h: r.shelf + r.glass - r.top + 6 },
    satin(shade(r.color, 0.35))
  )
  for (const a of [a0 + 0.02, a1 - 0.08]) {
    b.box(
      { ...box(a, a + 0.06, r.wall + 0.05, front - 0.04), z0: r.top, h: r.shelf - r.top - 4 },
      STEEL
    )
  }
  b.box({ ...box(a0, a1, r.wall + 0.03, front), z0: r.shelf - 5, h: 5 }, STEEL)
}

function baseStation(plan: Plan): void {
  const { b, w, h, station } = plan
  const alongU = !(station.facing === 'east' || station.facing === 'west')
  const [length, depth] = alongU ? [w, h] : [h, w]
  const box = lengthwise(alongU)
  const color = PALETTE.baseStationBody
  const { top } = BASE_RACK
  const [inA, inC] = [0.04, 0.08]
  const front = depth - inC
  const middle = length / 2
  b.box(
    { ...box(inA + 0.05, length - inA - 0.05, inC + 0.05, front - 0.05), h: 9, r: 0 },
    {
      color: shade(color, 0.65),
    }
  )
  b.box({ ...box(inA, length - inA, inC, front), z0: 7, h: top - 7, r: 0.05 }, satin(color))
  for (const [a0, a1, k] of [
    [inA + 0.06, middle - 0.02, middle - 0.08],
    [middle + 0.02, length - inA - 0.06, middle + 0.08],
  ]) {
    b.box(
      { ...box(a0, a1, front - 0.02, front + 0.018), z0: 13, h: top - 21 },
      satin(tint(color, 0.12))
    )
    knob(b, alongU, k, front + 0.03, top - 22, 0.024, STEEL)
  }
  const can = BASE_RACK.can * depth
  b.box({ ...box(middle - 0.2, middle + 0.2, can - 0.17, can + 0.17), z0: top - 1, h: 2.5 }, STEEL)
  rack(plan, box, { length, inset: inA + 0.03, wall: inC, color, ...BASE_RACK })
}

/** The bench a can gets its lid on. Its hammer is put on it apart, since it moves (`hammer.ts`). */
function lidBench(b: Builder, top: Look): void {
  b.box({ u0: 0.1, v0: 0.16, u1: 0.9, v1: 0.84, h: 34, r: 0.02 }, top)
  b.box(
    { u0: 0.06, v0: 0.12, u1: 0.94, v1: 0.88, z0: 34, h: 6, r: 0.03 },
    {
      ...top,
      color: tint(top.color, 0.12),
    }
  )
  for (const z0 of [40, 45, 50]) {
    b.tube({ u: 0.36, v: 0.44, r: 0.16, z0, h: 3.6 }, STEEL)
    b.ring(0.36, 0.44, z0 + 3, 0.155, 0.012, STEEL)
  }
}

/** A row of upright things along a retail shelf's front. */
function aisle(plan: Plan): {
  length: number
  face: (a0: number, a1: number, out0: number, out1: number) => Omit<Box, 'h' | 'z0'>
} {
  const { b, w, h, station } = plan
  b.box({ u0: 0.12, v0: 0.06, u1: w - 0.12, v1: h - 0.06, h: 70, r: 0.02 }, WOOD)
  b.box({ u0: 0.07, v0: 0.01, u1: w - 0.07, v1: h - 0.01, z0: 69, h: 6, r: 0.025 }, MARBLE)
  const sideways = station.facing === 'east' || station.facing === 'west'
  const [from, at] = sideways ? [0.06, w - 0.12] : [0.12, h - 0.06]
  return {
    length: (sideways ? h : w) - 2 * from,
    face: (a0, a1, out0, out1) =>
      sideways
        ? { u0: at + out0, u1: at + out1, v0: from + a0, v1: from + a1 }
        : { u0: from + a0, u1: from + a1, v0: at + out0, v1: at + out1 },
  }
}

function frame(b: Builder, w: number, h: number, station: Readonly<Station>, tall: boolean): void {
  for (const part of shelfParts(w, h, station.facing, tall)) {
    const board = part.u1 - part.u0 > 0.2
    b.box({ ...part, r: 0.014 }, board ? { ...WOOD, color: tint(PALETTE.wood, 0.1) } : WOOD)
  }
}

/** A metal shelf: boards, and posts at its corners. */
function metalShelf(
  b: Builder,
  w: number,
  h: number,
  inV: number,
  boards: readonly number[],
  thick: number,
  post: number
): void {
  for (const z0 of boards) {
    b.box({ u0: 0.05, v0: inV, u1: w - 0.05, v1: h - inV, z0, h: thick, r: 0.01 }, STEEL)
  }
  for (const u of [0.04, w - 0.1]) {
    for (const v of [inV - 0.01, h - inV - 0.05]) {
      b.box({ u0: u, v0: v, u1: u + 0.06, v1: v + 0.06, h: post, r: 0.008 }, DARK_STEEL)
    }
  }
}

const STATIONS: Record<StationLook, (plan: Plan) => void> = {
  counter({ b, w, h }) {
    counter(b, w, h)
    // A little plant, and a fan of colour cards.
    b.tube({ u: w - 0.45, v: h / 2, r: 0.1, rTop: 0.13, z0: COUNTER, h: 14 }, satin(PALETTE.orange))
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4
      const out = 0.05 + (i % 3) * 0.035
      b.ball(
        w - 0.45 + Math.cos(a) * out,
        h / 2 + Math.sin(a) * out,
        COUNTER + 18 + (i % 4) * 4,
        0.075,
        {
          color: i % 2 ? PALETTE.plant : shade(PALETTE.plant, 0.15),
        }
      )
    }
    PALETTE.pigments.slice(0, 6).forEach((color, i) => {
      const card = new CylinderGeometry(0.3, 0.3, 0.012, 4, 1, false, (i - 3) * 0.3 + 0.5, 0.26)
      b.at(card, 0.6, h / 2 - 0.12, COUNTER + 1 + i * 0.5, satin(tint(color, 0.2)))
    })
  },
  frontCounter({ b, w, h }) {
    counter(b, w, h)
    for (let i = 0; i < w; i++) {
      inlay(
        b,
        [i + 0.18, 0.24, i + 0.82, h - 0.24],
        COUNTER,
        0.1,
        satin(PALETTE.customerFloorLine),
        0.025
      )
    }
  },
  pickupArea({ b, w, h }) {
    counter(b, w, h)
    inlay(b, [0.15, 0.2, w - 0.15, h - 0.2], COUNTER, 0.08, satin(PALETTE.teal))
    inlay(b, [0.18, 0.23, w - 0.18, h - 0.23], COUNTER + 0.3, 0.06, satin(tint(PALETTE.teal, 0.55)))
    // A service bell.
    const [u, v] = [w - 0.28, h - 0.3]
    b.tube({ u, v, r: 0.09, z0: COUNTER, h: 3 }, DARK_STEEL)
    b.lathe(
      u,
      v,
      [
        [0.08, COUNTER + 3],
        [0.075, COUNTER + 6],
        [0.045, COUNTER + 9.5],
        [0, COUNTER + 10.5],
      ],
      { color: PALETTE.doorLock, finish: 'metal' }
    )
    b.ball(u, v, COUNTER + 11.5, 0.016, DARK_STEEL)
  },
  register({ b, w, h, station }) {
    counter(b, w, h)
    const { body, monitor, keys, operatorSide } = registerLayout(station.facing)
    b.box({ ...body, z0: COUNTER, h: 14, r: 0.03 }, STEEL)
    for (const key of keys) {
      b.box(
        {
          u0: key.u - 0.04,
          u1: key.u + 0.04,
          v0: key.v - 0.03,
          v1: key.v + 0.03,
          z0: COUNTER + 14,
          h: 3,
        },
        satin(PALETTE.cream)
      )
    }
    // The monitor leans back from the cashier; customers see the price on its back.
    const z0 = COUNTER + 14
    const charcoal = satin(0x3b404b)
    b.box({ ...monitor, z0, h: REGISTER_MONITOR.high, r: 0.02 }, charcoal)
    const toNorth = operatorSide === 'north'
    const upright = toNorth || operatorSide === 'south'
    const panel = (side: 1 | -1, inset: number, from: number, tall: number, look: Look) => {
      const [m0, m1] = upright ? [monitor.v0, monitor.v1] : [monitor.u0, monitor.u1]
      const at = side < 0 ? m0 : m1
      const [c0, c1] = [at - 0.012, at + 0.012]
      const box = upright
        ? { u0: monitor.u0 + inset, u1: monitor.u1 - inset, v0: c0, v1: c1 }
        : { v0: monitor.v0 + inset, v1: monitor.v1 - inset, u0: c0, u1: c1 }
      b.box({ ...box, z0: z0 + from, h: tall, r: 0 }, look)
    }
    const cashier = toNorth || operatorSide === 'west' ? -1 : 1
    panel(cashier, 0.04, 4, 15, { color: PALETTE.screen, finish: 'glow' })
    panel(cashier === 1 ? -1 : 1, 0.1, 7, 9, { color: 0xf2b33d, finish: 'glow' })
  },
  shelf({ b, w, h, station }) {
    if (station.facing === 'north') counter(b, w, h, PALE_WOOD)
    else frame(b, w, h, station, false)
  },
  tallShelf({ b, w, h, station }) {
    if (station.facing === 'north') counter(b, w, h, PALE_WOOD)
    else frame(b, w, h, station, true)
  },
  worktable({ b, w, h }) {
    for (const u of [0.08, w - 0.18]) {
      for (const v of [0.1, h - 0.2]) {
        b.box({ u0: u, v0: v, u1: u + 0.1, v1: v + 0.1, h: COUNTER - 7 }, WOOD)
      }
    }
    b.box({ u0: 0.04, v0: 0.06, u1: w - 0.04, v1: h - 0.06, z0: COUNTER - 8, h: 8 }, PALE_WOOD)
    for (const [u, v, r, color] of [
      [w * 0.3, h * 0.7, 0.1, PALETTE.orange],
      [w * 0.72, h * 0.35, 0.07, PALETTE.pigments[1]],
      [w * 0.55, h * 0.6, 0.05, PALETTE.pigments[0]],
    ]) {
      b.tube({ u, v, r, z0: COUNTER - 0.5, h: 1 }, gloss(color))
    }
  },
  canSupply({ b, extras, pictures }) {
    const h = ART_HEIGHTS.supplyCrate
    b.box(
      { u0: 0.11, v0: 0.11, u1: 0.89, v1: 0.89, h: h - 1, r: 0 },
      {
        color: shade(PALETTE.wood, 0.35),
      }
    )
    for (let i = 0; i < 3; i++) {
      const z0 = 1 + i * 10
      b.box({ u0: 0.08, v0: 0.08, u1: 0.92, v1: 0.92, z0, h: 8.5, r: 0.012 }, PALE_WOOD)
    }
    for (const u of [0.06, 0.86]) {
      for (const v of [0.06, 0.86]) {
        b.box({ u0: u, v0: v, u1: u + 0.08, v1: v + 0.08, h: h + 1, r: 0.01 }, WOOD)
      }
    }
    pictures.brand(extras, BRANDS.cans, true, { u: 0.5, v: 0.92, z: h / 2, width: 0.6 })
  },
  baseStation,
  mixer: (plan) => mixer(plan, PALETTE.mixerBody, false),
  advancedMixer: (plan) => mixer(plan, PALETTE.advancedMixerBody, true),
  lidStation: ({ b }) => lidBench(b, PALE_WOOD),
  autoLidHammer({ b }) {
    lidBench(b, STEEL)
    // The column its hammer swings from.
    const red = gloss(PALETTE.shakerBody)
    const { u, v, z } = AUTO_HAMMER
    b.box({ u0: u - 0.1, v0: v - 0.1, u1: u + 0.1, v1: v + 0.1, z0: 38, h: z - 12 - 38 }, red)
    for (const side of [-1, 1]) {
      // A cheek either side of the handle, across the way it points.
      const [du, dv] = [side * AUTO_HAMMER.across.u * 0.06, side * AUTO_HAMMER.across.v * 0.06]
      b.rod([u + du, v + dv, z - 14], [u + du, v + dv, z + 3], 0.032, red)
    }
    b.rod(
      [u - AUTO_HAMMER.across.u * 0.1, v - AUTO_HAMMER.across.v * 0.1, z],
      [u + AUTO_HAMMER.across.u * 0.1, v + AUTO_HAMMER.across.v * 0.1, z],
      0.024,
      DARK_STEEL
    )
    // (Not a light: the bulbs say when it's running.)
    knob(b, true, 0.76, 0.9, 28, 0.04, satin(PALETTE.cream))
  },
  shaker: ({ b }) => shaker(b, 0, 0, PALETTE.shakerBody),
  expressShaker({ b }) {
    shaker(b, 0, 0, PALETTE.orange)
    b.box(
      { u0: 0.91, u1: 0.945, v0: 0.42, v1: 0.58, z0: 18, h: 24 },
      {
        color: PALETTE.doorLock,
        finish: 'glow',
      }
    )
  },
  dualShaker({ b, w, h }) {
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) shaker(b, u, v, PALETTE.teal)
  },
  disposalBin({ b }) {
    b.tube({ u: 0.5, v: 0.5, r: 0.27, rTop: 0.3, h: 43 }, STEEL)
    b.ring(0.5, 0.5, 4, 0.275, 0.018, DARK_STEEL)
    b.ring(0.5, 0.5, 43, 0.305, 0.022, DARK_STEEL)
    b.ball(0.5, 0.5, 44, 0.3, STEEL, 0.28)
    b.box({ u0: 0.42, u1: 0.58, v0: 0.74, v1: 0.88, z0: 3, h: 4 }, DARK_STEEL)
  },
  brushAisle(plan) {
    const { length, face } = aisle(plan)
    for (const [row, z0] of [10, 39].entries()) {
      const count = Math.round(length / 0.155)
      for (let i = 0; i < count; i++) {
        const a = ((i + 0.5) * length) / count
        plan.b.box({ ...face(a - 0.018, a + 0.018, 0, 0.035), z0, h: 10 }, PALE_WOOD)
        plan.b.box({ ...face(a - 0.04, a + 0.04, 0, 0.045), z0: z0 + 10, h: 4 }, STEEL)
        plan.b.box(
          { ...face(a - 0.042, a + 0.042, 0, 0.04), z0: z0 + 14, h: 9 },
          {
            color: PALETTE.pigments[(i + row * 3) % PALETTE.pigments.length],
          }
        )
      }
    }
  },
  sampleAisle(plan) {
    const { length, face } = aisle(plan)
    const colors = [...PALETTE.pigments.map((c) => tint(c, 0.45)), ...PALETTE.pigments]
    const count = Math.round(length / 0.165)
    let n = 0
    for (const z0 of [6, 28, 50]) {
      plan.b.box({ ...face(0, length, 0, 0.07), z0: z0 - 2, h: 2, r: 0 }, WOOD)
      for (let i = 0; i < count; i++) {
        const [a0, a1] = [(i * length) / count + 0.014, ((i + 1) * length) / count - 0.014]
        plan.b.box(
          { ...face(a0, a1, 0, 0.03), z0, h: 17, r: 0.01 },
          satin(colors[n++ % colors.length])
        )
      }
    }
  },
  supplyRack({ b, w, h }) {
    metalShelf(b, w, h, 0.13, [4, 46, 86], 5, 94)
    const along = Math.max(w, h)
    for (const [row, z0] of [9, 51].entries()) {
      for (let i = 0; i < along * 2; i++) {
        const t = (i + 0.5) / 2
        const [u, v] = w >= h ? [t, h / 2] : [w / 2, t]
        const { swatch } = CONFIG.ingredients[(i + row * 2) % CONFIG.ingredients.length]
        b.tube({ u, v, r: 0.14, z0, h: 24 }, gloss(PALETTE.can))
        b.tube({ u, v, r: 0.145, z0: z0 + 7, h: 10 }, gloss(swatch))
        b.tube({ u, v, r: 0.1, z0: z0 + 24, h: 4 }, STEEL)
      }
    }
  },
  canCases: ({ b, w, h }) =>
    metalShelf(b, w, h, 0.12, WAREHOUSE_SHELF.boards, WAREHOUSE_SHELF.board, WAREHOUSE_SHELF.post),
  baseShelf: ({ b, w, h }) =>
    metalShelf(b, w, h, 0.12, WAREHOUSE_SHELF.boards, WAREHOUSE_SHELF.board, WAREHOUSE_SHELF.post),
  cartridgeRack: ({ b, w, h }) =>
    metalShelf(b, w, h, 0.2, CARTRIDGE_RACK.boards, CARTRIDGE_RACK.board, CARTRIDGE_RACK.post),
  bulkStorage({ b, w, h, extras, pictures }) {
    for (let u = 0; u < w; u++) {
      for (let v = 0; v < h; v++) {
        for (let i = 0; i < 5; i++) {
          const v0 = v + 0.06 + i * 0.185
          b.box({ u0: u + 0.04, u1: u + 0.96, v0, v1: v0 + 0.14, z0: 5, h: 3 }, WOOD)
        }
        for (const u0 of [0.06, 0.44, 0.82]) {
          b.box({ u0: u + u0, u1: u + u0 + 0.12, v0: v + 0.06, v1: v + 0.94, h: 5 }, WOOD)
        }
        const levels = (u + v) % 2 === 0 ? 3 : 2
        for (let level = 0; level < levels; level++) {
          const z0 = 8 + level * 26
          const card = { color: shade(0xc99a66, level * 0.04) }
          b.box({ u0: u + 0.1, u1: u + 0.9, v0: v + 0.12, v1: v + 0.88, z0, h: 25, r: 0.02 }, card)
          b.box(
            { u0: u + 0.46, u1: u + 0.54, v0: v + 0.117, v1: v + 0.883, z0, h: 25.3, r: 0 },
            {
              color: tint(0xc99a66, 0.35),
            }
          )
        }
        if (v === h - 1) {
          const brand = BRANDS.cartons[u % BRANDS.cartons.length]
          pictures.brand(extras, brand, true, { u: u + 0.5, v: v + 0.885, z: 21, width: 0.6 })
        }
      }
    }
  },
}

/** Builds a station, standing at its place in the store. */
export function createStation(
  station: Readonly<Station>,
  materials: Materials,
  pictures: Pictures
): Group {
  const b = new Builder()
  const extras = new Group()
  const { width: w, height: h } = station
  STATIONS[stationLook(station)]({ b, w, h, station, extras, pictures })
  const group = b.build(materials)
  group.add(extras)
  group.position.set(station.x, 0, station.y)
  return group
}
