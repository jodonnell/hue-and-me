import { BlurFilter, Container, Graphics, Sprite, Texture, type Renderer } from 'pixi.js'
import type { StoreLayout } from '@/src/sim'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from './iso'
import { LIGHT_CONFIG, planLampLights, planWallShade, sunPatches, type Ambience } from './lighting'
import type { Doorway } from './storeDecor'
import { PALETTE } from './palette'

/*
 * Draws the faked lighting planned in `lighting.ts`, in three layers the game view stacks:
 * `floor` (sunlight and the wall's foot shadow, on the floor under everything standing on it),
 * `lights` (lamp glows added over the store) and `ambient` (screen space, over the world: a
 * vignette and the dark leaves of plants just in front of the camera).
 */

/** How a vertical face's horizontal lines slope on screen (2:1 tiles). */
const FACE_SKEW = Math.atan2(TILE_HEIGHT, TILE_WIDTH)

/** Sizes (world pixels) and strengths of the lamp glows. */
const WALL_GLOW = { width: 220, height: 210, alpha: 0.62 }
const FLOOR_POOL = { width: 380, height: 190, alpha: 0.3 }
const SUN_ALPHA = 0.24
const VIGNETTE_ALPHA = 0.6
/** Leaves in the top corners: how big (screen pixels), how dark, and how slowly they sway. */
const FOLIAGE_SIZE = 600
const FOLIAGE_ALPHA = 0.85
const FOLIAGE_SWAY = { radians: 0.025, speed: 0.0006 }

export interface Lighting {
  floor: Container
  lights: Container
  ambient: Container
  /** Lays the lights out for a new layout. */
  build(layout: StoreLayout): void
  /** Sunlight through the front doors, `openness` 0 shut .. 1 open (as the doors slide). */
  updateSun(doors: readonly { door: Doorway; openness: number }[]): void
  /** Fits the screen-space layer to the canvas and sways the leaves (not with `still`). */
  update(width: number, height: number, nowMs: number, still: boolean): void
  /** Dims or brightens the lamps, the sun and the vignette for the time of day. */
  setAmbience(ambience: Ambience): void
  /** Turns the mood lighting off (high contrast), or back on. */
  setEnabled(on: boolean): void
  destroy(): void
}

export function createLighting(renderer: Renderer): Lighting {
  const floor = new Container()
  const lights = new Container()
  const ambient = new Container()
  const glow = radialTexture(false)
  const vignetteTexture = radialTexture(true)
  const vignette = new Sprite(vignetteTexture)
  vignette.alpha = VIGNETTE_ALPHA
  const foliageTexture = drawFoliage(renderer)
  const leftLeaves = new Sprite(foliageTexture)
  const rightLeaves = new Sprite(foliageTexture)
  for (const leaves of [leftLeaves, rightLeaves]) {
    leaves.anchor.set(0.08, 0.08)
    leaves.alpha = FOLIAGE_ALPHA
  }
  ambient.addChild(vignette, leftLeaves, rightLeaves)

  let sun: Graphics | null = null
  let sunKey = ''

  /** Redraws the sunlight through the front doors as their leaves slide (only when they move). */
  function updateSun(doors: readonly { door: Doorway; openness: number }[]): void {
    if (!sun) return
    const key = doors.map((d) => d.openness.toFixed(3)).join(',')
    if (key === sunKey) return
    sunKey = key
    sun.clear()
    for (const { door, openness } of doors) {
      for (const patch of sunPatches(door, openness)) sun.poly(patch).fill(0xffe2a8)
    }
  }

  function build(layout: StoreLayout): void {
    for (const child of floor.removeChildren()) child.destroy()
    for (const child of lights.removeChildren()) child.destroy()

    const shadeLayer = new Graphics()
    const { wallShadeDepth: depth, wallShadeSteps: steps } = LIGHT_CONFIG
    for (const strip of planWallShade(layout)) {
      for (let i = 1; i <= steps; i++) {
        const d = (depth * i) / steps
        const [u0, v0, u1, v1] =
          strip.face === 'south'
            ? [strip.x, strip.y, strip.x + 1, strip.y + d]
            : [strip.x, strip.y, strip.x + d, strip.y + 1]
        const corners = [
          worldToScreen(u0, v0),
          worldToScreen(u1, v0),
          worldToScreen(u1, v1),
          worldToScreen(u0, v1),
        ]
        shadeLayer.poly(corners.flatMap((c) => [c.x, c.y])).fill({
          color: PALETTE.shadow,
          alpha: 0.07,
        })
      }
    }
    sun = new Graphics()
    sun.alpha = SUN_ALPHA * sunStrength
    sun.blendMode = 'add'
    sunKey = ''
    floor.addChild(shadeLayer, sun)

    for (const lamp of planLampLights(layout)) {
      const wall = new Sprite({ texture: glow, anchor: 0.5 })
      wall.position.set(lamp.wall.x, lamp.wall.y)
      wall.width = WALL_GLOW.width
      wall.height = WALL_GLOW.height
      wall.skew.y = lamp.face === 'south' ? FACE_SKEW : -FACE_SKEW
      const pool = new Sprite({ texture: glow, anchor: 0.5 })
      pool.position.set(lamp.floor.x, lamp.floor.y)
      pool.width = FLOOR_POOL.width
      pool.height = FLOOR_POOL.height
      wall.alpha = WALL_GLOW.alpha
      pool.alpha = FLOOR_POOL.alpha
      for (const light of [wall, pool]) {
        light.tint = PALETTE.lampLight
        light.blendMode = 'add'
      }
      lights.addChild(wall, pool)
    }
  }

  function update(width: number, height: number, nowMs: number, still: boolean): void {
    vignette.position.set(-width * 0.1, -height * 0.1)
    vignette.width = width * 1.2
    vignette.height = height * 1.2
    const scale = Math.max(0.6, Math.min(1.2, Math.min(width, height) / 900))
    const sway = still ? 0 : Math.sin(nowMs * FOLIAGE_SWAY.speed) * FOLIAGE_SWAY.radians
    leftLeaves.position.set(0, 0)
    leftLeaves.scale.set(scale)
    leftLeaves.rotation = sway
    rightLeaves.position.set(width, 0)
    rightLeaves.scale.set(-scale * 0.9, scale * 0.9)
    rightLeaves.rotation = -sway * 0.8
  }

  let sunStrength = 1
  function setAmbience(ambience: Ambience): void {
    lights.alpha = Math.max(0, Math.min(1, ambience.lamps))
    sunStrength = Math.max(0, ambience.sun)
    if (sun) sun.alpha = SUN_ALPHA * sunStrength
    vignette.alpha = Math.min(1, VIGNETTE_ALPHA + (1 - ambience.brightness) * 0.7)
  }

  function setEnabled(on: boolean): void {
    floor.visible = on
    lights.visible = on
    ambient.visible = on
  }

  return {
    floor,
    lights,
    ambient,
    build,
    updateSun,
    update,
    setAmbience,
    setEnabled,
    destroy() {
      floor.destroy({ children: true })
      lights.destroy({ children: true })
      ambient.destroy({ children: true })
      glow.destroy(true)
      vignetteTexture.destroy(true)
      foliageTexture.destroy(true)
    },
  }
}

