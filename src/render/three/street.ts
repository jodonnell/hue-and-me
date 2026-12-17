import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector4,
  type BufferGeometry,
} from 'three'
import type { StoreLayout } from '@/src/sim'
import { PALETTE } from '../palette'
import { entranceDoorways } from '../storeDecor'
import { Builder, removeObject } from './builder'
import type { Materials } from './materials'
import { BEYOND } from './neighbourhood'
import type { Season } from './seasons'
import { createShopfronts, type ShopfrontsInput } from './shopfronts'
import { rise } from './space'
import { GROUND_DEPTH, STREET, type StreetLight } from './surroundings'
import { createTrees } from './trees'

/*
 * The street in front of the store: lamps that come on at dusk and cars going by, whose headlights
 * sweep over the ground and in through the doors, and across it trees and a row of shops
 * (`trees.ts`, `shopfronts.ts`). The pavement and road themselves are painted by the ground
 * (`surroundings.ts`), which reads where the light falls from here. All of it is dark and plain:
 * the store stays the brightest thing on screen.
 */

/** Tiles from one streetlight to the next. */
export const LAMP_EVERY = 8
const LAMP_HEIGHT = 112
/** The ground's height in the art's pixels. */
const GROUND = GROUND_DEPTH / rise(1)

const hash = (a: number, b: number) => {
  const wave = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return wave - Math.floor(wave)
}

export interface Car {
  /** Where its front bumper is along the street, and the way it's going (1 is east). */
  x: number
  ahead: 1 | -1
  look: number
}

/** Cars come from and go to `BEYOND` past the store's ends. Their speed (tiles a second), and how often. */
const SPEED = 7
const CAR_EVERY_MS = 19_000
export const CAR_LOOKS = [0x37506b, 0x6b3a35, 0x3f5a48, 0x58544e] as const

/**
 * The car in each lane (near, then far) at `nowMs`, if there's one: they keep to the same speed, at
 * most one to a lane, with gaps. `width` is the store's.
 */
export function carsAt(nowMs: number, width: number): [Car | null, Car | null] {
  const lane = (n: 0 | 1): Car | null => {
    const time = nowMs + n * CAR_EVERY_MS * 0.45
    const turn = Math.floor(time / CAR_EVERY_MS)
    if (hash(turn, n + 3) < 0.35) return null
    const late = hash(turn, n + 9) * 3000
    const gone = ((time - turn * CAR_EVERY_MS - late) / 1000) * SPEED
    const span = width + 2 * BEYOND
    if (gone < 0 || gone > span) return null
    const ahead = n === 0 ? 1 : -1
    return {
      x: ahead > 0 ? gone - BEYOND : width + BEYOND - gone,
      ahead,
      look: Math.floor(hash(turn, n + 17) * CAR_LOOKS.length),
    }
  }
  return [lane(0), lane(1)]
}

/** How dark it has to be (0..1) for the streetlights, and how much lighter before they go off. */
const COMES_ON = 0.5
const STAYS = 0.08
const WARM_MS = 1100
/** They don't all start in the same instant: the last is this much after the first. */
const STAGGER_MS = 900

export interface Streetlights {
  on: boolean
  /** When they came on. */
  sinceMs: number
}

/** The streetlights in this much `dark`. From nothing (`null`) they're as they should be already. */
export function stepStreetlights(
  now: Streetlights | null,
  dark: number,
  nowMs: number
): Streetlights {
  const on = dark > COMES_ON - (now?.on ? STAYS : 0)
  if (now?.on === on) return now
  return { on, sinceMs: now ? nowMs : -Infinity }
}

/** How bright number `i` is (0..1): two slow, dim stutters as it warms up (none if `still`). */
export function streetlightGlow(
  lights: Streetlights,
  i: number,
  nowMs: number,
  still: boolean
): number {
  if (!lights.on) return 0
  const t = (nowMs - lights.sinceMs - hash(i, 41) * STAGGER_MS) / WARM_MS
  if (still || t >= 1) return 1
  return t <= 0 ? 0 : t * (0.65 + 0.35 * Math.cos(t * Math.PI * 4))
}

/** What's across the street goes by: the season, and how far into the evening it is. */
export interface Across extends Omit<ShopfrontsInput, 'nowMs' | 'still'> {
  season: Season
}

