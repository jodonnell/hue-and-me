import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three'
import { SEALED_STATES, canBeHammered, type Can, type Config } from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'
import { baseIngredient, baseLookKey, canPaintLook, parseBaseLookKey } from '../baseLook'
import { DAB_EDGE, dabColor, dabEdgeColor, dabOutline } from '../lidDab'
import { PALETTE, shade } from '../palette'
import type { Crowd } from './batching'
import { Builder, type Look } from './builder'
import type { Finish, Materials } from './materials'
import {
  LEVEL_SLOSH,
  STILL_SURFACE,
  paintLevel,
  stepSlosh,
  stepSurface,
  type Slosh,
  type Surface,
} from './liquid'
import { OVER_BEAMS, createPaintSurface, paintShape, trueColor } from './paint'
import type { LidPose } from './payoffs'
import { rise } from './space'

/*
 * A paint can in 3D, showing its state: open, with what's in it (an unmixed
 * base's water, resin and powder told apart, or the paint in its own colour), a loose lid sitting
 * crooked, or a lid hammered flat with a dab of its paint brushed on top (`lidDab.ts`). The paint rises
 * as it's poured, and moves (`liquid.ts`). Shapes are made once per look and shared.
 */

/** A can's radius (tiles) and height (world pixels). */
export const CAN_R = 0.14
const R = CAN_R
const H = ART_HEIGHTS.can
/** A loose lid sits this high over the rim (world pixels), off to one side and tipped. */
const LOOSE = { lift: 4, aside: 0.03, tipX: 0.1, tipZ: -0.22 } as const

/** Where a lid sits: `loose` 1 as put on, 0 flush; `lift` world pixels more. */
function placeLid(cover: Group, loose: number, lift = 0): void {
  cover.position.set(LOOSE.aside * loose, rise(H + LOOSE.lift * loose + lift), 0)
  cover.rotation.set(LOOSE.tipX * loose, 0, LOOSE.tipZ * loose)
}
const STEEL: Look = { color: PALETTE.canLid, finish: 'metal' }

type Parts = { finish: Finish; geometry: BufferGeometry }[]

function shell(b: Builder): void {
  b.tube({ u: 0, v: 0, r: R, h: H, open: true }, { color: PALETTE.can, finish: 'gloss' })
  b.tube(
    { u: 0, v: 0, r: R + 0.003, z0: 7, h: 15, open: true },
    {
      color: PALETTE.teal,
      finish: 'gloss',
    }
  )
  b.ring(0, 0, 1, R, 0.009, STEEL)
  b.ring(0, 0, H, R - 0.008, 0.014, STEEL)
  // The inside wall, and the wire handle lying against one side.
  b.lathe(
    0,
    0,
    [
      [R - 0.012, H],
      [R - 0.012, 0],
    ],
    { color: shade(PALETTE.canLid, 0.35) }
  )
  b.rod([-R - 0.008, 0, H - 4], [-R * 0.75, R * 0.85, H - 13], 0.006, STEEL)
  b.rod([-R * 0.75, R * 0.85, H - 13], [0, R + 0.025, H - 17], 0.006, STEEL)
  b.rod([0, R + 0.025, H - 17], [R * 0.75, R * 0.85, H - 13], 0.006, STEEL)
  b.rod([R * 0.75, R * 0.85, H - 13], [R + 0.008, 0, H - 4], 0.006, STEEL)
}

function lid(b: Builder): void {
  b.tube({ u: 0, v: 0, r: R - 0.012, z0: -1, h: 2.5 }, STEEL)
  b.ring(0, 0, 1.5, R - 0.02, 0.01, STEEL)
  b.ring(0, 0, 1.4, R * 0.6, 0.005, STEEL)
}

/**
 * The dab on a lid (or its edge, a little bigger and under it): flat, just over the lid's rings, from
 * the lid's top. Carried cans have it too (`characters.ts`).
 */
