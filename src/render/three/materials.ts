import {
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Material,
  type MeshStandardMaterialParameters,
} from 'three'
import { brushed, createAir, glassy, screenLit, snowed, translucent } from './finishes'
import { trueColor } from './paint'
import { polish, type Mirror } from './reflections'
import { grainTexture, stoneTexture, subwayTexture } from './textures'

/*
 * The 3D store's materials: a handful of finishes shared by everything, with the colour in the
 * geometry's vertices, so a whole station is a few meshes (one per finish) however many parts
 * it has.
 */

export type Finish =
  | 'matte'
  | 'satin'
  /** Satin out in the weather: snow settles on it. */
  | 'outdoors'
  | 'gloss'
  | 'paint'
  | 'metal'
  | 'wood'
  | 'floorWood'
  | 'marble'
  | 'floorStone'
  | 'subway'
  | 'leaf'
  | 'glass'
  | 'glow'

/** How much brighter the station in the player's focus is drawn (as the 2D view's filter). */
export const LIT = 1.3

export interface Materials {
  get(finish: Finish, lit?: boolean): Material
  destroy(): void
}

/** How bright screens and lights are against white: over 1, so they glow (`post.ts`). */
const GLOW = 1.5

/**
 * `mirror` is what the floors reflect (`reflections.ts`), `air` what stirs leaves and brings snow.
 */
export function createMaterials(mirror: Mirror, air = createAir()): Materials {
  const grain = grainTexture()
  const stone = stoneTexture()
  const subway = subwayTexture()
  const standard = (options: MeshStandardMaterialParameters) =>
    new MeshStandardMaterial({ vertexColors: true, ...options })
  const make: Record<Finish, () => Material> = {
    matte: () => standard({ roughness: 0.88 }),
    satin: () => standard({ roughness: 0.55 }),
    outdoors: () => snowed(standard({ roughness: 0.55 }), air),
    // Enamel: the colour under a clear coat, with its own sharper highlight.
    gloss: () =>
      new MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.42,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
      }),
    paint: () => trueColor(standard({ roughness: 0.24 })),
    metal: () => brushed(standard({ roughness: 0.36, metalness: 0.8 })),
    wood: () => standard({ roughness: 0.62, map: grain, bumpMap: grain, bumpScale: 0.6 }),
    floorWood: () =>
      polish(
        standard({ roughness: 0.42, map: grain, bumpMap: grain, bumpScale: 0.5 }),
        mirror,
        0.34,
        true
      ),
    marble: () => standard({ roughness: 0.2, map: stone }),
    floorStone: () => polish(standard({ roughness: 0.36, map: stone }), mirror, 0.26),
    subway: () => standard({ roughness: 0.32, map: subway, bumpMap: subway, bumpScale: 1.6 }),
    leaf: () => translucent(standard({ roughness: 0.46, side: DoubleSide }), air),
    glass: () =>
      glassy(standard({ roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false })),
    glow: () =>
      screenLit(
        new MeshBasicMaterial({ vertexColors: true, color: new Color(GLOW, GLOW, GLOW) }),
        air
      ),
  }
  const made = new Map<string, Material>()
  return {
    get(finish, lit = false) {
      const key = `${finish}/${lit}`
      let material = made.get(key)
      if (!material) {
        material = make[finish]()
        if (lit && 'color' in material && material.color instanceof Color) {
          material.color.multiplyScalar(LIT)
        }
        made.set(key, material)
      }
      return material
    },
    destroy() {
      for (const material of made.values()) material.dispose()
      made.clear()
      for (const texture of [grain, stone, subway]) texture.dispose()
    },
  }
}
