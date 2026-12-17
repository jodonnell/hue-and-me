import {
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  type Scene,
} from 'three'
import {
  isAutoLid,
  type Config,
  type Station,
  type StoreLayout,
  type upgradedConfig,
} from '@/src/sim'
import { ART_HEIGHTS, LID_BOARD, SHAKER_DIAL } from '../artHeights'
import { stationLook } from '../artKeys'
import { RUN_FILL, bulbCount } from '../machineIcons'
import { slotKey, type MachineReadings } from '../machineReadings'
import { PALETTE, shade } from '../palette'
import { dialSpot } from '../scene'
import { Builder, type Look } from './builder'
import type { Materials } from './materials'
import { PITCH, TOWARDS_CAMERA, rise } from './space'

/*
 * The gauges built into the machines: a dial on a post behind each can in a shaker, and a row of
 * bulbs on a board over the lid station's. Both stand turned to the camera, so they read the same
 * whichever way the machine faces. Their frames are solid and drawn with the stations
 * (`createGaugeFrame`); all the dials' faces are one draw, and all the bulbs and lamps another.
 *
 * - Dial: a ring filling clockwise from twelve. The paint's shake is a solid band in red, a base's
 *   short mix a ring of dots in water blue. Done, the face turns green with a tick, and the lamp on
 *   top lights. The seconds left go over the face as words (`machineGauges.ts`), so they're sharp at
 *   any zoom and quality.
 * - Bulbs: one for each blow. They light in a warm yellow, and stand bigger than the dark ones.
 */

/** Standing up and turned to the camera: along the screen, up, and out towards it. */
const ACROSS_SCREEN = Math.PI / 4
/** How far the dials' faces are in front of their middles, towards the camera (tiles). */
const FACE_OUT = 0.045

const STEEL: Look = { color: PALETTE.metal, finish: 'metal' }
const DARK_STEEL: Look = { color: PALETTE.metalDark, finish: 'metal' }
const BOARD: Look = { color: 0x24303f, finish: 'satin' }

const BODY: Partial<Record<string, number>> = {
  shaker: PALETTE.shakerBody,
  expressShaker: PALETTE.orange,
  dualShaker: PALETTE.teal,
}

/** The solid parts of a station's gauges, where they stand in the store; `null` if it has none. */
export function createGaugeFrame(station: Readonly<Station>, materials: Materials): Group | null {
  if (station.type === 'shaker') {
    const group = new Group()
    for (let slot = 0; slot < station.slots; slot++) {
      const { x, y, z } = dialSpot(station, slot)
      const b = new Builder()
      const { radius: r } = SHAKER_DIAL
      b.rod([0, -0.03, ART_HEIGHTS.shaker - 2], [0, -0.03, z - 10], 0.034, STEEL)
      b.tube({ u: 0, v: -0.03, r: 0.07, z0: ART_HEIGHTS.shaker - 2, h: 5 }, DARK_STEEL)
      const lean = new Matrix4().makeRotationX(-PITCH).setPosition(0, rise(z), 0)
      const color = BODY[stationLook(station)] ?? PALETTE.shakerBody
      b.add(
        new CylinderGeometry(r + 0.02, r * 0.86, 0.07, 40).rotateX(Math.PI / 2),
        { color, finish: 'gloss' },
        lean
      )
      b.add(new TorusGeometry(r + 0.012, 0.022, 8, 44).translate(0, 0, 0.04), STEEL, lean)
      // The lamp's socket.
      b.add(
        new CylinderGeometry(0.06, 0.075, 0.05, 16).translate(0, r + 0.045, 0),
        DARK_STEEL,
        lean
      )
      const dial = b.build(materials)
      dial.position.set(x, 0, y)
      dial.rotation.y = ACROSS_SCREEN
      group.add(dial)
    }
    return group
  }
  if (station.type !== 'lidStation') return null
  const { u, v, z, height, half } = LID_BOARD
  const b = new Builder()
  for (const side of [-1, 1]) {
    const at = side * (half - 0.05)
    b.rod([at, -0.02, ART_HEIGHTS.supplyCrate + 8], [at, -0.02, z + 4], 0.02, DARK_STEEL)
  }
  const red = { color: isAutoLid(station) ? PALETTE.shakerBody : PALETTE.wood } as const
  b.box(
    { u0: -half, u1: half, v0: -0.05, v1: 0.02, z0: z, h: height, r: 0.03 },
    { ...red, finish: isAutoLid(station) ? 'gloss' : 'wood' }
  )
  b.box(
    { u0: 0.035 - half, u1: half - 0.035, v0: 0, v1: 0.03, z0: z + 3, h: height - 6, r: 0.012 },
    BOARD
  )
  const board = b.build(materials)
  board.position.set(station.x + u, 0, station.y + v)
  board.rotation.y = ACROSS_SCREEN
  return board
}