export function dabShape(grow: number, z: number): BufferGeometry {
  const shape = new Shape(dabOutline(grow).map(([u, v]) => new Vector2(u, -v)))
  return new ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, rise(1.5) + z, 0)
}

/** Where an unmixed base's liquids are drawn: the can moves them to their real level. */
const CONTENTS_Z = H - 4

/** What lies in a can: the bare bottom, or a base's parts before they're mixed. */
function contents(b: Builder, look: string | null): void {
  const base = look ? parseBaseLookKey(look) : null
  const surface = CONTENTS_Z
  const disc = (r: number, z: number, color: number, u = 0, v = 0) =>
    b.tube({ u, v, r, z0: z, h: 0.6 }, { color, finish: 'gloss' })
  if (!base?.water && !base?.resin) disc(R - 0.013, 3, shade(PALETTE.canLid, 0.3))
  if (base?.water) disc(R - 0.013, surface, shade(baseIngredient('water').color, 0.08))
  if (base?.resin) {
    const { color } = baseIngredient('resin')
    if (base.water) {
      disc(0.065, surface + 0.5, color, -0.035, 0.01)
      disc(0.035, surface + 0.5, color, 0.05, 0.05)
    } else disc(R - 0.013, surface, color)
  }
  if (base && base.scoops > 0) {
    const z = base.water || base.resin ? surface : 3
    const r = 0.03 + 0.012 * Math.min(4, base.scoops)
    b.ball(0.04, -0.02, z, r, { color: baseIngredient('powder').color }, 0.6)
  }
}

export interface CanModel {
  group: Group
  /** Shows the can's state and contents. */
  update(can: Readonly<Can>): void
  /** After `update`: the lid on its way down from loose to flush, as it's hammered shut (`lidShut`). */
  shut(pose: Readonly<LidPose>): void
  /**
   * Moves its paint, once the can is placed for the frame: `pour` is what's being poured in.
   */
  animate(pour: { color: number; flow: number } | null, at: CanMoment): void
  /** The height of what's in it, in world pixels from its bottom (the rim with a lid on). */
  level(): number
  destroy(): void
}

export interface CanMoment {
  nowMs: number
  deltaMs: number
  still: boolean
}

/** A can faster than this (tiles a second) was put somewhere else, not carried there. */
const FASTEST = 12

export interface CanModels {
  create(): CanModel
  destroy(): void
}

