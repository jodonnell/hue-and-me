import { BlurFilter, Container, Graphics, Sprite, Texture, type Renderer } from 'pixi.js'
import type { Ambience } from './lighting'
import { PALETTE } from './palette'

/*
 * The mood drawn over the whole view (screen space, over the 3D store and under the speech bubbles):
 * a vignette, and the dark leaves of plants just in front of the camera.
 */

const VIGNETTE_ALPHA = 0.6
/** Leaves in the top corners: how big (screen pixels), how dark, and how slowly they sway. */
const FOLIAGE_SIZE = 600
const FOLIAGE_ALPHA = 0.85
const FOLIAGE_SWAY = { radians: 0.025, speed: 0.0006 }

export interface AmbientViews {
  layer: Container
  /** Fits the layer to the canvas and sways the leaves (not with `still`). */
  update(width: number, height: number, nowMs: number, still: boolean): void
  /** Darkens the vignette for the time of day. */
  setAmbience(ambience: Ambience): void
  destroy(): void
}

export function createAmbientViews(renderer: Renderer): AmbientViews {
  const layer = new Container()
  const vignetteTexture = drawVignette()
  const vignette = new Sprite(vignetteTexture)
  vignette.alpha = VIGNETTE_ALPHA
  const foliageTexture = drawFoliage(renderer)
  const leftLeaves = new Sprite(foliageTexture)
  const rightLeaves = new Sprite(foliageTexture)
  for (const leaves of [leftLeaves, rightLeaves]) {
    leaves.anchor.set(0.08, 0.08)
    leaves.alpha = FOLIAGE_ALPHA
  }
  layer.addChild(vignette, leftLeaves, rightLeaves)

  return {
    layer,
    update(width, height, nowMs, still) {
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
    },
    setAmbience(ambience) {
      vignette.alpha = Math.min(1, VIGNETTE_ALPHA + (1 - ambience.brightness) * 0.7)
    },
    destroy() {
      layer.destroy({ children: true })
      vignetteTexture.destroy(true)
      foliageTexture.destroy(true)
    },
  }
}

/** A round gradient on a canvas: clear in the middle, darkening to the night colour at the edges. */
function drawVignette(): Texture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const half = size / 2
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half)
    const night = PALETTE.background
    const rgb = `${(night >> 16) & 0xff}, ${(night >> 8) & 0xff}, ${night & 0xff}`
    gradient.addColorStop(0, `rgba(${rgb}, 0)`)
    gradient.addColorStop(0.6, `rgba(${rgb}, 0)`)
    gradient.addColorStop(1, `rgba(${rgb}, 1)`)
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
