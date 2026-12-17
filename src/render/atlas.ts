import { Rectangle, Texture, type Renderer } from 'pixi.js'
import type { ArtKey } from './artKeys'
import { drawArt } from './art/drawArt'

/*
 * The one place the renderer gets its images from. Everything else asks the atlas for a frame by
 * `ArtKey` and places a sprite at the frame's anchor, so replacing the art drawn in code with sprite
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

/** Pixel density the textures are drawn at, so they stay sharp when the camera zooms in. */
const ART_RESOLUTION = 2
const PADDING = 2

/**
 * An atlas that draws the art in code (`art/drawArt.ts`) the first time each key is asked for. With
 * `unseen` (under the 3D store) its images are only the right size, with nothing in them: painting
 * them would hold the game up whenever a customer or a can came in.
 */
export function createArtAtlas(renderer: Renderer, unseen = false): ArtAtlas {
  const frames = new Map<ArtKey, ArtFrame>()
  return {
    frame(key) {
      const cached = frames.get(key)
      if (cached) return cached
      const image = drawArt(key)
      const bounds = image.getLocalBounds()
      const x = Math.floor(bounds.minX) - PADDING
      const y = Math.floor(bounds.minY) - PADDING
      const width = Math.ceil(bounds.maxX) + PADDING - x
      const height = Math.ceil(bounds.maxY) + PADDING - y
      const texture = unseen
        ? new Texture({
            source: Texture.EMPTY.source,
            frame: new Rectangle(0, 0, 1, 1),
            orig: new Rectangle(0, 0, width, height),
          })
        : renderer.generateTexture({
            target: image,
            frame: new Rectangle(x, y, width, height),
            resolution: ART_RESOLUTION,
            antialias: true,
          })
      image.destroy({ children: true })
      const frame = { texture, anchor: { x: -x / width, y: -y / height } }
      frames.set(key, frame)
      return frame
    },
    destroy() {
      for (const { texture } of frames.values()) texture.destroy(!unseen)
      frames.clear()
    },
  }
}
