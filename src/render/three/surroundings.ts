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
import type { Mirror } from './reflections'
import type { WeatherLook } from './weather'

/*
 * The dark ground the store stands on: the light it spills around itself, fading into the page's
 * background, with a soft shadow right under its edge. Rain leaves it wet, with puddles that mirror
 * the store; snow covers it; fog drifts over it.
 */

const REACH = 7
/** Texels to a tile, and how far the light spreads (tiles). */
const DETAIL = 2
const SPREAD = 2.2
/** How far below the store's floor it lies, in tiles. */
export const GROUND_DEPTH = -0.24
/** Half the ground's size, in tiles: past the edge of any view. */
const HORIZON = 60

export interface Surroundings {
  mesh: Mesh
  setLight(color: Color): void
  setWeather(look: WeatherLook, nowMs: number, still: boolean): void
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

export function createSurroundings(layout: StoreLayout, mirror: Mirror): Surroundings {
  const map = spillTexture(layout)
  const light = new Color()
  const [wet, white, fog, time] = [{ value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }]
  const material = new ShaderMaterial({
    // Drawn first and left out of the depth: nothing shades it.
    depthWrite: false,
    uniforms: {
      tSpill: { value: map },
      uGround: { value: new Color(PALETTE.background) },
      uLight: { value: light },
      uSize: { value: new Vector2(layout.width, layout.height) },
      tMirror: mirror.tMirror,
      uMirrorOn: mirror.uMirrorOn,
      uWet: wet,
      uWhite: white,
      uFog: fog,
      uTime: time,
    },
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      varying vec2 vUv;
      varying vec2 vAt;
      varying vec2 vMirror;
      void main() {
        vec3 place = (modelMatrix * vec4(position, 1.0)).xyz;
        vec2 at = place.xz;
        vAt = at;
        // Where the mirror's picture (of a floor at height 0, upside down) has this bit of ground.
        vec4 under = projectionMatrix * viewMatrix * vec4(at.x, -place.y, at.y, 1.0);
        vMirror = vec2(0.5 + 0.5 * under.x, 0.5 - 0.5 * under.y);
        vUv = (at + ${REACH.toFixed(1)}) / (uSize + ${(2 * REACH).toFixed(1)});
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSpill;
      uniform vec3 uGround;
      uniform vec3 uLight;
      uniform sampler2D tMirror;
      uniform float uMirrorOn;
      uniform float uWet;
      uniform float uWhite;
      uniform float uFog;
      uniform float uTime;
      varying vec2 vUv;
      varying vec2 vAt;
      varying vec2 vMirror;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float spill = texture2D(tSpill, vUv).r;
        vec3 lit = uLight * spill * 1.8;
        vec3 color = uGround + lit;
        if (uWet > 0.0) {
          // Puddles here and there; between them the ground only gleams.
          float puddle = smoothstep(0.46, 0.6, noise(vAt * 0.55) * 0.7 + noise(vAt * 1.7) * 0.3);
          vec2 ripple = vec2(noise(vAt * 9.0 + uTime * 0.002), noise(vAt * 9.0 - uTime * 0.002)) - 0.5;
          vec2 at = vMirror + ripple * mix(0.02, 0.006, puddle);
          vec4 seen = vec4(0.0);
          for (int i = -2; i <= 2; i++) {
            seen += textureLod(tMirror, at + vec2(0.0, float(i) * 0.006), 1.5 - puddle) * 0.2;
          }
          float shine = uWet * mix(0.2, 0.62, puddle);
          color = mix(color, color * 0.8 + lit * 0.7, uWet * puddle);
          color = mix(color, seen.rgb / max(seen.a, 0.001), uMirrorOn * shine * seen.a);
        }
        if (uWhite > 0.0) {
          float drift = 0.75 + 0.35 * noise(vAt * 0.6) + 0.12 * noise(vAt * 3.0);
          float glitter = step(0.992, hash(floor(vAt * 26.0))) * 0.5;
          vec3 snow = vec3(0.13, 0.17, 0.26) * drift + lit * (3.2 * drift + glitter);
          color = mix(color, snow, uWhite);
        }
        if (uFog > 0.0) {
          vec2 drift = vec2(uTime * 0.00008, -uTime * 0.00005);
          float bank = noise(vAt * 0.35 + drift) * 0.65 + noise(vAt * 0.9 - drift * 1.7) * 0.35;
          color += (vec3(0.05, 0.065, 0.09) + lit * 1.5) * smoothstep(0.25, 0.8, bank) * uFog;
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  })
  const mesh = new Mesh(new PlaneGeometry(2 * HORIZON, 2 * HORIZON).rotateX(-Math.PI / 2), material)
  mesh.renderOrder = -1
  mesh.position.set(layout.width / 2, GROUND_DEPTH, layout.height / 2)
  return {
    mesh,
    setLight: (color) => light.copy(color),
    setWeather(look, nowMs, still) {
      wet.value = look.wet
      white.value = look.white
      fog.value = look.fog
      time.value = still ? 0 : nowMs % 10_000_000
    },
    destroy() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      map.dispose()
    },
  }
}
