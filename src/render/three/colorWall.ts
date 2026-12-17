import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector3,
  type BufferGeometry,
} from 'three'
import type { Config, StoreLayout } from '@/src/sim'
import { DAB_SIZE, dabColorOf, dabGrowth, planColorWall, type DabSpot } from '../colorWall'
import { dabEdgeColor } from '../lidDab'
import type { DecorFace } from '../looks'
import { OVER_BEAMS, trueColor } from './paint'
import { rise } from './space'

/*
 * The wall of colours (characters 9.2, planned in `colorWall.ts`): a dab of paint on the wall for
 * each colour sold, in the paint's true colour with a thin darker edge, as the lids' dabs have.
 * Made with the store, with a place for every colour the game remembers: the dabs are two
 * instanced meshes (the paint and its edge), always drawn whole, so their shaders are made while
 * loading. A place with no colour yet is shrunk to nothing; a colour sold since the wall was made
 * swells onto it (`dabGrowth`), and nothing is made.
 */

/** How far in front of the wall the edge and the paint lie (tiles). */
const EDGE_OUT = 0.006
const PAINT_OUT = 0.01
/** How far the edge reaches round the paint (tiles). */
const EDGE = 0.012
/** Points round a dab's outline. */
const POINTS = 22

/**
 * A dab's outline, `grow` tiles bigger all round, lying flat facing out (+z): a rounded blob, a
 * little uneven, drawn out to a short tail on its right as a brush leaves it.
 */
function dabShape(grow: number): ShapeGeometry {
  const shape = new Shape()
  for (let k = 0; k < POINTS; k++) {
    const a = (k / POINTS) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const wobble = 1 + 0.07 * Math.sin(3 * a + 0.8) + 0.05 * Math.sin(5 * a + 2.1)
    const tail = 0.18 * Math.max(0, c) ** 6
    const x = (DAB_SIZE.across / 2 / 1.09) * (wobble + tail) * c + grow * c
    const y = (DAB_SIZE.up / 2) * wobble * s + grow * s
    if (k === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return new ShapeGeometry(shape)
}

/** A dab's shape for a wall facing `face`, turned to face out from it. */
function onWall(geometry: BufferGeometry, face: DecorFace): BufferGeometry {
  // (On the west wall, facing east, along runs south: the shape's right is to the north.)
  return face === 'east' ? geometry.rotateY(Math.PI / 2) : geometry
}

export interface ColorWall {
  group: Group
  /**
   * Shows a dab for each of `colors` (`GameState.colorsSold`) in its place; a colour new since the
   * last call swells on from `nowMs` (at once with `still`). Makes nothing.
   */
  update(colors: readonly string[], nowMs: number, still: boolean): void
  destroy(): void
}

/** The wall of colours for `layout`, or `null` if its stretch of wall isn't there. */
export function createColorWall(layout: StoreLayout, config: Config): ColorWall | null {
  const plan = planColorWall(layout, config.colorWall.maxColors)
  if (!plan) return null
  const { face, spots } = plan
  const places = spots.length
  // Its own material, only ever drawn in instances (never shared with a single mesh).
  const material = trueColor(new MeshStandardMaterial({ roughness: 0.62, transparent: true }))
  const paint = new InstancedMesh(onWall(dabShape(0), face), material, places)
  const edge = new InstancedMesh(onWall(dabShape(EDGE), face), material, places)
  const group = new Group()
  for (const mesh of [edge, paint]) {
    mesh.castShadow = false
    mesh.receiveShadow = true
    // Places hidden at nothing still count for the bounds: never cull the wall by them.
    mesh.frustumCulled = false
    mesh.renderOrder = OVER_BEAMS
    group.add(mesh)
  }
  // Each catalog colour's paint and edge, worked out once.
  const colors = new Map<string, { paint: Color; edge: Color }>()
  for (const { code } of config.colors) {
    const hex = dabColorOf(code, config)
    if (hex !== null) {
      colors.set(code, { paint: new Color(hex), edge: new Color(dabEdgeColor(hex)) })
    }
  }
  const white = new Color(1, 1, 1)
  /** The colour in each place, and when it was first shown there (ms; -Infinity: already on). */
  const shown: (string | null)[] = new Array<string | null>(places).fill(null)
  const since = new Float64Array(places).fill(-Infinity)
  let drawn = false
  let growing = false

  const matrix = new Matrix4()
  const at = new Vector3()
  const turn = new Quaternion()
  const size = new Vector3()
  const normal = face === 'east' ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)
  const place = (mesh: InstancedMesh, spot: DabSpot, i: number, out: number, grown: number) => {
    if (face === 'east') at.set(1 + out, rise(spot.z), spot.along)
    else at.set(spot.along, rise(spot.z), 1 + out)
    turn.setFromAxisAngle(normal, spot.turn)
    size.setScalar(Math.max(0, spot.scale * grown))
    mesh.setMatrixAt(i, matrix.compose(at, turn, size))
  }
  const layOut = (nowMs: number, still: boolean) => {
    growing = false
    for (let i = 0; i < places; i++) {
      const code = shown[i]
      const on = code !== null && colors.has(code)
      const grown = on ? dabGrowth(nowMs - since[i], still) : 0
      if (on && grown < 1) growing = true
      place(paint, spots[i], i, PAINT_OUT, grown)
      place(edge, spots[i], i, EDGE_OUT, grown)
    }
    paint.instanceMatrix.needsUpdate = true
    edge.instanceMatrix.needsUpdate = true
  }
  // Every place has a colour from the start, so the instances' colours (and their shader) are
  // there before the first is sold.
  for (let i = 0; i < places; i++) {
    paint.setColorAt(i, white)
    edge.setColorAt(i, white)
  }
  layOut(0, true)

  return {
    group,
    update(sold, nowMs, still) {
      let changed = false
      for (let i = 0; i < places; i++) {
        const code = i < sold.length ? sold[i] : null
        if (code === shown[i]) continue
        changed = true
        // A colour sold while the wall is up swells on; one there when it was made is just there.
        since[i] = drawn && code !== null && shown[i] === null ? nowMs : -Infinity
        shown[i] = code
        const color = code === null ? undefined : colors.get(code)
        paint.setColorAt(i, color?.paint ?? white)
        edge.setColorAt(i, color?.edge ?? white)
      }
      drawn = true
      if (changed) {
        if (paint.instanceColor) paint.instanceColor.needsUpdate = true
        if (edge.instanceColor) edge.instanceColor.needsUpdate = true
      }
      if (changed || growing) layOut(nowMs, still)
    },
    destroy() {
      group.removeFromParent()
      paint.geometry.dispose()
      edge.geometry.dispose()
      paint.dispose()
      edge.dispose()
      material.dispose()
    },
  }
}
