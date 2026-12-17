import {
  BoxGeometry,
  BufferAttribute,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  type Mesh,
} from 'three'
import type { StoreLayout } from '@/src/sim'
import { hash2 } from '../hash'
import { Builder, removeObject } from './builder'
import type { Materials } from './materials'
import {
  SHOP_FLOOR,
  SHOP_LOOK_COUNT,
  coverOf,
  planShops,
  windowGlow,
  windowLit,
  windowThreshold,
  type Shop,
} from './neighbourhood'
import { rise } from './space'
import { GROUND_DEPTH } from './surroundings'
import type { Weather } from './weather'

/*
 * The shops across the street (7.1 of the characters plan): a row of plain, dark buildings with
 * awnings and blank signboards (no names), whose windows light up one by one at dusk. Their side to
 * the street can't be seen from the camera, so the side it does see is the shopfront
 * (`neighbourhood.ts`). Dimmer and plainer than the store, so they never compete with it: dark
 * colours, and windows no brighter than its lamps.
 */

/** The ground's height in the art's pixels. */
const GROUND = GROUND_DEPTH / rise(1)

/**
 * Each look's walls, trim, roof, signboard and awning (two stripes). Muted, and darker than the
 * store's.
 */
const SHOP_LOOKS: readonly {
  wall: number
  trim: number
  roof: number
  sign: number
  awning: readonly [number, number]
}[] = [
  { wall: 0x513831, trim: 0x221f1d, roof: 0x4c4945, sign: 0x2e4540, awning: [0x55362e, 0x5e564b] },
  { wall: 0x39444f, trim: 0x1c1f23, roof: 0x4c4945, sign: 0x5a4430, awning: [0x30474f, 0x52564f] },
  { wall: 0x5b4e38, trim: 0x25221d, roof: 0x4c4945, sign: 0x2c3833, awning: [0x5c2f2b, 0x5c5447] },
  { wall: 0x33453a, trim: 0x191e1b, roof: 0x4c4945, sign: 0x625841, awning: [0x425038, 0x58584c] },
  { wall: 0x493844, trim: 0x1f1a1f, roof: 0x4c4945, sign: 0x454f56, awning: [0x5c4d37, 0x544d4b] },
  { wall: 0x424b53, trim: 0x1e2125, roof: 0x4c4945, sign: 0x51372d, awning: [0x324150, 0x505458] },
]
if (SHOP_LOOKS.length !== SHOP_LOOK_COUNT) throw new Error('A look for every shop')

/** The roofs' edges: paler than their roofs, still darker than the store's ledges. */
const COPING = 0x77726b

/** Glass by day, against the light outside: dark, a little blue. */
const GLASS = new Color(0.07, 0.085, 0.11)
/**
 * Windows lit at dusk (linear, so deep: they come out a warm amber, never as bright as the store):
 * warm, a cooler shop light, or a lamp upstairs.
 */
const LIT_WARM = new Color(1.0, 0.36, 0.08)
const LIT_COOL = new Color(0.4, 0.46, 0.5)
const LIT_UPSTAIRS = new Color(0.8, 0.3, 0.07)

/** How far in front of a shop's face its parts stand (tiles). */
const PLATE = 0.04
const PANE = PLATE + 0.008
const BAR = 0.025

export interface ShopfrontsInput {
  /** How far into the evening it is (`eveningOf`), and the day's weather. */
  evening: number
  weather: Weather
  /** The light on what's seen outside (`Lights.outside`), which unlit glass shows. */
  outside: Color
  seed: number
  day: number
  nowMs: number
  still: boolean
}

export interface Shopfronts {
  group: Group
  update(input: ShopfrontsInput): void
  destroy(): void
}

