import {
  DataTexture,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Color,
} from 'three'
import { tileAt, type StoreLayout } from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'
import { TOWARDS_CAMERA, rise } from './space'
import { GROUND_DEPTH } from './surroundings'
import type { WeatherLook } from './weather'

/*
 * Rain and snow falling round the store, and the rain's splashes on the ground. The store is drawn
 * without its roof, so nothing falls inside it, nor anywhere that would be seen in front of it:
 * players always see their work.
 */

/** How far round the store it falls, and from how high (tiles). */
const ROUND = 9
const HIGH = 7
const MOST = { rain: 3600, snow: 2600, splashes: 600 } as const

export interface Precipitation {
  group: Group
  update(look: WeatherLook, light: Color, nowMs: number, still: boolean): void
  destroy(): void
}

/** A number 0 up to 1 with nothing to do with its neighbours'. */
function scatter(n: number, salt: number): number {
  const wave = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453
  return wave - Math.floor(wave)
}

/** Where the store is, a texel a tile with a tile's margin: 1 inside. */
function insideMap(layout: StoreLayout): DataTexture {
  const [w, h] = [layout.width + 2, layout.height + 2]
  const data = new Uint8Array(w * h)
  for (let y = -1; y <= layout.height; y++) {
    for (let x = -1; x <= layout.width; x++) {
      const near = [-1, 0, 1].some((dy) =>
        [-1, 0, 1].some((dx) => {
          const kind = tileAt(layout, x + dx, y + dy)?.kind
          return kind !== undefined && kind !== 'void'
        })
      )
      data[(y + 1) * w + x + 1] = near ? 255 : 0
    }
  }
  const map = new DataTexture(data, w, h, RedFormat)
  map.magFilter = map.minFilter = LinearFilter
  map.unpackAlignment = 1
  map.needsUpdate = true
  return map
}

/** Shared by everything that falls: where each one is, and whether the store is behind it. */
const FALLING = /* glsl */ `
  attribute vec4 aSeed;
  uniform sampler2D tInside;
  uniform vec2 uStore;
  uniform vec3 uTowards;
  uniform float uTime;
  uniform float uAmount;
  bool within(vec2 at) {
    vec2 uv = (at + 1.0) / (uStore + 2.0);
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return false;
    return texture2D(tInside, uv).r > 0.4;
  }
  // Looks on past a place to the ground, stopping at anything as tall as a wall.
  bool hidesStore(vec3 at) {
    for (int i = 0; i <= 6; i++) {
      float y = ${rise(ART_HEIGHTS.backWall).toFixed(3)} * float(i) / 6.0;
      if (y <= at.y + 0.01 && within(at.xz - uTowards.xz * (at.y - y) / uTowards.y)) return true;
    }
    return within(at.xz);
  }
  vec2 spot() {
    return aSeed.xy * (uStore + ${(2 * ROUND).toFixed(1)}) - ${ROUND.toFixed(1)};
  }
`
const GONE = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'

