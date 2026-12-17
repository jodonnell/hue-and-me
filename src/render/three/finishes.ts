import {
  Vector3,
  Vector4,
  type Material,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
} from 'three'
import { MIST_GLSL } from './mist'

/*
 * What sets the store's materials apart close up, added to three.js's own shaders: brushed steel,
 * edges on glass, and light through leaves. Each is a few sums per pixel, with no extra drawing.
 */

/** The most people who stir the plants they pass at once. */
export const MOST_STIRRING = 6

/** What moves the materials: the weather, and people walking by. Shared by them all. */
export interface Air {
  /** How deep snow lies outdoors (0..1). */
  uSnow: { value: number }
  uWind: { value: number }
  /** Time in ms, which stands still with reduced motion. */
  uTime: { value: number }
  /** Whether light sweeps down the screens (0 or 1). */
  uSweep: { value: number }
  /** Where people are walking (x, z in tiles), and how briskly (0..1). */
  uWalkers: { value: Vector3[] }
}

export const createAir = (): Air => ({
  uSnow: { value: 0 },
  uWind: { value: 0 },
  uTime: { value: 0 },
  uSweep: { value: 0 },
  uWalkers: { value: Array.from({ length: MOST_STIRRING }, () => new Vector3()) },
})

/** Adds GLSL to a material's fragment shader, after the named chunks. `key` names the result. */
function extend<M extends Material>(
  material: M,
  key: string,
  functions: string,
  after: Record<string, string>,
  uniforms: Record<string, { value: unknown }> = {}
): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    let code = shader.fragmentShader.replace('#include <common>', `#include <common>\n${functions}`)
    for (const [chunk, extra] of Object.entries(after)) {
      code = code.replace(`#include <${chunk}>`, `#include <${chunk}>\n${extra}`)
    }
    shader.fragmentShader = code
  }
  material.customProgramCacheKey = () => key
  return material
}

/** Where a pixel is in the store (tiles), and the way its surface faces there. */
export const PLACE = /* glsl */ `
  vec3 placeOf(vec3 viewPosition) {
    return (-viewPosition - viewMatrix[3].xyz) * mat3(viewMatrix);
  }
  vec3 worldOf(vec3 direction) {
    return direction * mat3(viewMatrix);
  }
`

/** Steel brushed along its length: fine lines that catch the light and stretch its highlights. */
export function brushed(material: MeshStandardMaterial): MeshStandardMaterial {
  return extend(
    material,
    'brushed',
    /* glsl */ `${PLACE}
      float lineHash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float lineNoise(float n) {
        float f = fract(n);
        return mix(lineHash(floor(n)), lineHash(floor(n) + 1.0), f * f * (3.0 - 2.0 * f)) - 0.5;
      }`,
    {
      normal_fragment_maps: /* glsl */ `
        {
          vec3 place = placeOf(vViewPosition);
          vec3 facing = worldOf(normal);
          // Tops are brushed one way across, sides round and round.
          bool top = abs(facing.y) > 0.7;
          float line = (top ? place.z : place.y) * 70.0;
          // Lines finer than a pixel would only shimmer.
          float seen = 1.0 - smoothstep(0.35, 0.9, fwidth(line));
          float rough = (lineNoise(line) + 0.5 * lineNoise(line * 2.3)) * seen;
          vec3 across = top ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          normal = normalize(normal + mat3(viewMatrix) * across * rough * 0.3);
          diffuseColor.rgb *= 1.0 + 0.16 * rough;
        }`,
    }
  )
}

/**
 * Mist on a flat pane facing south (6.2): how misted it is, and where it is in the store (its west
 * edge and bottom, and its width and height, in tiles).
 */
export interface PaneMist {
  uMist: { value: number }
  uPane: { value: Vector4 }
}

/**
 * Glass: nearly nothing seen straight through, bright where it curves away, a band of sky on it.
 * With `mist`, a pane that mists up round its edges.
 */
export function glassy(material: MeshStandardMaterial, mist?: PaneMist): MeshStandardMaterial {
  const misted = /* glsl */ `
        {
          vec2 across = (place.xy - uPane.xy) / uPane.zw;
          float mist = uMist > 0.0 ? mistAt(across, uMist) : 0.0;
          vec3 fogged = vec3(0.84, 0.88, 0.9) * min(1.0, dot(outgoingLight, vec3(0.4)) + 0.3);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogged, mist);
          gl_FragColor.a = max(gl_FragColor.a, mist * 0.75 * opacity / 0.32);
        }`
  return extend(
    material,
    mist ? 'glassyMisted' : 'glassy',
    mist ? `${PLACE}\nuniform float uMist;\nuniform vec4 uPane;\n${MIST_GLSL}` : PLACE,
    {
      opaque_fragment: /* glsl */ `
      {
        float edge = pow(max(0.0, 1.0 - abs(normal.z)), 2.5);
        vec3 place = placeOf(vViewPosition);
        // Flat panes have no edges to catch the light, so they get slanting bands of it.
        float slant = fract((place.x + place.z) * 1.1 - place.y * 1.5);
        float band = smoothstep(0.3, 0.36, slant) * (1.0 - smoothstep(0.5, 0.56, slant)) +
                     0.6 * smoothstep(0.62, 0.65, slant) * (1.0 - smoothstep(0.68, 0.71, slant));
        float lit = min(1.0, dot(outgoingLight, vec3(0.5)) + 0.15);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.86, 1.0, 0.98) * lit, min(1.0, edge + band * 0.4));
        gl_FragColor.a = min(0.9, gl_FragColor.a + edge * 0.5 + band * 0.1 * lit);${mist ? misted : ''}
      }`,
    },
    mist ? { uMist: mist.uMist, uPane: mist.uPane } : {}
  )
}

