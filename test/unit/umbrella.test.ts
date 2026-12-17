import { Mesh, MeshBasicMaterial, Scene, Vector3, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { createCrowd } from '@/src/render/three/batching'
import { createFigures, type Figure, type FigureInput } from '@/src/render/three/characters'
import { HOP, POSE_NAMES, POSES, type Aim, type Side } from '@/src/render/three/acting'
import { hopArm, UMBRELLA_HAND } from '@/src/render/three/customerActs'
import { BUILD_RANGE, PLAIN, type Dress } from '@/src/render/three/outfits'
import { COAT_REACH, HEAD, UMBRELLA, UMBRELLA_PX } from '@/src/render/three/wear'
import { headingOf, rise } from '@/src/render/three/space'
import type { Materials } from '@/src/render/three/materials'

/*
 * A folded umbrella and carried paint, measured on real figures (5.2): the umbrella never hangs
 * through the body or its coat, and a served customer's raised hand never brings a can or an
 * umbrella to their face.
 */

const made = new Map<string, MeshBasicMaterial>()
const materials: Materials = {
  get(finish) {
    const material = made.get(finish) ?? new MeshBasicMaterial({ vertexColors: true })
    made.set(finish, material)
    return material
  },
  destroy: () => {},
}

const HEADINGS = {
  south: headingOf(0, 1),
  west: headingOf(-1, 0),
  east: headingOf(1, 0),
  north: headingOf(0, -1),
}

/** The widest build, in a raincoat (the widest top), with or without an umbrella. */
function dressed(umbrella: boolean): Dress {
  return {
    build: { tall: 1 + BUILD_RANGE.tall, wide: 1 + BUILD_RANGE.wide },
    outfit: {
      ...PLAIN.outfit,
      top: 'raincoat',
      topColor: 0x2e4a7d,
      umbrella: umbrella ? 0xb8453a : null,
    },
    dog: null,
  }
}

function named(figure: Figure, name: string): Object3D[] {
  const found: Object3D[] = []
  figure.group.traverse((o) => {
    if (o.name === name) found.push(o)
  })
  return found
}

/** How near any corner of what `held` is drawn with comes to `spot` (world space). */
function nearest(held: Object3D, spot: Vector3): number {
  let near = Infinity
  const corner = new Vector3()
  held.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const at = o.geometry.getAttribute('position')
    for (let i = 0; i < at.count; i++) {
      near = Math.min(near, o.localToWorld(corner.fromBufferAttribute(at, i)).distanceTo(spot))
    }
  })
  return near
}

/** Whether `o` and everything it's in are shown. */
function shown(o: Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false
  return true
}

function figureFor(umbrella: boolean): { figure: Figure; scene: Scene } {
  const scene = new Scene()
  const figure = createFigures(materials, createCrowd(scene)).customer(0, dressed(umbrella))
  scene.add(figure.group)
  return { figure, scene }
}

const aimAt = (side: Side): Aim => ({
  side,
  at: { x: 0.3, y: 0.6, z: 40 },
  look: { x: 0, y: 1, z: 60 },
  amount: 0,
  reach: 1,
})

describe('a served customer hopping', () => {
  it('never raises a hand with a can or an umbrella to their face, whichever way they face', () => {
    const head = new Vector3()
    const r = HEAD.r * (1 + BUILD_RANGE.tall)
    for (const [way, heading] of Object.entries(HEADINGS)) {
      for (const cans of [0, 1, 2]) {
        for (const umbrella of [false, true]) {
          const { figure, scene } = figureFor(umbrella)
          const side = hopArm(heading, cans, umbrella)
          const what = `${way}, ${cans} cans, umbrella ${umbrella}`
          if (umbrella) expect(side, what).not.toBe(UMBRELLA_HAND)
          const carry = Array.from({ length: cans }, () => 0xffffff)
          const [face] = named(figure, 'face')
          let closest = Infinity
          for (let atMs = 0; atMs <= HOP.ms; atMs += 20) {
            figure.update({
              x: 0,
              y: 0,
              heading,
              pose: 'hop',
              atMs,
              aim: aimAt(side),
              moving: false,
              carrying: false,
              carry,
              opacity: 1,
              deltaMs: 20,
              timeMs: atMs,
              still: false,
            })
            // The raised hand is an empty one, if any is.
            if (cans < 2) expect(figure.cansHeld()[side], what).toBe(0)
            scene.updateMatrixWorld(true)
            face.localToWorld(head.set(0, rise(HEAD.z), 0))
            for (const held of [...named(figure, 'can'), ...named(figure, 'umbrella')]) {
              if (!shown(held)) continue
              closest = Math.min(closest, nearest(held, head))
            }
          }
          expect(closest, what).toBeGreaterThan(r + 0.02)
          figure.destroy()
        }
      }
    }
  })
})

describe('a folded umbrella', () => {
  it('hangs clear of the body and its coat in every pose and gesture, with or without paint', () => {
    const { figure, scene } = figureFor(true)
    // (The umbrella's hand is on the body once they've stood a moment.)
    figure.update({
      x: 0,
      y: 0,
      heading: 0,
      pose: 'rest',
      moving: false,
      carrying: false,
      opacity: 1,
      deltaMs: 16,
      timeMs: 0,
      still: false,
    })
    const [umbrella] = named(figure, 'umbrella')
    const [body] = named(figure, 'body')
    const point = new Vector3()
    // Along its middle, from the shaft's foot to its tip.
    const along = Array.from({ length: 9 }, (_, i) =>
      rise(-UMBRELLA_PX + 2 + (i / 8) * (UMBRELLA_PX - 8))
    )
    let worst = Infinity
    let where = ''
    for (const pose of POSE_NAMES) {
      const { loopMs, lengthMs } = POSES[pose]
      const length = Math.min(loopMs ?? lengthMs ?? 2400, 4000)
      for (const side of ['left', 'right'] as const) {
        for (const cans of [0, 1, 2]) {
          for (const moving of [false, true]) {
            const carry = cans ? Array.from({ length: cans }, () => 0xffffff) : null
            for (let atMs = 0; atMs <= length; atMs += 30) {
              const input: FigureInput = {
                x: 0,
                y: 0,
                heading: 0,
                pose,
                atMs,
                aim: aimAt(side),
                moving,
                carrying: false,
                carry,
                opacity: 1,
                deltaMs: 30,
                timeMs: atMs,
                still: false,
              }
              figure.update(input)
              scene.updateMatrixWorld(true)
              for (const y of along) {
                body.worldToLocal(umbrella.localToWorld(point.set(0, y, UMBRELLA.ahead)))
                // Only beside the body and coat, not below the hem.
                if (point.y < rise(11) || point.y > rise(62)) continue
                const gap = Math.hypot(point.x, point.z) - COAT_REACH - UMBRELLA.r
                if (gap < worst) {
                  worst = gap
                  where = `${pose} ${side} ${cans} cans${moving ? ' walking' : ''} at ${atMs} ms`
                }
              }
            }
          }
        }
      }
    }
    expect(worst, where).toBeGreaterThan(0)
    figure.destroy()
  })
})