function shop(b: Builder, { x0, x1, north, south, height, look, awning, door, glass }: Shop): void {
  const { wall, trim, roof, sign, awning: stripes } = SHOP_LOOKS[look]
  const outdoors = (color: number) => ({ color, finish: 'outdoors' }) as const
  const top = height - 16
  b.box({ u0: x0, v0: north, u1: x1, v1: south, z0: GROUND, h: top - GROUND, r: 0 }, outdoors(wall))
  // A cornice round the top of the roof, at the shop's height.
  b.box(
    { u0: x0 - 0.04, v0: north, u1: x1 + 0.04, v1: south + 0.07, z0: top, h: 14, r: 0 },
    outdoors(roof)
  )
  b.box(
    { u0: x0 - 0.05, v0: south, u1: x1 + 0.05, v1: south + 0.08, z0: top, h: 12, r: 0 },
    outdoors(trim)
  )
  // A paler coping on it along the roof's edges the camera sees, so each shop's outline shows
  // against the dark street behind it at dusk.
  const coping = (u0: number, v0: number, u1: number, v1: number) =>
    b.box({ u0, v0, u1, v1, z0: top + 14, h: 2, r: 0 }, outdoors(COPING))
  coping(x0 - 0.05, south - 0.06, x1 + 0.05, south + 0.08)
  coping(x0 - 0.05, north, x0 + 0.03, south - 0.06)
  coping(x1 - 0.03, north, x1 + 0.05, south - 0.06)
  // The shopfront: a dark surround over the ground floor, a signboard, and frames round the glass.
  const front = (u0: number, u1: number, z0: number, z1: number, out: number, color: number) =>
    b.box({ u0, v0: south, u1, v1: south + out, z0, h: z1 - z0, r: 0 }, outdoors(color))
  front(x0 + 0.15, x1 - 0.15, GROUND, SHOP_FLOOR.sign[0], PLATE, trim)
  front(x0 + 0.22, x1 - 0.22, SHOP_FLOOR.sign[0], SHOP_FLOOR.sign[1], 0.07, sign)
  // Bars across the shop window, and a sill under it.
  for (let u = glass[0] + 0.9; u < glass[1] - 0.4; u += 0.9)
    front(u, u + BAR * 2, 26, 112, PANE + BAR, trim)
  front(glass[0] - 0.05, glass[1] + 0.05, 20, 26, PANE + 0.06, trim)
  front(door[0], door[1], GROUND, 116, PLATE + 0.004, trim)
  if (awning) {
    // Striped cloth sloping out over the window, from under the signboard.
    const out = 0.62
    const slope = Math.atan2(rise(26), out)
    const width = glass[1] - glass[0] + 0.3
    const count = Math.max(3, Math.round(width / 0.32))
    for (let k = 0; k < count; k++) {
      const u0 = glass[0] - 0.15 + (k * width) / count
      const slat = new BoxGeometry(width / count, 0.012, out / Math.cos(slope))
      b.add(
        slat,
        outdoors(stripes[k % 2]),
        new Matrix4()
          .makeTranslation(u0 + width / count / 2, rise(124 - 13), south + out / 2)
          .multiply(new Matrix4().makeRotationX(slope))
      )
    }
  }
  // Upstairs: sills under the windows.
  const count = x1 - x0 > 4.5 ? 3 : 2
  for (let k = 0; k < count; k++) {
    const middle = x0 + ((x1 - x0) * (k + 0.5)) / count
    front(middle - 0.36, middle + 0.36, SHOP_FLOOR.upstairs - 7, SHOP_FLOOR.upstairs, 0.08, trim)
  }
  // Something on the roof now and then, set back so it never stands out over the street on screen.
  const luck = hash2(x0, 21)
  if (luck < 0.45) {
    const lift = 18 + 20 * luck
    const v = Math.max(north + coverOf(lift) + 0.2, south - 0.9)
    const u = x0 + 0.6 + (x1 - x0 - 1.4) * hash2(x0, 22)
    b.box({ u0: u, v0: v, u1: u + 0.5, v1: v + 0.45, z0: top, h: 16 + lift, r: 0 }, outdoors(trim))
  }
}