/**
 * A soft round gradient on a canvas: white in the middle fading out (a glow), or with `vignette`
 * clear in the middle darkening to the night colour at the edges.
 */
function radialTexture(vignette: boolean): Texture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const half = size / 2
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half)
    if (vignette) {
      const night = PALETTE.background
      const rgb = `${(night >> 16) & 0xff}, ${(night >> 8) & 0xff}, ${night & 0xff}`
      gradient.addColorStop(0, `rgba(${rgb}, 0)`)
      gradient.addColorStop(0.6, `rgba(${rgb}, 0)`)
      gradient.addColorStop(1, `rgba(${rgb}, 1)`)
    } else {
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
      gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)')
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
    }
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  return Texture.from(canvas)
}

/** Leaves, as fractions of the foliage's size: where each sits, how long, and its angle. */
const LEAVES: { x: number; y: number; length: number; angle: number; lit: boolean }[] = [
  { x: 0.05, y: 0.08, length: 0.3, angle: 0.5, lit: false },
  { x: 0.2, y: 0.02, length: 0.26, angle: 0.15, lit: false },
  { x: 0.02, y: 0.3, length: 0.26, angle: 1.0, lit: false },
  { x: 0.3, y: 0.12, length: 0.2, angle: 0.65, lit: true },
  { x: 0.12, y: 0.22, length: 0.22, angle: 0.85, lit: true },
  { x: 0.38, y: 0.0, length: 0.18, angle: 0.25, lit: false },
  { x: 0.0, y: 0.48, length: 0.18, angle: 1.25, lit: true },
  { x: 0.45, y: 0.08, length: 0.14, angle: 0.5, lit: true },
  { x: 0.24, y: 0.3, length: 0.16, angle: 0.9, lit: true },
  { x: 0.52, y: 0.02, length: 0.13, angle: 0.3, lit: false },
  { x: 0.08, y: 0.4, length: 0.17, angle: 1.1, lit: false },
  { x: 0.34, y: 0.22, length: 0.12, angle: 0.7, lit: false },
]

/** Out-of-focus leaves for a top corner, drawn once, blurred, into a texture. */
function drawFoliage(renderer: Renderer): Texture {
  const g = new Graphics()
  const s = FOLIAGE_SIZE
  for (const leaf of LEAVES) {
    const x = leaf.x * s
    const y = leaf.y * s
    const length = leaf.length * s
    const tipX = x + Math.cos(leaf.angle) * length
    const tipY = y + Math.sin(leaf.angle) * length
    // A leaf: two curves from stem to tip, bulging either side of the line between them.
    const nx = -Math.sin(leaf.angle) * length * 0.28
    const ny = Math.cos(leaf.angle) * length * 0.28
    const mx = (x + tipX) / 2
    const my = (y + tipY) / 2
    g.moveTo(x, y)
      .quadraticCurveTo(mx + nx, my + ny, tipX, tipY)
      .quadraticCurveTo(mx - nx, my - ny, x, y)
      .fill(leaf.lit ? 0x6f7a2e : 0x161d1a)
  }
  // Stems joining the leaves back to the corner.
  for (const leaf of LEAVES) {
    g.moveTo(-10, -10).lineTo(leaf.x * s, leaf.y * s)
  }
  g.stroke({ width: 5, color: 0x161d1a })
  g.filters = [new BlurFilter({ strength: 5, quality: 3 })]
  const texture = renderer.generateTexture({ target: g, resolution: 1 })
  g.destroy()
  return texture
}
