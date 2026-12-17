import {
  CircleGeometry,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type Object3D,
  type Texture,
} from 'three'
import type { IngredientDefinition } from '@/src/sim'
import type { BaseSymbol } from '../baseLook'
import { PITCH, TOWARDS_CAMERA, rise } from './space'
import { brandTexture, symbolTexture } from './textures'

/*
 * The small printed labels on things in the store (ingredient symbols, makers' names), each
 * picture painted once and shared.
 */

export interface Pictures {
  /**
   * An ingredient's symbol on a round label `r` pixels across, turned to the camera in front of
   * something `off` tiles thick standing at (u, v).
   */
  symbol(
    parent: Object3D,
    symbol: IngredientDefinition['symbol'] | BaseSymbol,
    color: number,
    at: { u: number; v: number; z: number; r: number; off: number }
  ): void
  /** A maker's name on a south face: its middle, and how wide it is (tiles). */
  brand(
    parent: Object3D,
    text: string,
    label: boolean,
    at: { u: number; v: number; z: number; width: number }
  ): void
  destroy(): void
}

export function createPictures(): Pictures {
  const made = new Map<string, { material: MeshStandardMaterial; map: Texture }>()
  const material = (key: string, draw: () => Texture) => {
    let entry = made.get(key)
    if (!entry) {
      const map = draw()
      entry = {
        map,
        material: new MeshStandardMaterial({ map, roughness: 0.6, transparent: true }),
      }
      made.set(key, entry)
    }
    return entry.material
  }
  return {
    symbol(parent, symbol, color, { u, v, z, r, off }) {
      const mesh = new Mesh(
        new CircleGeometry(rise(r), 24),
        material(`${symbol}/${color}`, () => symbolTexture(symbol, color))
      )
      // Far enough out that the tilted label's top clears the side it's on.
      const out = (off + rise(r) * Math.sin(PITCH) + 0.01) / Math.SQRT2
      mesh.position.set(u + out, rise(z), v + out)
      mesh.rotation.order = 'YXZ'
      mesh.rotation.y = Math.atan2(TOWARDS_CAMERA.x, TOWARDS_CAMERA.z)
      mesh.rotation.x = -PITCH
      parent.add(mesh)
    },
    brand(parent, text, label, { u, v, z, width }) {
      const mesh = new Mesh(
        new PlaneGeometry(width, width / 4),
        material(`${text}/${label}`, () => brandTexture(text, label))
      )
      mesh.position.set(u, rise(z), v + 0.006)
      mesh.receiveShadow = true
      parent.add(mesh)
    },
    destroy() {
      for (const entry of made.values()) {
        entry.material.dispose()
        entry.map.dispose()
      }
      made.clear()
    },
  }
}