export function createPrecipitation(layout: StoreLayout): Precipitation {
  const map = insideMap(layout)
  const shared = {
    tInside: { value: map },
    uStore: { value: new Vector2(layout.width, layout.height) },
    uTowards: { value: new Vector3(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z) },
    uTime: { value: 0 },
    uLight: { value: new Vector3() },
  }
  // The same scatter every time: evenly spread over the ground, at any height and speed.
  const seeds = (count: number) =>
    new InstancedBufferAttribute(
      Float32Array.from({ length: count * 4 }, (_, i) => {
        const n = Math.floor(i / 4) + 1
        const part = i % 4
        return part < 2 ? (n * [0.7548776662, 0.5698402909][part]) % 1 : scatter(n, part)
      }),
      4
    )
  const scattered = (count: number, base: PlaneGeometry) => {
    const geometry = new InstancedBufferGeometry()
    geometry.index = base.index
    geometry.setAttribute('position', base.getAttribute('position'))
    geometry.setAttribute('uv', base.getAttribute('uv'))
    geometry.setAttribute('aSeed', seeds(count))
    geometry.instanceCount = count
    return geometry
  }
  const make = (count: number, flat: boolean, vertexShader: string, fragmentShader: string) => {
    const shape = new PlaneGeometry(1, 1)
    if (flat) shape.rotateX(-Math.PI / 2)
    const uniforms = { ...shared, uAmount: { value: 0 } }
    const material = new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      vertexShader,
      fragmentShader,
    })
    const mesh = new Mesh(scattered(count, shape), material)
    mesh.frustumCulled = false
    mesh.renderOrder = 7
    return { mesh, uniforms, material }
  }

  const rain = make(
    MOST.rain,
    false,
    /* glsl */ `
      ${FALLING}
      varying vec2 vUv;
      varying float vNear;
      void main() {
        vUv = uv;
        vec2 from = spot();
        float fall = fract(aSeed.z + uTime * (0.0011 + 0.0004 * aSeed.w));
        vec3 at = vec3(from.x + fall * 0.5, ${HIGH.toFixed(1)} * (1.0 - fall), from.y - fall * 0.3);
        if (aSeed.w > uAmount || hidesStore(at)) { ${GONE} return; }
        vNear = 1.0 - smoothstep(0.0, ${ROUND.toFixed(1)}, distance(at.xz, clamp(at.xz, vec2(0.0), uStore)));
        // A thin streak along the way it falls, turned to the camera.
        vec3 along = normalize(vec3(0.5, -${HIGH.toFixed(1)}, -0.3));
        vec3 across = normalize(cross(along, uTowards));
        at += along * position.y * (0.45 + 0.3 * aSeed.x) + across * position.x * 0.02;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }
    `,
    /* glsl */ `
      uniform vec3 uLight;
      varying vec2 vUv;
      varying float vNear;
      void main() {
        float body = smoothstep(0.0, 0.7, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
        vec3 color = vec3(0.34, 0.42, 0.56) + uLight * 1.6 * vNear;
        gl_FragColor = vec4(color, body * (0.22 + 0.3 * vNear));
      }
    `
  )
  const snow = make(
    MOST.snow,
    false,
    /* glsl */ `
      ${FALLING}
      varying vec2 vUv;
      varying float vNear;
      void main() {
        vUv = uv;
        vec2 from = spot();
        float fall = fract(aSeed.z + uTime * (0.00009 + 0.00006 * aSeed.w));
        float turn = uTime * 0.0007 + aSeed.x * 40.0;
        vec3 at = vec3(from.x + 0.35 * sin(turn), ${HIGH.toFixed(1)} * (1.0 - fall),
                       from.y + 0.3 * cos(turn * 0.8));
        if (aSeed.w > uAmount || hidesStore(at)) { ${GONE} return; }
        vNear = 1.0 - smoothstep(0.0, ${ROUND.toFixed(1)}, distance(at.xz, clamp(at.xz, vec2(0.0), uStore)));
        vec4 seen = viewMatrix * vec4(at, 1.0);
        seen.xy += position.xy * (0.05 + 0.1 * aSeed.y * aSeed.y);
        gl_Position = projectionMatrix * seen;
      }
    `,
    /* glsl */ `
      uniform vec3 uLight;
      varying vec2 vUv;
      varying float vNear;
      void main() {
        float flake = smoothstep(0.5, 0.15, length(vUv - 0.5));
        gl_FragColor = vec4(vec3(0.8, 0.88, 1.0) + uLight * 2.2 * vNear, flake * 0.85);
      }
    `
  )
  const splashes = make(
    MOST.splashes,
    true,
    /* glsl */ `
      ${FALLING}
      varying vec2 vUv;
      varying float vAge;
      varying float vNear;
      void main() {
        vUv = uv;
        float run = uTime * 0.0016 + aSeed.z;
        vAge = fract(run);
        // Somewhere else each time.
        vec2 from = fract(aSeed.xy + floor(run) * vec2(0.37, 0.61)) *
                    (uStore + ${(2 * ROUND).toFixed(1)}) - ${ROUND.toFixed(1)};
        vec3 at = vec3(from.x, ${(GROUND_DEPTH + 0.01).toFixed(3)}, from.y);
        if (aSeed.w > uAmount || within(at.xz)) { ${GONE} return; }
        vNear = 1.0 - smoothstep(0.0, ${ROUND.toFixed(1)}, distance(at.xz, clamp(at.xz, vec2(0.0), uStore)));
        at += position * (0.08 + 0.3 * vAge);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }
    `,
    /* glsl */ `
      uniform vec3 uLight;
      varying vec2 vUv;
      varying float vAge;
      varying float vNear;
      void main() {
        float off = abs(length(vUv - 0.5) - 0.4);
        float ring = 1.0 - smoothstep(0.02, 0.1, off);
        gl_FragColor = vec4(vec3(0.3, 0.38, 0.52) + uLight * 2.0 * vNear, ring * (1.0 - vAge) * 0.5);
      }
    `
  )
  // On the ground, behind all else.
  splashes.mesh.renderOrder = 0
  const parts = [rain, snow, splashes]
  const group = new Group()
  group.add(...parts.map((part) => part.mesh))

  return {
    group,
    update(look, light, nowMs, still) {
      // Still, what falls hangs where it is. (Wrapped, for a shader's coarse counting.)
      shared.uTime.value = still ? 0 : nowMs % 10_000_000
      shared.uLight.value.set(light.r, light.g, light.b)
      rain.uniforms.uAmount.value = look.rain
      snow.uniforms.uAmount.value = look.snow
      splashes.uniforms.uAmount.value = still ? 0 : look.rain
      for (const { mesh, uniforms } of parts) mesh.visible = uniforms.uAmount.value > 0.01
    },
    destroy() {
      group.removeFromParent()
      for (const { mesh, material } of parts) {
        mesh.geometry.dispose()
        material.dispose()
      }
      map.dispose()
    },
  }
}
