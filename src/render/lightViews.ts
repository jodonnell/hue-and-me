import { BlurFilter, Container, Graphics, Sprite, Texture, type Renderer } from 'pixi.js'
import type { StoreLayout } from '@/src/sim'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from './iso'
import {
  LIGHT_CONFIG,
  doorOpenings,
  planLampLights,
  planWallShade,
  sunPatch,
  sunShaft,
  windowOpenings,
  type Ambience,
  type LightOpening,
} from './lighting'
import { hash2 } from './art/materials'
import { WINDOW, planWindows, type Doorway } from './storeDecor'
import { PALETTE } from './palette'

/*
 * Draws the faked lighting planned in `lighting.ts`, in three layers the game view stacks:
 * `floor` (sunlight and the wall's foot shadow, on the floor under everything standing on it),
 * `lights` (lamp glows added over the store) and `ambient` (screen space, over the world: a
 * vignette and the dark leaves of plants just in front of the camera).
 */

/** How a vertical face's horizontal lines slope on screen (2:1 tiles). */
const FACE_SKEW = Math.atan2(TILE_HEIGHT, TILE_WIDTH)

/**
 * Sizes (world pixels) and strengths of the lamp glows: a halo round the shade, a cone of light
 * washing down the wall under it, and the bulb itself.
 */
const WALL_GLOW = { width: 160, height: 120, alpha: 0.5 }
const WALL_CONE = { width: 180, height: 110, alpha: 0.85 }
const BULB_GLOW = { width: 52, height: 22, alpha: 1 }
/** Daylight blooming round a window's glass on the wall: its size against the window's, and strength. */
const WINDOW_BLOOM = { grow: 1.9, alpha: 0.3 }
/** A lamp's reflection in the polished floor: a soft upright streak. */
const REFLECTION = { width: 44, height: 140, alpha: 0.5 }
const FLOOR_POOL = { width: 380, height: 190, alpha: 0.3 }
const SUN_ALPHA = 0.46
const SUN_COLOR = 0xffc870
/** Shafts of sunlight in the air, and the dust in them: how many, how fast, how far they drift. */
const SHAFT_ALPHA = 0.07
const MOTES_PER_SHAFT = 6
const MOTE_SPEED = 0.0007
const MOTE_DRIFT = 5
const VIGNETTE_ALPHA = 0.6
/** Leaves in the top corners: how big (screen pixels), how dark, and how slowly they sway. */
const FOLIAGE_SIZE = 600
const FOLIAGE_ALPHA = 0.85
const FOLIAGE_SWAY = { radians: 0.025, speed: 0.0006 }

export interface Lighting {
  floor: Container
  lights: Container
  /** The lamps' bulbs alight, over the lamps themselves (which are drawn unlit). */
  bulbs: Container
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
  const bulbs = new Container()
  // The lamps' reflections lie on the floor (under everything on it) and dim with the lamps.
  const reflections = new Container()
  const ambient = new Container()
  const glow = radialTexture(false)
  const cone = coneTexture()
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

  // Lamp glows, and the sky's light in the air (shafts and dust), dimmed separately by the day.
  const lampGlows = new Container()
  const sky = new Container()
  const shafts = new Graphics()
  shafts.blendMode = 'add'
  shafts.alpha = SHAFT_ALPHA
  const motes = new Container()
  const windowGlows = new Container()
  windowGlows.blendMode = 'add'
  sky.addChild(windowGlows, shafts, motes)
  lights.addChild(lampGlows, sky)
  let sun: Graphics | null = null
  let sunKey = ''
  let windows: LightOpening[] = []
  // Each mote's home (world pixels) and the shaft it drifts in.
  let moteHomes: { sprite: Sprite; x: number; y: number; seed: number }[] = []

  /**
   * Redraws the sunlight through the windows and the front doors as the doors' leaves slide (only
   * when they move): patches on the floor, shafts in the air, and dust drifting in the shafts.
   */
  function updateSun(doors: readonly { door: Doorway; openness: number }[]): void {
    if (!sun) return
    const key = doors.map((d) => d.openness.toFixed(3)).join(',')
    if (key === sunKey) return
    sunKey = key
    const openings = [...windows, ...doors.flatMap((d) => doorOpenings(d.door, d.openness))]
    sun.clear()
    shafts.clear()
    const patches = sun
    openings.forEach((opening, index) => {
      dappledPatch(patches, sunPatch(opening), index)
      shafts.poly(sunShaft(opening)).fill(SUN_COLOR)
    })
    placeMotes(openings)
  }