/** What a dial's face shows: matches the shader's `kind`. */
const KIND = { idle: 0, paint: 1, base: 2, done: 3 } as const
/** Dots round the dial for a base's mix. */
const DOTS = 12

const linear = (hex: number, bright = 1) => new Color(hex).multiplyScalar(bright)
const glsl = ({ r, g, b }: Color) => `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`

/** Bright enough to look lit, but under what `post.ts` blooms: only a done shaker's lamp does. */
const FACE = linear(0x1d2531)
const DONE_FACE = linear(0x3fa35b, 1.15)

function createDialMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uPulse: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aDial;
      varying vec3 vDial;
      varying vec2 vAt;
      void main() {
        vDial = aDial;
        vAt = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      // How far along, what it shows, and how bright.
      varying vec3 vDial;
      varying vec2 vAt;
      const float TURN = 6.2831853;
      float line(vec2 p, vec2 a, vec2 b) {
        vec2 along = b - a;
        return length(p - a - along * clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0));
      }
      void main() {
        float r = length(vAt);
        float soft = fwidth(r);
        float turn = fract(atan(vAt.x, vAt.y) / TURN);
        vec3 color = ${glsl(FACE)};
        if (vDial.y > 2.5) {
          color = ${glsl(DONE_FACE)} * uPulse;
          float tick = min(line(vAt, vec2(-0.45, -0.02), vec2(-0.12, -0.36)),
                           line(vAt, vec2(-0.12, -0.36), vec2(0.48, 0.36)));
          color = mix(vec3(1.25, 1.22, 1.15), color, smoothstep(0.12 - soft, 0.12 + soft, tick));
        } else if (vDial.y > 1.5) {
          float n = turn * ${DOTS.toFixed(1)};
          float at = (floor(n) + 0.5) / ${DOTS.toFixed(1)} * TURN;
          float dot_ = length(vAt - 0.78 * vec2(sin(at), cos(at)));
          float lit = clamp(vDial.x * ${DOTS.toFixed(1)} - floor(n), 0.0, 1.0);
          float size = mix(0.07, 0.14, lit);
          vec3 fill = mix(vec3(0.1, 0.14, 0.19), ${glsl(linear(RUN_FILL.base, 1.5))} * vDial.z, lit);
          color = mix(fill, color, smoothstep(size - soft, size + soft, dot_));
        } else {
          float band = smoothstep(0.64 - soft, 0.64 + soft, r) * (1.0 - smoothstep(0.93 - soft, 0.93 + soft, r));
          float edge = fwidth(vAt.x) / max(r, 0.1) / TURN;
          float lit = vDial.x <= 0.0 ? 0.0 : 1.0 - smoothstep(vDial.x - edge, vDial.x + edge, turn);
          // (Idle, the ring is only just there.)
          vec3 track = vDial.y > 0.5 ? vec3(0.085, 0.1, 0.13) : vec3(0.035, 0.044, 0.06);
          vec3 fill = mix(track, ${glsl(linear(RUN_FILL.paint, 1.7))} * vDial.z, lit);
          color = mix(color, fill, band);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

/** Little lights: their own colour, a touch darker where they curve away. */
function createBulbMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      varying vec3 vFacing;
      void main() {
        vColor = instanceColor;
        vFacing = normalMatrix * mat3(instanceMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying vec3 vFacing;
      void main() {
        gl_FragColor = vec4(vColor * mix(0.5, 1.0, abs(normalize(vFacing).z)), 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

const BULB = {
  off: linear(0x3d4756, 0.9),
  /** With a lid waiting to be hammered: they're the blows to come. */
  waiting: linear(0xc08a3c, 0.95),
  lit: linear(0xffd25e, 1.45),
} as const
const LAMP = { off: linear(shade(PALETTE.plant, 0.72)), done: linear(0x5cf08a, 2.1) } as const
/** Closest bulbs stand, and how long a new one stands out for (ms). */
const PITCH_MOST = 0.12
const POP_MS = 160
/** A dial's green comes and goes this much, this often (ms): gentle, far from a flash. */
const PULSE = { deep: 0.14, ms: 1500 } as const

/** What a dial or a board last showed, so only a change is drawn. */
interface Dial {
  key: string
  index: number
  kind: number
  /** Its fraction in steps of half a degree (-1 before anything's shown). */
  step: number
  bright: number
}

interface Board {
  station: Readonly<Station>
  key: string
  /** Its first bulb, and how many it may have. */
  first: number
  room: number
  count: number
  blows: number
  read: boolean
  /** The last bulb's size, in hundredths. */
  grown: number
}

export interface Gauges {
  /** Makes the lights for a new layout. */
  build(layout: StoreLayout): void
  /** Shows `readings`, touching only what changed. */
  update(
    readings: MachineReadings,
    upgrades: Parameters<typeof upgradedConfig>[1],
    nowMs: number,
    still: boolean
  ): void
  show(shown: boolean): void
  destroy(): void
}

/** The reading for a machine's slot (`slotKey`), if it has one: a plain loop, making nothing. */
function readingFor<R extends { key: string }>(list: readonly R[], key: string): R | undefined {
  for (const reading of list) if (reading.key === key) return reading
  return undefined
}

export function createGauges(scene: Scene, config: Config): Gauges {
  const face = new CircleGeometry(SHAKER_DIAL.radius, 48)
  const bulb = new CapsuleGeometry(0.5, 1, 5, 12)
  const dialMaterial = createDialMaterial()
  const bulbMaterial = createBulbMaterial()
  let faces: InstancedMesh | null = null
  let lights: InstancedMesh | null = null
  let state: InstancedBufferAttribute | null = null
  let dials: Dial[] = []
  let boards: Board[] = []

  const upright = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ACROSS_SCREEN)
  const leant = upright
    .clone()
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PITCH))
  const matrix = new Matrix4()
  const place = new Vector3()
  const size = new Vector3(1, 1, 1)

  /** Whether they show: kept for the next layout's, too. */
  let shownNow = true

  function clear(): void {
    // (The faces' shape is a copy each layout, with its numbers.)
    faces?.geometry.dispose()
    for (const mesh of [faces, lights]) {
      mesh?.removeFromParent()
      mesh?.dispose()
    }
    faces = lights = null
  }

  /** Puts bulb `i` of `count` on a board, `scale` times its size (0 for one it hasn't got). */
  function setBulb(board: Board, i: number, count: number, scale: number, color: Color): void {
    if (!lights) return
    const { station, first } = board
    const pitch = Math.min(PITCH_MOST, (2 * LID_BOARD.half - 0.1) / count)
    const along = (i - (count - 1) / 2) * pitch * Math.SQRT1_2
    const out = 0.04
    place.set(
      station.x + LID_BOARD.u + along + out,
      rise(LID_BOARD.z + LID_BOARD.height / 2),
      station.y + LID_BOARD.v - along + out
    )
    const wide = Math.min(0.07, pitch * 0.74) * scale
    size.set(wide, rise(6.6) * scale, wide * 0.8)
    lights.setMatrixAt(first + i, matrix.compose(place, upright, size))
    lights.setColorAt(first + i, color)
    lights.instanceMatrix.needsUpdate = true
    if (lights.instanceColor) lights.instanceColor.needsUpdate = true
  }

  function updateDial(dial: Dial, kind: number, fraction: number, bright: number): void {
    const step = Math.round(fraction * 720)
    if (!state || !lights) return
    if (step === dial.step && kind === dial.kind && bright === dial.bright) return
    const wasDone = dial.kind === KIND.done
    Object.assign(dial, { kind, step, bright })
    state.setXYZ(dial.index, fraction, kind, bright)
    state.needsUpdate = true
    if (wasDone === (kind === KIND.done)) return
    lights.setColorAt(dial.index, kind === KIND.done ? LAMP.done : LAMP.off)
    if (lights.instanceColor) lights.instanceColor.needsUpdate = true
  }

  return {
    build(layout) {
      clear()
      dials = []
      boards = []
      const spots = layout.stations.flatMap((station) =>
        station.type === 'shaker'
          ? Array.from({ length: station.slots }, (_, slot) => ({
              key: slotKey(station.id, slot),
              spot: dialSpot(station, slot),
            }))
          : []
      )
      // Lamps first, one for each dial, then the bulbs.
      let next = spots.length
      for (const station of layout.stations) {
        if (station.type !== 'lidStation') continue
        // (The most it can need: without any upgrades.)
        const room = bulbCount(station, config, undefined)
        boards.push({
          station,
          key: slotKey(station.id, 0),
          first: next,
          room,
          count: -1,
          blows: -1,
          read: false,
          grown: -1,
        })
        next += room
      }
      faces = new InstancedMesh(face, dialMaterial, Math.max(1, spots.length))
      faces.count = spots.length
      // (Each layout's has numbers of its own, and shares the shape.)
      const values = new Float32Array(Math.max(1, spots.length) * 3)
      state = new InstancedBufferAttribute(values, 3).setUsage(DynamicDrawUsage)
      faces.geometry = face.clone().setAttribute('aDial', state)
      lights = new InstancedMesh(bulb, bulbMaterial, Math.max(1, next))
      lights.count = next
      const up = new Vector3(0, 1, 0).applyQuaternion(leant)
      spots.forEach(({ key, spot }, index) => {
        place.set(
          spot.x + TOWARDS_CAMERA.x * FACE_OUT,
          rise(spot.z) + TOWARDS_CAMERA.y * FACE_OUT,
          spot.y + TOWARDS_CAMERA.z * FACE_OUT
        )
        faces?.setMatrixAt(index, matrix.compose(place, leant, size.set(1, 1, 1)))
        place.set(spot.x, rise(spot.z), spot.y).addScaledVector(up, SHAKER_DIAL.radius + 0.1)
        lights?.setMatrixAt(index, matrix.compose(place, leant, size.set(0.11, 0.06, 0.11)))
        lights?.setColorAt(index, LAMP.off)
        dials.push({ key, index, kind: KIND.idle, step: -1, bright: -1 })
      })
      for (const board of boards) {
        for (let i = 0; i < board.room; i++) setBulb(board, i, board.room, 1, BULB.off)
      }
      for (const mesh of [faces, lights]) {
        mesh.frustumCulled = false
        mesh.visible = shownNow
        scene.add(mesh)
      }
    },
    update(readings, upgrades, nowMs, still) {
      let done = false
      for (const dial of dials) {
        const reading = readingFor(readings.shakers, dial.key)
        if (!reading) updateDial(dial, KIND.idle, 0, 1)
        else if (reading.done) {
          done = true
          updateDial(dial, KIND.done, 1, 1)
        } else updateDial(dial, KIND[reading.run], reading.fraction, reading.paused ? 0.45 : 1)
      }
      if (done) {
        const beat = still ? 0 : Math.sin((nowMs / PULSE.ms) * Math.PI * 2)
        dialMaterial.uniforms.uPulse.value = 1 + PULSE.deep * beat
      }
      for (const board of boards) {
        const reading = readingFor(readings.lids, board.key)
        const count = Math.min(
          board.room,
          reading?.of ?? bulbCount(board.station, config, upgrades)
        )
        const blows = Math.min(count, reading?.blows ?? 0)
        const pop = reading && !still && reading.sinceBlow < POP_MS
        const grown = pop ? 1 + 0.35 * (1 - reading.sinceBlow / POP_MS) : 1
        const read = reading !== undefined
        const hundredths = Math.round(grown * 100)
        const { count: was, blows: had, read: wasRead, grown: wasGrown } = board
        if (count === was && blows === had && read === wasRead && hundredths === wasGrown) continue
        board.count = count
        board.blows = blows
        board.read = read
        board.grown = hundredths
        for (let i = 0; i < board.room; i++) {
          if (i >= count) setBulb(board, i, count, 0, BULB.off)
          else if (i < blows) setBulb(board, i, count, i === blows - 1 ? grown : 1, BULB.lit)
          else setBulb(board, i, count, 0.72, reading ? BULB.waiting : BULB.off)
        }
      }
    },
    show(shown) {
      shownNow = shown
      if (faces) faces.visible = shown
      if (lights) lights.visible = shown
    },
    destroy() {
      clear()
      face.dispose()
      bulb.dispose()
      dialMaterial.dispose()
      bulbMaterial.dispose()
    },
  }
}
