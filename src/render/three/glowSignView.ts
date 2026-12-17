import {
  AdditiveBlending,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Texture,
} from 'three'
import type { StoreLayout } from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'
import { Builder, removeObject } from './builder'
import { planGlowSign, type SignSpot } from './glowSign'
import type { Materials } from './materials'
import { rise } from './space'
import { GROUND_DEPTH } from './surroundings'
import { GLOW_SIGN_PX, glowSignTexture } from './textures'

/*
 * The store's glowing sign, built (7.5 of the characters plan; `glowSign.ts` says where and when): a
 * dark board along the front of the low wall by the door, with the store's name on it in letters
 * that show their colour by day, in the light outside, and glow at dusk, with a soft light round
 * them. It lights nothing: it's only bright, and not so bright it dazzles or tints the paint.
 */

/** The ground's height in the art's pixels. */
const GROUND = GROUND_DEPTH / rise(1)
/** The board: from a little over the ground to under the wall's coping (world pixels up). */
const BOARD = { z0: GROUND + 3, z1: ART_HEIGHTS.frontWall - 7, out: 0.07 } as const
/** The letters' and their light's planes stand just in front of it (tiles). */
const FACE = BOARD.out + 0.004
/** How bright the letters are by day, in the light outside, and at full glow (added). */
const DAY = 0.62
const LIT = 2.1
/** The light round them, at full glow. */
const HALO = 0.9

export interface GlowSignView {
  group: Group
  spot: SignSpot
  /** Where its letters start and end along the street (tiles). */
  letters: { x0: number; x1: number }
  /** Lit `glow` (0..1), in the light outside (`Lights.outside`). */
  update(glow: number, outside: Color): void
  destroy(): void
}

export function createGlowSign(layout: StoreLayout, materials: Materials): GlowSignView | null {
  const spot = planGlowSign(layout)
  if (!spot) return null
  const group = new Group()
  const b = new Builder()
  b.box(
    {
      u0: spot.x0,
      v0: spot.y,
      u1: spot.x1,
      v1: spot.y + BOARD.out,
      z0: BOARD.z0,
      h: BOARD.z1 - BOARD.z0,
      r: 0.01,
    },
    { color: 0x23262b, finish: 'satin' }
  )
  const board = b.build(materials)
  group.add(board)
  const width = spot.x1 - spot.x0 - 0.1
  const height = (width * GLOW_SIGN_PX.h) / GLOW_SIGN_PX.w
  const shape = new PlaneGeometry(width, height)
  const middle = rise((BOARD.z0 + BOARD.z1) / 2)
  const plane = (map: Texture, material: MeshBasicMaterial) => {
    material.map = map
    const mesh = new Mesh(shape, material)
    mesh.position.set((spot.x0 + spot.x1) / 2, middle, spot.y + FACE)
    mesh.renderOrder = 2
    group.add(mesh)
    return mesh
  }
  const span: [number, number] = [0, 1]
  const letters = glowSignTexture(false, span)
  const blur = glowSignTexture(true)
  const left = (spot.x0 + spot.x1 - width) / 2
  const face = new MeshBasicMaterial({ transparent: true, depthWrite: false })
  const halo = new MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  })
  plane(letters, face)
  plane(blur, halo).position.z += 0.002
  // (Drawn every frame, black when unlit, so its shader is made while the store loads.)
  halo.color.setScalar(0)
  const day = new Color()
  return {
    group,
    spot,
    letters: { x0: left + span[0] * width, x1: left + span[1] * width },
    update(glow, outside) {
      face.color.copy(day.copy(outside).multiplyScalar(DAY)).addScalar(glow * LIT)
      halo.color.setScalar(glow * HALO)
    },
    destroy() {
      group.removeFromParent()
      removeObject(board)
      shape.dispose()
      for (const item of [letters, blur, face, halo]) item.dispose()
    },
  }
}