  /**
   * Scatters dust motes through the shafts (the same places every time). The sprites are kept
   * and moved (made or destroyed only as the number of motes changes), since the doors redraw
   * the sun every frame while they slide.
   */
  function placeMotes(openings: readonly LightOpening[]): void {
    const sprites = moteHomes.map((mote) => mote.sprite)
    moteHomes = []
    openings.forEach((opening, index) => {
      const shaft = sunShaft(opening)
      const xs = shaft.filter((_, i) => i % 2 === 0)
      const ys = shaft.filter((_, i) => i % 2 === 1)
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const area = (x1 - x0) * (y1 - y0)
      const count = Math.min(MOTES_PER_SHAFT, Math.round(area / 900))
      for (let i = 0, tries = 0; i < count && tries < count * 6; tries++) {
        const x = x0 + (x1 - x0) * hash2(index * 13 + tries, 1.7)
        const y = y0 + (y1 - y0) * hash2(index * 7 + tries, 4.1)
        if (!insidePolygon(shaft, x, y)) continue
        let sprite = sprites[moteHomes.length]
        if (!sprite) {
          sprite = new Sprite({ texture: glow, anchor: 0.5 })
          sprite.tint = 0xfff4d8
          sprite.blendMode = 'add'
          motes.addChild(sprite)
        }
        // As a new mote: where it drifts to is set by `driftMotes`.
        sprite.position.set(0, 0)
        sprite.alpha = 1
        sprite.width = sprite.height = 3 + 3 * hash2(tries, index)
        moteHomes.push({ sprite, x, y, seed: hash2(index, tries) * 1000 })
        i++
      }
    })
    for (const sprite of sprites.slice(moteHomes.length)) sprite.destroy()
  }

  /** Lets the dust drift and twinkle (still with reduced motion). */
  function driftMotes(nowMs: number, still: boolean): void {
    const t = still ? 0 : nowMs
    for (const mote of moteHomes) {
      const phase = t * MOTE_SPEED + mote.seed
      mote.sprite.position.set(
        mote.x + Math.sin(phase) * MOTE_DRIFT,
        mote.y + Math.cos(phase * 0.7) * MOTE_DRIFT - Math.sin(phase * 0.4) * MOTE_DRIFT * 1.5
      )
      mote.sprite.alpha = 0.35 + 0.35 * Math.sin(phase * 1.9)
    }
  }

  function build(layout: StoreLayout): void {
    for (const child of floor.removeChildren()) if (child !== reflections) child.destroy()
    for (const child of lampGlows.removeChildren()) child.destroy()
    for (const child of reflections.removeChildren()) child.destroy()
    for (const child of bulbs.removeChildren()) child.destroy()
    for (const child of windowGlows.removeChildren()) child.destroy()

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
          alpha: 0.075,
        })
      }
    }
    sun = new Graphics()
    sun.alpha = SUN_ALPHA * sunStrength
    sun.blendMode = 'add'
    sunKey = ''
    windows = windowOpenings(layout)
    for (const { face, along } of planWindows(layout)) {
      const a = along + (WINDOW.a0 + WINDOW.a1) / 2
      const z = (WINDOW.z0 + WINDOW.z1) / 2
      const middle = face === 'south' ? worldToScreen(a, 1, z) : worldToScreen(1, a, z)
      const bloom = new Sprite({ texture: glow, anchor: 0.5 })
      bloom.position.set(middle.x, middle.y)
      bloom.width = (WINDOW.a1 - WINDOW.a0) * (TILE_WIDTH / 2) * WINDOW_BLOOM.grow
      bloom.height = (WINDOW.z1 - WINDOW.z0) * WINDOW_BLOOM.grow
      bloom.skew.y = face === 'south' ? FACE_SKEW : -FACE_SKEW
      bloom.tint = SUN_COLOR
      bloom.alpha = WINDOW_BLOOM.alpha
      bloom.blendMode = 'add'
      windowGlows.addChild(bloom)
    }
    floor.addChild(shadeLayer, sun, reflections)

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
      // The cone hangs from its top middle, under the bulb, sloped along the wall.
      const wash = new Sprite({ texture: cone, anchor: { x: 0.5, y: 0 } })
      wash.position.set(lamp.cone.x, lamp.cone.y)
      wash.width = WALL_CONE.width
      wash.height = WALL_CONE.height
      wash.skew.y = wall.skew.y
      wash.alpha = WALL_CONE.alpha
      const bulb = new Sprite({ texture: glow, anchor: 0.5 })
      bulb.position.set(lamp.bulb.x, lamp.bulb.y)
      bulb.width = BULB_GLOW.width
      bulb.height = BULB_GLOW.height
      bulb.alpha = BULB_GLOW.alpha
      // The bulb's glow lights the inside of the shade twice over: a wide warm wash and a hot core.
      const core = new Sprite({ texture: glow, anchor: 0.5 })
      core.position.set(lamp.bulb.x, lamp.bulb.y + 1)
      core.width = BULB_GLOW.width * 0.45
      core.height = BULB_GLOW.height * 0.55
      for (const light of [wall, pool, wash, bulb, core]) {
        light.tint = PALETTE.lampLight
        light.blendMode = 'add'
      }
      core.tint = 0xffffff
      lampGlows.addChild(wall, wash, pool)
      bulbs.addChild(bulb, core)
      if (!lamp.reflection) continue
      const mirror = new Sprite({ texture: glow, anchor: 0.5 })
      mirror.position.set(lamp.reflection.x, lamp.reflection.y)
      mirror.width = REFLECTION.width
      mirror.height = REFLECTION.height
      mirror.alpha = REFLECTION.alpha
      mirror.tint = PALETTE.lampLight
      mirror.blendMode = 'add'
      reflections.addChild(mirror)
    }
  }

  function update(width: number, height: number, nowMs: number, still: boolean): void {
    driftMotes(nowMs, still)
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
    lampGlows.alpha = Math.max(0, Math.min(1, ambience.lamps))
    reflections.alpha = lampGlows.alpha
    bulbs.alpha = lampGlows.alpha
    sunStrength = Math.max(0, ambience.sun)
    sky.alpha = Math.min(1, sunStrength)
    if (sun) sun.alpha = SUN_ALPHA * sunStrength
    vignette.alpha = Math.min(1, VIGNETTE_ALPHA + (1 - ambience.brightness) * 0.7)
  }

  function setEnabled(on: boolean): void {
    floor.visible = on
    lights.visible = on
    bulbs.visible = on
    ambient.visible = on
  }

  return {
    floor,
    lights,
    bulbs,
    ambient,
    build,
    updateSun,
    update,
    setAmbience,
    setEnabled,
    destroy() {
      floor.destroy({ children: true })
      lights.destroy({ children: true })
      bulbs.destroy({ children: true })
      ambient.destroy({ children: true })
      glow.destroy(true)
      cone.destroy(true)
      vignetteTexture.destroy(true)
      foliageTexture.destroy(true)
    },
  }
}

