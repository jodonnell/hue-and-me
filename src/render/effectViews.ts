import { Graphics, type Container } from 'pixi.js'
import { CONFIG, type Config, type GameState } from '@/src/sim'
import { EFFECTS_CONFIG, createEffectTracker } from './effects'
import { TILE_HEIGHT, TILE_WIDTH } from './iso'
import { PALETTE } from './palette'

/*
 * Draws the marks `effects.ts` works out: sparks at hammer blows, and checkmarks popping up when
 * something is finished (the 3D store draws the rest: cans bouncing, lids going on, paint pouring). They come from a
 * fixed pool of display objects drawn once and only moved, scaled and faded each frame; nothing is
 * allocated per frame.
 *
 * Reduced motion: the sparks become one still star that fades, and the checkmarks appear at full size
 * and fade where they are.
 */

export interface EffectViews {
  /**
   * Draws this frame's marks for `state` at page time `nowMs`, black and white with heavy outlines
   * in high contrast.
   */
  update(state: GameState, nowMs: number, still: boolean, highContrast: boolean): void
  destroy(): void
}

/** Pixel-space projection of a world spot into `out` (as `worldToScreen`, without allocating). */
function project(x: number, y: number, z: number, out: { x: number; y: number }) {
  out.x = ((x - y) * TILE_WIDTH) / 2
  out.y = ((x + y) * TILE_HEIGHT) / 2 - z
  return out
}

const SPARK_COLORS = [0xfff3a0, PALETTE.focus, 0xffffff] as const

/**
 * Draws a spark into `g`: a small four-pointed star around (0, 0); in high contrast white with
 * a black outline.
 */
function drawSpark(g: Graphics, index: number, highContrast: boolean): Graphics {
  const size = EFFECTS_CONFIG.sparks.size
  return g
    .clear()
    .star(0, 0, 4, size, size * 0.4)
    .fill(highContrast ? 0xffffff : SPARK_COLORS[index % SPARK_COLORS.length])
    .stroke(highContrast ? { width: 2.5, color: 0x000000 } : { width: 1.2, color: PALETTE.orange })
}

/**
 * Draws a checkmark badge into `g` around (0, 0): a green disc with a cream tick; in high
 * contrast a black disc with a white tick and a white ring.
 */
function drawCheck(g: Graphics, highContrast: boolean): Graphics {
  const r = EFFECTS_CONFIG.check.radius
  return g
    .clear()
    .circle(0, 0, r)
    .fill(highContrast ? 0x000000 : 0x3fa35b)
    .stroke(highContrast ? { width: 3, color: 0xffffff } : { width: 3, color: PALETTE.ink })
    .moveTo(-r * 0.45, r * 0.02)
    .lineTo(-r * 0.1, r * 0.38)
    .lineTo(r * 0.5, -r * 0.35)
    .stroke({
      width: 4,
      color: highContrast ? 0xffffff : PALETTE.cream,
      cap: 'round',
      join: 'round',
    })
}

/** Ease out with a little overshoot, 0..1 → 0..1. */
function easeOutBack(t: number): number {
  const c = 1.7
  const u = t - 1
  return 1 + (c + 1) * u * u * u + c * u * u
}

export function createEffectViews(layer: Container, config: Config = CONFIG): EffectViews {
  const tracker = createEffectTracker(config)
  const sparkCap = EFFECTS_CONFIG.maxActive * EFFECTS_CONFIG.sparks.count
  const sparks: Graphics[] = []
  const checks: Graphics[] = []
  const point = { x: 0, y: 0 }
  // What the pooled sparks and checkmarks are drawn for (redrawn when high contrast changes).
  let contrast = false

  function spark(index: number): Graphics | null {
    if (index >= sparkCap) return null
    while (sparks.length <= index) {
      const g = drawSpark(new Graphics(), sparks.length, contrast)
      g.visible = false
      layer.addChild(g)
      sparks.push(g)
    }
    return sparks[index]
  }

  function check(index: number): Graphics {
    while (checks.length <= index) {
      const g = drawCheck(new Graphics(), contrast)
      g.visible = false
      g.zIndex = Number.MAX_SAFE_INTEGER - 4
      layer.addChild(g)
      checks.push(g)
    }
    return checks[index]
  }

  return {
    update(state, nowMs, still, highContrast) {
      if (highContrast !== contrast) {
        contrast = highContrast
        sparks.forEach((g, i) => drawSpark(g, i, contrast))
        for (const g of checks) drawCheck(g, contrast)
      }
      const active = tracker.update(state, nowMs)
      let sparkIndex = 0
      let checkIndex = 0
      const { sparks: sparkSpec, check: checkSpec } = EFFECTS_CONFIG
      for (let a = 0; a < active.length; a++) {
        const { event, startMs } = active[a]
        const elapsed = nowMs - startMs
        // (The 3D store moves the can and its lid.)
        if (event.kind === 'bounce' || event.kind === 'shut') continue
        if (event.kind === 'sparks') {
          const k = elapsed / sparkSpec.durationMs
          project(event.spot.x, event.spot.y, event.spot.z, point)
          if (still) {
            // One still star where the mallet struck, fading.
            const g = spark(sparkIndex++)
            if (!g) continue
            g.visible = true
            g.position.set(point.x, point.y)
            g.zIndex = point.y
            g.scale.set(1.6)
            g.alpha = 1 - k
            continue
          }
          for (let i = 0; i < sparkSpec.count; i++) {
            const g = spark(sparkIndex++)
            if (!g) break
            // A fan of sparks thrown out to both sides, falling back (the same every time).
            const side = i % 2 === 0 ? -1 : 1
            const angle = -Math.PI / 2 + side * (0.6 + 0.9 * (Math.floor(i / 2) / sparkSpec.count))
            const speed = sparkSpec.speed * (0.7 + 0.6 * (((i * 37) % 7) / 6))
            const x = Math.cos(angle) * speed * elapsed
            const y =
              Math.sin(angle) * speed * elapsed * 0.8 + 0.5 * sparkSpec.gravity * elapsed * elapsed
            g.visible = true
            g.position.set(point.x + x, point.y + y)
            g.zIndex = point.y
            g.scale.set(1 - 0.5 * k)
            g.alpha = 1 - k * k
          }
        } else {
          const g = check(checkIndex++)
          const k = elapsed / checkSpec.durationMs
          const pop = Math.min(1, elapsed / checkSpec.popMs)
          project(event.spot.x, event.spot.y, event.spot.z, point)
          g.visible = true
          g.scale.set(still ? 1 : 0.3 + 0.7 * easeOutBack(pop))
          g.position.set(
            point.x + EFFECTS_CONFIG.checkSide,
            point.y - (still ? 0 : k * checkSpec.rise)
          )
          g.alpha =
            k < checkSpec.fadeFrom
              ? 1
              : Math.max(0, 1 - (k - checkSpec.fadeFrom) / (1 - checkSpec.fadeFrom))
        }
      }
      for (let i = sparkIndex; i < sparks.length; i++) sparks[i].visible = false
      for (let i = checkIndex; i < checks.length; i++) checks[i].visible = false
    },
    destroy() {
      for (const g of sparks) g.destroy()
      for (const g of checks) g.destroy()
      sparks.length = 0
      checks.length = 0
    },
  }
}