export function createCanModels(materials: Materials, config: Config, crowd: Crowd): CanModels {
  const shapes = new Map<string, Parts>()
  const shape = (key: string, build: (b: Builder) => void): Parts => {
    let parts = shapes.get(key)
    if (!parts) {
      const b = new Builder()
      build(b)
      parts = b.geometries()
      shapes.set(key, parts)
    }
    return parts
  }
  const empty = (group: Group) => {
    for (const child of group.children) if (child instanceof Mesh) crowd.remove(child)
    group.clear()
  }
  const fill = (group: Group, parts: Parts) => {
    empty(group)
    for (const { finish, geometry } of parts) {
      const mesh = new Mesh(geometry, materials.get(finish))
      crowd.add(mesh)
      group.add(mesh)
    }
  }
  const surfaceShape = paintShape(R - 0.012)
  // Every dab is one draw, each in its own can's colour (`Crowd`), kept true as the paint in cans
  // is: whatever the light, and over the sunbeams.
  const dabs = dabShape(0, 0.013)
  const edges = dabShape(DAB_EDGE, 0.011)
  const dabPaint = trueColor(new MeshStandardMaterial({ roughness: 0.75, transparent: true }))

  const facing = new Quaternion()
  const lean = new Vector3()

  return {
    create() {
      const group = new Group()
      const body = new Group()
      const inside = new Group()
      const cover = new Group()
      const paint = createPaintSurface(surfaceShape, R - 0.012)
      fill(body, shape('shell', shell))
      fill(cover, shape('lid', lid))
      const dab = new Mesh(dabs, dabPaint)
      const edge = new Mesh(edges, dabPaint)
      dab.renderOrder = edge.renderOrder = OVER_BEAMS
      const dabTint = new Color(1, 1, 1)
      const edgeTint = new Color(1, 1, 1)
      let dabOf: {
        ounces: unknown
        scoops: unknown
        sealed: boolean
        color: number | null
      } | null = null
      cover.add(dab, edge)
      crowd.add(dab, { tint: dabTint, shadow: false })
      crowd.add(edge, { tint: edgeTint, shadow: false })
      group.add(body, inside, cover, paint.mesh)
      let drawn = ''
      let level: number = H
      let surface: Surface = STILL_SURFACE
      let streak = 0
      let slosh: Slosh = LEVEL_SLOSH
      let last: { x: number; z: number; vx: number; vz: number } | null = null
      const place = new Vector3()
      return {
        group,
        update(can) {
          const loose = canBeHammered(can)
          const sealed = SEALED_STATES.has(can.state)
          cover.visible = loose || sealed
          placeLid(cover, loose ? 1 : 0)
          // (Worked out again only when what's in it changes.)
          const { ounces, scoops } = can
          if (dabOf?.ounces !== ounces || dabOf.scoops !== scoops || dabOf.sealed !== sealed) {
            dabOf = { ounces, scoops, sealed, color: dabColor(can, config) }
            if (dabOf.color !== null) {
              dabTint.setHex(dabOf.color)
              edgeTint.setHex(dabEdgeColor(dabOf.color))
            }
          }
          dab.visible = edge.visible = dabOf.color !== null
          const look = sealed ? null : canPaintLook(can, config)
          paint.mesh.visible = look !== null
          if (look) paint.setPaint(look.color, look.gloss)
          const depth = paintLevel(can, config)
          level = sealed ? H : depth
          paint.mesh.position.y = rise(depth)
          inside.visible = !sealed && look === null
          inside.position.y = can.water + can.resin > 0 ? rise(depth - CONTENTS_Z) : 0
          const key = baseLookKey({ ...can, scoops: can.scoops ?? 0 }) ?? ''
          if (inside.visible && drawn !== `in/${key}`) {
            drawn = `in/${key}`
            fill(
              inside,
              shape(drawn, (b) => contents(b, key || null))
            )
          }
        },
        shut({ loose, lift }) {
          placeLid(cover, loose, lift)
        },
        animate(pour, { nowMs, deltaMs, still }) {
          if (pour) streak = pour.color
          surface = stepSurface(surface, pour?.flow ?? 0, deltaMs, still)
          paint.setMotion(surface, streak, nowMs)
          if (deltaMs <= 0) return
          group.getWorldPosition(place)
          const seconds = deltaMs / 1000
          const speed = last
            ? { vx: (place.x - last.x) / seconds, vz: (place.z - last.z) / seconds }
            : { vx: 0, vz: 0 }
          const jumped = Math.hypot(speed.vx, speed.vz) > FASTEST
          const { vx, vz } = jumped || !last ? { vx: 0, vz: 0 } : speed
          slosh = stepSlosh(slosh, vx - (last?.vx ?? 0), vz - (last?.vz ?? 0), deltaMs, still)
          last = { x: place.x, z: place.z, vx, vz }
          // Leaning the way it moves in the store, whichever way the hands holding it are turned.
          const turn = group.getWorldQuaternion(facing).invert()
          lean.set(slosh.z, 0, -slosh.x).applyQuaternion(turn)
          paint.mesh.rotation.set(lean.x, 0, lean.z)
        },
        level: () => level,
        destroy() {
          for (const part of [body, inside, cover]) empty(part)
          group.removeFromParent()
          paint.destroy()
        },
      }
    },
    destroy() {
      for (const parts of shapes.values()) for (const { geometry } of parts) geometry.dispose()
      shapes.clear()
      surfaceShape.dispose()
      dabs.dispose()
      edges.dispose()
      dabPaint.dispose()
    },
  }
}