export interface Street {
  group: Group
  /** `dark` (0..1) is how dark it is outside. */
  update(dark: number, nowMs: number, still: boolean, across: Across): void
  destroy(): void
}

function carShape(color: number): Builder {
  const b = new Builder()
  const body = { color, finish: 'gloss' } as const
  const dark = { color: 0x1a1d26, finish: 'gloss' } as const
  // Its front bumper is at the origin, pointing east.
  b.box({ u0: -2.3, v0: -0.48, u1: 0, v1: 0.48, z0: GROUND + 7, h: 19, r: 0.12 }, body)
  b.box({ u0: -1.85, v0: -0.41, u1: -0.62, v1: 0.41, z0: GROUND + 24, h: 17, r: 0.12 }, dark)
  b.box({ u0: -1.7, v0: -0.39, u1: -0.8, v1: 0.39, z0: GROUND + 38, h: 5, r: 0.06 }, body)
  for (const u of [-1.85, -0.45]) {
    for (const v of [-0.45, 0.45]) {
      const wheel = new CylinderGeometry(0.19, 0.19, 0.12, 16).rotateX(Math.PI / 2)
      b.at(wheel, u, v, GROUND + 11, { color: 0x14151a, finish: 'satin' })
    }
  }
  return b
}

export function createStreet(
  layout: StoreLayout,
  materials: Materials,
  light: StreetLight
): Street {
  const group = new Group()
  const front = layout.height
  const own: { dispose(): void }[] = []

  // Streetlights along the far pavement, where they're never in front of the store.
  const count = Math.ceil((layout.width + 2 * BEYOND) / LAMP_EVERY)
  const first = 2.5 - Math.floor(BEYOND / LAMP_EVERY) * LAMP_EVERY
  const posts = new Builder()
  const iron = { color: shadeOf(PALETTE.lampShade), finish: 'satin' } as const
  const bulbShape = new SphereGeometry(0.15, 12, 8)
  own.push(bulbShape)
  const bulbs: MeshBasicMaterial[] = []
  const bulb = (x: number, z: number, height: number, shape: BufferGeometry) => {
    const material = new MeshBasicMaterial()
    own.push(material)
    const mesh = new Mesh(shape, material)
    mesh.position.set(x, height, z)
    group.add(mesh)
    return material
  }
  for (let i = 0; i < count; i++) {
    const x = first + i * LAMP_EVERY
    const z = front + STREET.lamps
    posts.tube({ u: x, v: z, r: 0.06, rTop: 0.035, z0: GROUND, h: LAMP_HEIGHT, sides: 8 }, iron)
    posts.tube({ u: x, v: z, r: 0.12, rTop: 0.07, z0: GROUND, h: 8, sides: 8 }, iron)
    const top = GROUND + LAMP_HEIGHT
    posts.tube({ u: x, v: z, r: 0.24, rTop: 0.05, z0: top + 8, h: 9, sides: 12 }, iron)
    bulbs.push(bulb(x, z, rise(top + 3), bulbShape))
  }
  const lampPosts = posts.build(materials)
  group.add(lampPosts)
  const trees = createTrees(layout, materials)
  const shops = createShopfronts(layout, materials)
  group.add(trees.group, shops.group)
  /** Filled in each frame, so nothing is made. */
  const shopInput: ShopfrontsInput = {
    evening: 0,
    weather: 'clear',
    outside: new Color(1, 1, 1),
    seed: 0,
    day: 1,
    nowMs: 0,
    still: false,
  }

  // A car to a lane, repainted for each one that comes by.
  const lampShape = new SphereGeometry(0.085, 10, 8)
  own.push(lampShape)
  const cars = [STREET.near, STREET.far].map((lane) => {
    const root = new Group()
    root.position.z = front + lane
    root.visible = false
    const bodies = CAR_LOOKS.map((color) => carShape(color).build(materials))
    root.add(...bodies)
    const headlight = new MeshBasicMaterial()
    const tail = new MeshBasicMaterial()
    own.push(headlight, tail)
    for (const v of [-0.32, 0.32]) {
      for (const [x, material] of [
        [-0.02, headlight],
        [-2.28, tail],
      ] as const) {
        const mesh = new Mesh(lampShape, material)
        mesh.position.set(x, rise(GROUND + 18), v)
        root.add(mesh)
      }
    }
    group.add(root)
    return { root, bodies, headlight, tail, lane }
  })

  // The headlights' light through each doorway: a patch of floor, lit where a line to the lamps
  // passes between the door's posts.
  const depth = 5
  for (const door of entranceDoorways(layout)) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uCars: light.uCars,
        uDoor: { value: new Vector4(door.x, door.x + door.width, door.y + 0.5, depth) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() {
          vec4 place = modelMatrix * vec4(position, 1.0);
          vAt = place.xz;
          gl_Position = projectionMatrix * viewMatrix * place;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec4 uCars[2];
        uniform vec4 uDoor;
        varying vec2 vAt;
        void main() {
          float sum = 0.0;
          for (int i = 0; i < 2; i++) {
            vec4 car = uCars[i];
            vec2 to = car.xy - vAt;
            float at = vAt.x + to.x * (uDoor.z - vAt.y) / max(0.1, to.y);
            float soft = 0.05 + 0.07 * (uDoor.z - vAt.y);
            float through = smoothstep(uDoor.x, uDoor.x + soft, at) *
                            (1.0 - smoothstep(uDoor.y - soft, uDoor.y, at));
            // Headlights shine ahead of the car, not behind or square to its side.
            float ahead = smoothstep(0.1, 0.7, -normalize(to).x * car.z);
            sum += through * ahead * car.w / (1.0 + 0.02 * dot(to, to));
          }
          float fade = 1.0 - smoothstep(0.3, 1.0, (uDoor.z - vAt.y) / uDoor.w);
          gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * sum * fade * 0.5, 1.0);
        }
      `,
    })
    const reach = depth + 1
    const shape = new PlaneGeometry(door.width + 2 * reach, depth).rotateX(-Math.PI / 2)
    const patch = new Mesh(shape, material)
    patch.position.set(door.x + door.width / 2, 0.022, door.y + 0.5 - depth / 2)
    patch.renderOrder = 1
    group.add(patch)
    own.push(shape, material)
  }

  const warm = new Color(0xffd9a0)
  let lights: Streetlights | null = null
  return {
    group,
    update(dark, nowMs, still, across) {
      trees.setSeason(across.season)
      shopInput.evening = across.evening
      shopInput.weather = across.weather
      shopInput.outside = across.outside
      shopInput.seed = across.seed
      shopInput.day = across.day
      shopInput.nowMs = nowMs
      shopInput.still = still
      shops.update(shopInput)
      const now = (lights = stepStreetlights(lights, dark, nowMs))
      let glow = 0
      bulbs.forEach((lamp, i) => {
        const bright = streetlightGlow(now, i, nowMs, still)
        glow += bright / bulbs.length
        lamp.color.copy(warm).multiplyScalar(0.12 + 3.2 * bright)
      })
      light.uLamps.value.set(first, LAMP_EVERY, front + STREET.lamps, glow)
      const passing = still ? [null, null] : carsAt(nowMs, layout.width)
      cars.forEach(({ root, bodies, headlight, tail, lane }, i) => {
        const car = passing[i]
        root.visible = car !== null
        const beams = light.uCars.value[i]
        if (!car) return void beams.set(0, front + lane, 1, 0)
        root.position.x = car.x
        root.rotation.y = car.ahead > 0 ? 0 : Math.PI
        bodies.forEach((body, look) => (body.visible = look === car.look))
        const on = Math.min(1, Math.max(0, (dark - 0.25) * 3))
        headlight.color.setRGB(1, 0.95, 0.82).multiplyScalar(0.3 + 1.6 * on)
        tail.color.setRGB(0.9, 0.06, 0.04).multiplyScalar(0.3 + 0.9 * on)
        beams.set(car.x, front + lane, car.ahead, on)
      })
    },
    destroy() {
      group.removeFromParent()
      trees.destroy()
      shops.destroy()
      removeObject(lampPosts)
      for (const { bodies } of cars) for (const body of bodies) removeObject(body)
      for (const item of own) item.dispose()
    },
  }
}

/** Ironwork, darker than the lamps indoors. */
function shadeOf(color: number): number {
  return new Color(color).multiplyScalar(0.6).getHex()
}
