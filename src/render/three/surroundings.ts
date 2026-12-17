import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Texture,
} from 'three'
import { tileAt, type StoreLayout } from '@/src/sim'
import { PALETTE } from '../palette'
import type { Mirror } from './reflections'
import type { WeatherLook } from './weather'
import { SIGN_FADE, SIGN_FADE_GLSL } from './glowSign'

/*
 * The dark ground the store stands on: the light it spills around itself, fading into the page's
 * background, with a soft shadow right under its edge, and the street in front. Rain leaves it wet, with puddles that mirror
 * the store; snow covers it; fog drifts over it.
 */

const REACH = 7
/** Texels to a tile, and how far the light spreads (tiles). */
const DETAIL = 2
const SPREAD = 2.2
/** How far below the store's floor it lies, in tiles. */
export const GROUND_DEPTH = -0.24
/**
 * Across the street from the front of the store, in tiles: kerbs, lanes, the lines of lamps and
 * trees, where on screen the shops' roofs begin (`neighbourhood.ts`), and how far the paving goes.
 */
export const STREET = {
  pavement: 1.6,
  road: 4.9,
  near: 2.42,
  far: 4.08,
  lamps: 5.25,
  trees: 5.85,
  shops: 7.1,
  paved: 22,
} as const

/** The street's own light on the ground, kept by `street.ts`. */
export interface StreetLight {
  /** Each car's headlights: x, z (tiles), which way it's going, and how bright. */
  uCars: { value: [Vector4, Vector4] }
  /** The streetlights: the first one's x, tiles from one to the next, their z, and how bright. */
  uLamps: { value: Vector4 }
  /**
   * The store's glowing sign (`glowSign.ts`): where its letters start and end along the street, the
   * line of its face (tiles), and how bright it is; and its colour, at full glow.
   */
  uSign: { value: Vector4 }
  uSignColor: { value: Color }
}

export const createStreetLight = (): StreetLight => ({
  uCars: { value: [new Vector4(), new Vector4()] },
  uLamps: { value: new Vector4(0, 1, 0, 0) },
  uSign: { value: new Vector4(0, 0, 0, 0) },
  uSignColor: { value: new Color(0.12, 0.75, 0.66) },
})

/** Half the ground's size, in tiles: past the edge of any view. */
export const HORIZON = 60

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