export function createShopfronts(layout: StoreLayout, materials: Materials): Shopfronts {
  const group = new Group()
  const shops = planShops(layout)
  const b = new Builder()
  for (const each of shops) shop(b, each)
  const fronts = b.build(materials)
  // (Their shadows would fall where no shadow is drawn: they're past the sun's.)
  fronts.traverse((child) => {
    if ((child as Mesh).isMesh) child.castShadow = false
  })
  group.add(fronts)

  // Every window, lit or not, drawn in one go: a pane a little lighter at the top, in its own colour.
  const panes = shops.flatMap((s) => s.windows.map((w) => ({ ...w, south: s.south, look: s.look })))
  const pane = new PlaneGeometry(1, 1)
  const shadeDown = new Float32Array(pane.getAttribute('position').count * 3)
  for (let i = 0; i < shadeDown.length / 3; i++) {
    const t = pane.getAttribute('position').getY(i) + 0.5
    shadeDown.fill(0.72 + 0.28 * t, i * 3, i * 3 + 3)
  }
  pane.setAttribute('color', new BufferAttribute(shadeDown, 3))
  const glassMaterial = new MeshBasicMaterial({ vertexColors: true })
  const windows = new InstancedMesh(pane, glassMaterial, panes.length)
  const tints = new InstancedBufferAttribute(new Float32Array(panes.length * 3), 3)
  windows.instanceColor = tints
  const at = new Matrix4()
  panes.forEach((w, i) => {
    const middle = rise((w.z0 + w.z1) / 2)
    at.makeScale(w.x1 - w.x0, rise(w.z1 - w.z0), 1)
    at.setPosition((w.x0 + w.x1) / 2, middle, w.south + PANE)
    windows.setMatrixAt(i, at)
  })
  windows.frustumCulled = false
  group.add(windows)
  const lights = panes.map((w, i) =>
    w.upstairs ? LIT_UPSTAIRS : hash2(i, w.look) < 0.3 ? LIT_COOL : LIT_WARM
  )

  /** Each window's threshold (`windowThreshold`), whether it's lit, and since when (ms). */
  const thresholds = new Float32Array(panes.length)
  const lit = panes.map(() => false)
  const since = new Float64Array(panes.length).fill(-Infinity)
  /** The game and day the thresholds are for. */
  const thresholdsFor = { seed: Number.NaN, day: Number.NaN }
  let first = true
  /** Each window's colour as last sent (as `now` works it out, before it's held in 32 bits). */
  const colors = new Float64Array(panes.length * 3).fill(Number.NaN)
  let changed = false
  const dark = new Color()
  const now = new Color()
  return {
    group,
    update({ evening, weather, outside, seed, day, nowMs, still }) {
      if (seed !== thresholdsFor.seed || day !== thresholdsFor.day) {
        thresholdsFor.seed = seed
        thresholdsFor.day = day
        for (let i = 0; i < panes.length; i++) thresholds[i] = windowThreshold(i, seed, day)
      }
      dark.copy(GLASS).multiply(outside)
      for (let i = 0; i < panes.length; i++) {
        const on = windowLit(thresholds[i], evening, weather)
        if (on !== lit[i]) {
          lit[i] = on
          // (As it should be already when the street is first drawn.)
          since[i] = first ? -Infinity : nowMs
        }
        const glow = windowGlow(on, nowMs - since[i], still)
        now.copy(dark).lerp(lights[i], glow)
        // Sent to the graphics card only when one has changed.
        const k = i * 3
        if (colors[k] === now.r && colors[k + 1] === now.g && colors[k + 2] === now.b) continue
        colors[k] = now.r
        colors[k + 1] = now.g
        colors[k + 2] = now.b
        changed = true
      }
      first = false
      if (changed) {
        tints.array.set(colors)
        tints.needsUpdate = true
        changed = false
      }
    },
    destroy() {
      group.removeFromParent()
      removeObject(fronts)
      pane.dispose()
      glassMaterial.dispose()
      windows.dispose()
    },
  }
}
