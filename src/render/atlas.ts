import { Rectangle, type Renderer, type Texture } from 'pixi.js'
import type { ArtKey } from './artKeys'
import { drawPlaceholder } from './placeholderArt'

/*
 * The one place the renderer gets its images from. Everything else asks the atlas for a frame by
 * `ArtKey` and places a sprite at the frame's anchor, so replacing the placeholder art with sprite
 * sheets (loaded through Pixi's `Assets`, with matching frame names and anchors) means writing a
 * new `ArtAtlas`, not touching the renderer.
 */

/** An image and the point in it (0..1 of its size) that sits on the object's anchor. */
export interface ArtFrame {
  texture: Texture
  anchor: { x: number; y: number }
}

export interface ArtAtlas {
  frame(key: ArtKey): ArtFrame
  /** Frees every texture the atlas created. */
  destroy(): void
}

/** Pixel density placeholder textures are drawn at, so they stay sharp when the camera zooms in. */
const PLACEHOLDER_RESOLUTION = 2
const PADDING = 2

/** An atlas that draws placeholder art in code the first time each key is asked for. */
export function createPlaceholderAtlas(renderer: Renderer): ArtAtlas {
  const frames = new Map<ArtKey, ArtFrame>()
  return {
    frame(key) {
      const cached = frames.get(key)
      if (cached) return cached
      const image = drawPlaceholder(key)
      const bounds = image.getLocalBounds()
      const x = Math.floor(bounds.minX) - PADDING
      const y = Math.floor(bounds.minY) - PADDING
      const width = Math.ceil(bounds.maxX) + PADDING - x
      const height = Math.ceil(bounds.maxY) + PADDING - y
      const texture = renderer.generateTexture({
        target: image,
        frame: new Rectangle(x, y, width, height),
        resolution: PLACEHOLDER_RESOLUTION,
        antialias: true,
      })
      image.destroy({ children: true })
      const frame = { texture, anchor: { x: -x / width, y: -y / height } }
      frames.set(key, frame)
      return frame
    },
    destroy() {
      for (const { texture } of frames.values()) texture.destroy(true)
      frames.clear()
    },
  }
}