export function createSurroundings(
  layout: StoreLayout,
  mirror: Mirror,
  street: StreetLight
): Surroundings {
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
      uMirrorFit: mirror.uMirrorFit,
      uWet: wet,
      uWhite: white,
      uFog: fog,
      uTime: time,
      ...street,
    },
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      uniform vec4 uMirrorFit;
      varying vec2 vUv;
      varying vec2 vAt;
      varying vec2 vMirror;
      void main() {
        vec3 place = (modelMatrix * vec4(position, 1.0)).xyz;
        vec2 at = place.xz;
        vAt = at;
        // Where the mirror's picture (of a floor at height 0, upside down) has this bit of ground.
        vec4 under = projectionMatrix * viewMatrix * vec4(at.x, -place.y, at.y, 1.0);
        vMirror = vec2(0.5 + 0.5 * under.x, 0.5 - 0.5 * under.y) * uMirrorFit.xy + uMirrorFit.zw;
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
      uniform vec2 uSize;
      uniform vec4 uCars[2];
      uniform vec4 uLamps;
      uniform vec4 uSign;
      uniform vec3 uSignColor;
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
      ${SIGN_FADE_GLSL}
      void main() {
        float spill = texture2D(tSpill, vUv).r;
        vec3 lit = uLight * spill * 1.8;
        // Grass round the store, and in front of it a pavement, a road, and paving over it up to
        // the shops and round the back of them.
        float south = vAt.y - uSize.y;
        float soft = fwidth(south);
        float paved = smoothstep(-0.1, 0.3, south) *
                      (1.0 - smoothstep(0.0, soft, south - ${STREET.paved.toFixed(2)}));
        float road = smoothstep(-soft, 0.0, south - ${STREET.pavement.toFixed(2)}) *
                     (1.0 - smoothstep(0.0, soft, south - ${STREET.road.toFixed(2)}));
        float kerb = 1.0 - smoothstep(0.07, 0.07 + soft, min(abs(south - ${STREET.pavement.toFixed(2)}),
                                                             abs(south - ${STREET.road.toFixed(2)})));
        float along = abs(fract(vAt.x * 0.5) - 0.5) * 2.0;
        float middle = abs(south - ${((STREET.near + STREET.far) / 2).toFixed(2)});
        float dash = (1.0 - smoothstep(0.05, 0.05 + soft, middle)) * step(along, 0.5);
        vec2 slab = abs(fract(vec2(vAt.x, south) / 0.95) - 0.5);
        float joint = smoothstep(0.47, 0.49, max(slab.x, slab.y));
        // How much light each throws back.
        float surface = 0.55 + 0.25 * noise(vAt * 5.0);
        surface = mix(surface, 1.0 - 0.4 * joint, paved);
        surface = mix(surface, 0.5 + 0.12 * noise(vAt * 22.0), road);
        surface += 0.5 * kerb * paved + 1.3 * dash * road;
        vec3 color = uGround * (0.35 + 0.95 * surface) + lit * (0.5 + 0.6 * surface);
        // Streetlights' pools, and the fans of light ahead of cars.
        float away = mod(vAt.x - uLamps.x + uLamps.y * 0.5, uLamps.y) - uLamps.y * 0.5;
        vec2 pool = vec2(away, vAt.y - uLamps.z) / vec2(2.3, 2.0);
        vec3 streetLit = vec3(1.0, 0.72, 0.4) * 0.42 * uLamps.w * exp(-dot(pool, pool));
        for (int i = 0; i < 2; i++) {
          vec4 car = uCars[i];
          float on = (vAt.x - car.x) * car.z;
          float side = (vAt.y - car.y) / (0.4 + 0.3 * max(on, 0.0));
          streetLit += vec3(1.0, 0.92, 0.75) * 0.42 * car.w * smoothstep(-0.1, 0.6, on) *
                       exp(-side * side - max(on, 0.0) * 0.28);
        }
        color += streetLit * surface;
        // The store's sign: a little of its light on the pavement just under it, and (wet) its
        // reflection, drawn down the screen from it and broken up, as a wet road stretches a light's.
        // The camera looks along (1, 0, 1), so the ground in line under a place on the sign has the
        // same x - z.
        float signBack = vAt.y - uSign.z;
        float signAlong = vAt.x - signBack;
        float underSign = uSign.w * step(0.0, signBack) *
                          smoothstep(uSign.x, uSign.x + 0.35, signAlong) *
                          (1.0 - smoothstep(uSign.y - 0.35, uSign.y, signAlong));
        color += uSignColor * underSign * 0.12 * signFade(signBack, ${SIGN_FADE.spill.toFixed(2)}) * surface;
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
          // Streaks down the screen, wavering as the rain ruffles them.
          float streaks = smoothstep(0.25, 0.85, noise(vec2(signAlong * 7.0 + ripple.x * 3.0,
                                                            signBack * 0.9 - uTime * 0.0004)));
          color += uSignColor * underSign * uWet * mix(0.12, 0.55, puddle) * streaks *
                   signFade(signBack, ${SIGN_FADE.reflection.toFixed(2)});
          color = mix(color, color * 0.8 + lit * 0.7, uWet * puddle);
          color = mix(color, seen.rgb / max(seen.a, 0.001), uMirrorOn * shine * seen.a);
        }
        if (uWhite > 0.0) {
          float drift = 0.75 + 0.35 * noise(vAt * 0.6) + 0.12 * noise(vAt * 3.0);
          float glitter = step(0.992, hash(floor(vAt * 26.0))) * 0.5;
          vec3 snow = vec3(0.13, 0.17, 0.26) * drift + lit * (3.2 * drift + glitter);
          // Cars and feet wear it thin on the street.
          snow += streetLit * 1.2;
          color = mix(color, snow, uWhite * (1.0 - 0.6 * road - 0.25 * (paved - road)));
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
