import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three'
import type { Doorway } from '../storeDecor'

/*
 * Wet footprints: whoever comes in out of the rain leaves a few, fainter and fainter, which dry
 * quickly. A faint darkening of the floor, so they never look like something to clean up.
 */

export interface Print {
  x: number
  y: number
  /** The way its walker was going: a unit vector. */
  dx: number
  dy: number
  /** Which foot: -1 or 1. */
  side: number
  /** How wet it was (0..1), and when it was left. */
  wet: number
  bornMs: number
}

export interface Walker {
  id: string
  x: number
  y: number
}

/** Tiles from one print to the next, and from the door until the shoes are dry. */
const STRIDE = 0.3
const DRY_AFTER = 3.6
/** Farther than this between two frames is a jump (a new day), not a walk. */
const JUMP = 1
export const PRINT_MS = 7000
export const MOST_PRINTS = 96

export interface Trail {
  /** The prints there are, the newest anywhere in the list. */
  prints: readonly Print[]
  /** Follows everyone for a frame; `wet` (0..1) is how wet it is outside. */
  step(walkers: readonly Walker[], wet: number, nowMs: number): void
}

export function createTrail(doors: readonly Doorway[]): Trail {
  const feet = new Map<string, { x: number; y: number; wet: number; side: number }>()
  let prints: Print[] = []
  const inDoorway = ({ x, y }: Walker) =>
    doors.some((d) => x >= d.x && x <= d.x + d.width && y >= d.y)

  return {
    get prints() {
      return prints
    },
    step(walkers, wet, nowMs) {
      if (prints.some((print) => nowMs - print.bornMs >= PRINT_MS)) {
        prints = prints.filter((print) => nowMs - print.bornMs < PRINT_MS)
      }
      const here = new Set<string>()
      for (const walker of walkers) {
        here.add(walker.id)
        const last = feet.get(walker.id)
        const soaked = inDoorway(walker)
        if (!last) {
          feet.set(walker.id, { x: walker.x, y: walker.y, wet: soaked ? wet : 0, side: 1 })
          continue
        }
        if (soaked) last.wet = wet
        const [dx, dy] = [walker.x - last.x, walker.y - last.y]
        const far = Math.hypot(dx, dy)
        if (far < STRIDE) continue
        // (None on the mat itself.)
        if (!soaked && far < JUMP && last.wet > 0.05) {
          last.side = -last.side
          const print = { dx: dx / far, dy: dy / far, side: last.side, wet: last.wet }
          prints = [...prints, { ...print, x: walker.x, y: walker.y, bornMs: nowMs }]
          if (prints.length > MOST_PRINTS) prints = prints.slice(-MOST_PRINTS)
          last.wet -= far / DRY_AFTER
        }
        last.x = walker.x
        last.y = walker.y
      }
      for (const id of feet.keys()) if (!here.has(id)) feet.delete(id)
    },
  }
}

export interface Footprints {
  mesh: Mesh
  /** `still`: prints stay as they are until they're gone, rather than fading. */
  update(walkers: readonly Walker[], wet: number, nowMs: number, still: boolean): void
  destroy(): void
}

export function createFootprints(doors: readonly Doorway[]): Footprints {
  const trail = createTrail(doors)
  const shape = new PlaneGeometry(0.11, 0.2).rotateX(-Math.PI / 2)
  const geometry = new InstancedBufferGeometry()
  geometry.index = shape.index
  geometry.setAttribute('position', shape.getAttribute('position'))
  geometry.setAttribute('uv', shape.getAttribute('uv'))
  const places = new InstancedBufferAttribute(new Float32Array(MOST_PRINTS * 4), 4)
  const wetness = new InstancedBufferAttribute(new Float32Array(MOST_PRINTS), 1)
  geometry.setAttribute('aPlace', places)
  geometry.setAttribute('aWet', wetness)
  let ready = false
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aPlace;
      attribute float aWet;
      varying vec2 vUv;
      varying float vWet;
      void main() {
        vUv = uv;
        vWet = aWet;
        vec2 ahead = aPlace.zw;
        vec2 at = aPlace.xy + vec2(-ahead.y, ahead.x) * position.x - ahead * position.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(at.x, 0.015, at.y, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vWet;
      float pad(vec2 at, vec2 size) {
        return 1.0 - smoothstep(0.75, 1.0, length((vUv - at) / size));
      }
      void main() {
        float sole = max(pad(vec2(0.5, 0.66), vec2(0.42, 0.33)), pad(vec2(0.5, 0.16), vec2(0.32, 0.16)));
        gl_FragColor = vec4(0.03, 0.035, 0.05, sole * vWet * 0.5);
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 0
  return {
    mesh,
    update(walkers, wet, nowMs, still) {
      trail.step(walkers, wet, nowMs)
      const { prints } = trail
      // (Drawn once with nothing to show, so its shader is ready before anyone walks in.)
      mesh.visible = prints.length > 0 || !ready
      ready = true
      geometry.instanceCount = Math.max(1, prints.length)
      if (prints.length === 0) return
      prints.forEach(({ x, y, dx, dy, side, wet: left, bornMs }, i) => {
        places.setXYZW(i, x - dy * side * 0.07, y + dx * side * 0.07, dx, dy)
        const age = (nowMs - bornMs) / PRINT_MS
        wetness.setX(i, still ? left * 0.6 : left * (1 - age ** 2))
      })
      places.needsUpdate = wetness.needsUpdate = true
    },
    destroy() {
      mesh.removeFromParent()
      geometry.dispose()
      shape.dispose()
      material.dispose()
    },
  }
}
