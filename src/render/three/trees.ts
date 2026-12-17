import {
  Group,
  Matrix4,
  SphereGeometry,
  type BufferGeometry,
  type Mesh,
  type MeshStandardMaterial,
} from 'three'
import type { StoreLayout } from '@/src/sim'
import { hash2 } from '../hash'
import { Builder, removeObject, setShown } from './builder'
import type { Materials } from './materials'
import { TREE, planTrees, type TreeSpot } from './neighbourhood'
import { LEAVES, type Season } from './seasons'
import { RISE_PX, rise } from './space'
import { GROUND_DEPTH } from './surroundings'

/*
 * The trees along the far pavement (7.2 of the characters plan), each in a pit in the paving: a
 * crown of leaves in clumps that sways with the wind as the plants indoors do, the colour of the
 * season, and bare branches in winter (7.3). Every season's shapes are made with the street, and a
 * new season only shows or hides them and tints the leaves, so nothing is made in play. All the
 * trees together are one shape for each finish, drawn in one go.
 */

/** The ground's height in the art's pixels. */
const GROUND = GROUND_DEPTH / rise(1)
const BARK = 0x3f342b
const PIT = { kerb: 0x4a4843, soil: 0x29231e } as const

export interface Trees {
  group: Group
  /** Leaves (or bare branches) for `season`. */
  setSeason(season: Season): void
  destroy(): void
}

/** A clump of leaves: a ball made lumpy, `r` tiles round. */
function clump(r: number, seed: number): BufferGeometry {
  const geometry = new SphereGeometry(r, 10, 7)
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
    // (Seams share a place, so they share a bump and stay closed.)
    const at = Math.round(y * 89) + Math.round(z * 83)
    const bump = 1 + 0.1 * (hash2(Math.round(x * 97) + seed, at) - 0.5)
    position.setXYZ(i, x * bump, y * bump, z * bump)
  }
  geometry.computeVertexNormals()
  return geometry
}

/**
 * The clumps of a crown: where each is from its middle and how big, against the crown's reach (across,
 * up, across, and a radius). Each stays inside the crown, bumps and all.
 */
const CLUMPS: readonly (readonly [number, number, number, number])[] = [
  [0, 0.42, 0, 0.5],
  [0.45, 0.12, 0.12, 0.45],
  [-0.42, 0.16, 0.2, 0.45],
  [0.1, 0.1, -0.46, 0.45],
  [-0.16, 0.05, 0.46, 0.44],
  [0.36, -0.28, 0.3, 0.4],
  [-0.34, -0.26, -0.28, 0.4],
  [0.38, -0.2, -0.3, 0.38],
  [-0.4, -0.18, 0.06, 0.4],
]

function tree(spot: TreeSpot, wood: Builder, crowns: Builder, branches: Builder): void {
  const { x, z, scale: s, turn, seed } = spot
  const bark = { color: BARK, finish: 'outdoors' } as const
  // Its pit: a kerb of stone round a square of soil.
  const pit = (half: number, h: number, color: number) =>
    wood.box(
      { u0: x - half, v0: z - half, u1: x + half, v1: z + half, z0: GROUND, h, r: 0 },
      { color, finish: 'outdoors' }
    )
  pit(0.46, 3, PIT.kerb)
  pit(0.38, 4, PIT.soil)
  const r = TREE.trunk.r * s
  const top = GROUND + TREE.trunk.height * s
  wood.tube({ u: x, v: z, r, rTop: r * 0.6, z0: GROUND, h: top - GROUND, sides: 8 }, bark)
  const middle = TREE.crown.z * s
  const [across, up] = [TREE.crown.across * s, TREE.crown.up * s]
  const [ca, cb] = [Math.cos(turn), Math.sin(turn)]
  // Bare branches, for winter: five from the top of the trunk, each forking once, all within the
  // crown's reach, which `planTrees` keeps clear of the store.
  for (let i = 0; i < 5; i++) {
    const angle = turn + (i / 5) * Math.PI * 2 + hash2(seed * 9 + i, 1) * 0.5
    const out = across * (0.45 + 0.15 * hash2(i, seed * 7))
    const [bu, bv] = [x + Math.sin(angle) * out, z + Math.cos(angle) * out]
    const tip = middle + RISE_PX * up * (0.05 + 0.3 * hash2(seed * 5, i))
    branches.rod([x, z, top - 22 * s], [bu, bv, tip], 0.032 * s, bark)
    for (const side of [-1, 1]) {
      const fork = angle + side * 0.55
      const far = out * 0.3
      branches.rod(
        [bu, bv, tip],
        [bu + Math.sin(fork) * far, bv + Math.cos(fork) * far, tip + 12 * s],
        0.016 * s,
        bark
      )
    }
  }
  // The crown, in clumps a shade lighter or darker, tinted by the season (`LEAVES`). Each sways
  // more the higher it is (`uv.y`), all in the tree's own time (`uv.x`).
  const sway = x * 3 + z * 2
  CLUMPS.forEach(([a, h, b, size], i) => {
    const shape = clump(size * across, i * 13 + Math.round(seed * 100))
    shape.scale(1, up / across, 1)
    const uv = shape.getAttribute('uv')
    const position = shape.getAttribute('position')
    for (let k = 0; k < uv.count; k++) {
      const height = h + position.getY(k) / up
      uv.setXY(k, sway, 0.95 + 0.45 * height)
    }
    const shade = Math.round((0.8 + 0.2 * hash2(seed * 31 + i, 5)) * 255)
    crowns.add(
      shape,
      { color: shade * 0x010101, finish: 'crown' },
      new Matrix4().makeTranslation(
        x + (a * ca - b * cb) * across,
        rise(middle) + h * up,
        z + (a * cb + b * ca) * across
      )
    )
  })
}

export function createTrees(layout: StoreLayout, materials: Materials): Trees {
  const group = new Group()
  const [wood, crowns, branches] = [new Builder(), new Builder(), new Builder()]
  for (const spot of planTrees(layout)) tree(spot, wood, crowns, branches)
  const parts = [wood, crowns, branches].map((builder) => {
    const built = builder.build(materials)
    // Their shadows would fall only on the ground, which takes none.
    built.traverse((child) => {
      if ((child as Mesh).isMesh) child.castShadow = false
    })
    group.add(built)
    return built
  })
  const [, crown, bare] = parts
  const leaves = materials.get('crown') as MeshStandardMaterial
  let shown: Season | null = null
  return {
    group,
    setSeason(season) {
      if (season === shown) return
      shown = season
      const color = LEAVES[season]
      setShown(crown, color !== null)
      setShown(bare, color === null)
      if (color !== null) leaves.color.setHex(color)
    },
    destroy() {
      group.removeFromParent()
      for (const part of parts) removeObject(part)
    },
  }
}