/** Leaf shadows in a patch of sunlight: how many, and their size as shares of the patch. */
const DAPPLES = { count: 7, size: 0.16 }
/** How much of a patch's light is soft (everywhere) and how much falls between the leaves. */
const SOFT_SHARE = 0.35

/**
 * A patch of sunlight on the floor broken up by the shadows of leaves outside: the whole patch
 * faintly, then the rest of its light with leaf-shaped holes cut out. The leaves sit at fixed
 * places across the patch (from `seed`), so the dapples move with it as the doors slide.
 */
function dappledPatch(g: Graphics, patch: readonly number[], seed: number): void {
  g.poly([...patch]).fill({ color: SUN_COLOR, alpha: SOFT_SHARE })
  g.poly([...patch]).fill({ color: SUN_COLOR, alpha: 1 - SOFT_SHARE })
  // A point at (s, t) across the patch's four corners, both 0..1.
  const [x0, y0, x1, y1, x2, y2, x3, y3] = patch
  const at = (s: number, t: number) => ({
    x: (1 - t) * ((1 - s) * x0 + s * x1) + t * ((1 - s) * x3 + s * x2),
    y: (1 - t) * ((1 - s) * y0 + s * y1) + t * ((1 - s) * y3 + s * y2),
  })
  const span = Math.min(Math.hypot(x1 - x0, y1 - y0), Math.hypot(x3 - x0, y3 - y0))
  const r = span * DAPPLES.size
  if (r < 2) return
  for (let i = 0; i < DAPPLES.count; i++) {
    const s = 0.2 + 0.6 * hash2(seed * 17 + i, 2.3)
    const t = 0.2 + 0.6 * hash2(seed * 5 + i, 7.9)
    const p = at(s, t)
    const scale = 0.6 + 0.6 * hash2(i, seed + 1.1)
    g.ellipse(p.x, p.y, r * scale, r * scale * 0.55).cut()
  }
}

/** Whether (x, y) is inside a flat [x0, y0, ...] polygon (even-odd rule). */
function insidePolygon(points: readonly number[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [points[i], points[i + 1], points[j], points[j + 1]]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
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

/**
 * A cone of light on a canvas, narrow at the top middle and widening downwards, brightest under
 * its top and fading towards the bottom. Its sides are soft: it's a stack of ever narrower cones,
 * so the middle gathers the most light.
 */
function coneTexture(): Texture {
  const width = 256
  const height = 192
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const layers = 14
    for (let i = 0; i < layers; i++) {
      const spread = 1 - i / layers
      const top = 14 + 18 * spread
      const bottom = width * (0.3 + 0.7 * spread)
      const gradient = ctx.createLinearGradient(0, 0, 0, height)
      gradient.addColorStop(0, `rgba(255, 255, 255, ${(1.6 / layers).toFixed(3)})`)
      gradient.addColorStop(0.45, `rgba(255, 255, 255, ${(0.7 / layers).toFixed(3)})`)
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.moveTo(width / 2 - top / 2, 0)
      ctx.lineTo(width / 2 + top / 2, 0)
      ctx.lineTo(width / 2 + bottom / 2, height)
      ctx.lineTo(width / 2 - bottom / 2, height)
      ctx.closePath()
      ctx.fill()
    }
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
