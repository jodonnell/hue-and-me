import { tileAt, type StoreLayout } from '@/src/sim'
import type { DecorFace } from './artKeys'
import { worldToScreen, type ScreenPoint } from './iso'
import { entranceDoorways, planLamps } from './storeDecor'

/*
 * Faked lighting (Pixi has no lights): planned from the layout alone, in world pixels, so it can be
 * tested without WebGL. `lightViews.ts` draws it: warm glows added over the store under each wall
 * lamp, sunlight through the glass front doors laid on the floor, and a soft shadow where the floor
 * meets the tall back walls.
 */

/** Light timings and strengths (rendering only). */
export const LIGHT_CONFIG = {
  /** Height on the wall of the middle of a lamp's glow, in world pixels. */
  wallGlowZ: 96,
  /** Tiles out from the wall of the middle of a lamp's pool of light on the floor. */
  floorPoolOut: 0.9,
  /**
   * Sunlight comes in through the front doors from high in the south-east: each unit of height
   * up the glass lands this far across the floor (tiles, x then y).
   */
  sunSlope: { x: -0.35, y: -1.1 },
  /** Height of the door glass the sun shines through, in door heights (tiles of throw). */
  sunPanes: { across: 2, up: 3, height: 1.6 },
  /** Depth of the shadow along the foot of the tall walls, in tiles, and its layers. */
  wallShadeDepth: 0.45,
  wallShadeSteps: 5,
} as const

export interface LampLight {
  face: DecorFace
  /** Middle of the glow on the wall face. */
  wall: ScreenPoint
  /** Middle of the pool of light on the floor in front. */
  floor: ScreenPoint
}

/** Where each wall lamp's light falls: on its wall, and on the floor in front of it. */
export function planLampLights(layout: StoreLayout): LampLight[] {
  return planLamps(layout).map(({ face, along }) => {
    const [wx, wy] = face === 'south' ? [along + 0.5, 1] : [1, along + 0.5]
    const out = LIGHT_CONFIG.floorPoolOut
    const [fx, fy] = face === 'south' ? [wx, wy + out] : [wx + out, wy]
    return {
      face,
      wall: worldToScreen(wx, wy, LIGHT_CONFIG.wallGlowZ),
      floor: worldToScreen(fx, fy),
    }
  })
}

/**
 * Patches of sunlight on the floor inside each front doorway: the shapes of the door's glass panes
 * thrown in across the floor. Each patch is a flat [x0, y0, x1, y1, ...] polygon in world pixels.
 */
export function planSunPatches(layout: StoreLayout): number[][] {
  const { across, up, height } = LIGHT_CONFIG.sunPanes
  const slope = LIGHT_CONFIG.sunSlope
  const patches: number[][] = []
  // A point of the doorway's glass, `a` tiles along it and `h` up, lands on the floor here.
  const land = (x: number, y: number, h: number) => {
    const p = worldToScreen(x + slope.x * h, y + slope.y * h)
    return [p.x, p.y]
  }
  for (const door of entranceDoorways(layout)) {
    const panes = door.width * across
    for (let i = 0; i < panes; i++) {
      for (let j = 0; j < up; j++) {
        // Each pane with a margin for its frame.
        const a0 = door.x + (i + 0.1) / across
        const a1 = door.x + (i + 0.9) / across
        const h0 = ((j + 0.08) / up) * height
        const h1 = ((j + 0.92) / up) * height
        patches.push([
          ...land(a0, door.y, h0),
          ...land(a1, door.y, h0),
          ...land(a1, door.y, h1),
          ...land(a0, door.y, h1),
        ])
      }
    }
  }
  return patches
}

/**
 * The floor's edge along the foot of the tall back walls, where it gets a soft shadow: one strip
 * per floor tile against the north wall (row 1) or the west wall (column 1), as the wall-side edge
 * of the tile. `along` runs east (north wall) or south (west wall).
 */
export function planWallShade(layout: StoreLayout): { face: DecorFace; x: number; y: number }[] {
  const strips: { face: DecorFace; x: number; y: number }[] = []
  const floorAt = (x: number, y: number) => {
    const kind = tileAt(layout, x, y)?.kind
    return kind !== undefined && kind !== 'wall'
  }
  for (let x = 1; x < layout.width; x++) {
    if (tileAt(layout, x, 0)?.kind === 'wall' && floorAt(x, 1))
      strips.push({ face: 'south', x, y: 1 })
  }
  for (let y = 1; y < layout.height; y++) {
    if (tileAt(layout, 0, y)?.kind === 'wall' && floorAt(1, y))
      strips.push({ face: 'east', x: 1, y })
  }
  return strips
}