/** Tops left out in the weather: snow settles on them. */
export function snowed(material: MeshStandardMaterial, air: Air): MeshStandardMaterial {
  return extend(
    material,
    'snowed',
    /* glsl */ `${PLACE}
      uniform float uSnow;
      float flake(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float drift(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(flake(i), flake(i + vec2(1.0, 0.0)), f.x),
                   mix(flake(i + vec2(0.0, 1.0)), flake(i + vec2(1.0, 1.0)), f.x), f.y);
      }`,
    {
      normal_fragment_maps: /* glsl */ `
        if (uSnow > 0.0 && worldOf(normal).y > 0.7) {
          vec2 at = placeOf(vViewPosition).xz;
          float deep = 0.65 * drift(at * 1.7) + 0.35 * drift(at * 6.0);
          float cover = smoothstep(0.1, 0.4, deep + uSnow - 0.8) * uSnow;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.9, 1.0) * (0.86 + 0.2 * deep), cover);
        }`,
    },
    { uSnow: air.uSnow }
  )
}

/** Screens and little lights: a soft band of light passes over them now and then. */
export function screenLit(material: MeshBasicMaterial, air: Air): MeshBasicMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = air.uTime
    shader.uniforms.uSweep = air.uSweep
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        // (Down the screen, whatever it's part of.)
        vUp = mvPosition.y;`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vUp;\nuniform float uTime;\nuniform float uSweep;'
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float sweep = fract(vUp * 0.9 + uTime * 0.0003);
        diffuseColor.rgb *= 1.0 + 0.45 * uSweep * smoothstep(0.0, 0.08, sweep) *
                            (1.0 - smoothstep(0.08, 0.16, sweep));`
      )
  }
  material.customProgramCacheKey = () => 'screenLit'
  return material
}

/**
 * Leaves: the sun (or moon) behind one shines through it, yellower and greener. They stir in the
 * wind, and lean away from whoever walks past: more towards the tip (`uv.y`). A plant's leaves each
 * stir in their own time, by where they are; `rooted` ones (a tree's crown) all go together, in the
 * time `uv.x` gives them, so the crown sways as one.
 */
export function translucent(
  material: MeshStandardMaterial,
  air: Air,
  rooted = false
): MeshStandardMaterial {
  const [gustAt, swayAt] = rooted
    ? ['uv.x * 0.13', 'uv.x']
    : ['transformed.x * 0.4', 'transformed.x * 3.0 + transformed.z * 2.0']
  extend(material, rooted ? 'translucentRooted' : 'translucent', '', {
    lights_fragment_end: /* glsl */ `
      #if NUM_DIR_LIGHTS > 0
        float behind = saturate(dot(-normal, directionalLights[0].direction));
        reflectedLight.directDiffuse += directionalLights[0].color * RECIPROCAL_PI * behind *
                                        sqrt(diffuseColor.rgb) * vec3(0.5, 0.62, 0.16);
      #endif`,
  })
  const light = material.onBeforeCompile.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer)
    Object.assign(shader.uniforms, {
      uWind: air.uWind,
      uTime: air.uTime,
      uWalkers: air.uWalkers,
    })
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uWind;
        uniform float uTime;
        uniform vec3 uWalkers[${MOST_STIRRING}];`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          float give = uv.y * uv.y;
          float gust = 0.55 + 0.45 * sin(uTime * 0.0007 + ${gustAt});
          float when = uTime * 0.0032 + ${swayAt};
          vec2 sway = vec2(sin(when), cos(when * 0.83)) * (0.008 + 0.034 * uWind * gust);
          sway.x += 0.03 * uWind * gust;
          for (int i = 0; i < ${MOST_STIRRING}; i++) {
            vec2 from = transformed.xz - uWalkers[i].xy;
            float near = exp(-dot(from, from) * 1.3) * uWalkers[i].z;
            sway += normalize(from + 0.001) * near * (0.06 + 0.03 * sin(uTime * 0.012));
          }
          transformed.xz += sway * give;
        }`
      )
  }
  return material
}
