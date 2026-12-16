import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  type Texture,
} from 'three'
import { tileAt, type StoreLayout } from '@/src/sim'
import { PALETTE } from '../palette'

/*
 * The dark ground the store stands on: the light it spills around itself, fading into the page's
 * background, with a soft shadow right under its edge.
 */

const REACH = 7
/** Texels to a tile, and how far the light spreads (tiles). */
const DETAIL = 2
const SPREAD = 2.2
const DEPTH = -0.24
/** Half the ground's size, in tiles: past the edge of any view. */
const HORIZON = 60

export interface Surroundings {
  mesh: Mesh
  setLight(color: Color): void
  destroy(): void
}

/** The store's outline, blurred: how much of its light reaches each place. */
function spillTexture(layout: StoreLayout): Texture {
  const [w, h] = [(layout.width + 2 * REACH) * DETAIL, (layout.height + 2 * REACH) * DETAIL]
  const sums = new Float32Array(w * h)
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const kind = tileAt(layout, x, y)?.kind
      if (kind === undefined || kind === 'void') continue
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const dx = (i + 0.5) / DETAIL - REACH - x - 0.5
          const dy = (j + 0.5) / DETAIL - REACH - y - 0.5
          sums[j * w + i] += Math.exp(-(dx * dx + dy * dy) / (2 * SPREAD * SPREAD))
        }
      }
    }
  }
  // 1 is far inside the store.
  const full = 2 * Math.PI * SPREAD * SPREAD
  const data = Uint8Array.from(sums, (sum) => Math.round(255 * Math.min(1, sum / full)))
  const map = new DataTexture(data, w, h, RedFormat)
  map.magFilter = map.minFilter = LinearFilter
  map.unpackAlignment = 1
  map.needsUpdate = true
  return map
}

export function createSurroundings(layout: StoreLayout): Surroundings {
  const map = spillTexture(layout)
  const light = new Color()
  const material = new ShaderMaterial({
    // Drawn first and left out of the depth: nothing shades it.
    depthWrite: false,
    uniforms: {
      tSpill: { value: map },
      uGround: { value: new Color(PALETTE.background) },
      uLight: { value: light },
      uSize: { value: new Vector2(layout.width, layout.height) },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      varying vec2 vUv;
      void main() {
        vec2 at = (modelMatrix * vec4(position, 1.0)).xz;
        vUv = (at + ${REACH.toFixed(1)}) / (uSize + ${(2 * REACH).toFixed(1)});
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSpill;
      uniform vec3 uGround;
      uniform vec3 uLight;
      varying vec2 vUv;
      void main() {
        float spill = texture2D(tSpill, vUv).r;
        gl_FragColor = vec4(uGround + uLight * spill * 1.8, 1.0);
      }
    `,
  })
  const mesh = new Mesh(new PlaneGeometry(2 * HORIZON, 2 * HORIZON).rotateX(-Math.PI / 2), material)
  mesh.renderOrder = -1
  mesh.position.set(layout.width / 2, DEPTH, layout.height / 2)
  return {
    mesh,
    setLight: (color) => light.copy(color),
    destroy() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      map.dispose()
    },
  }
}
