import type { Material, MeshStandardMaterial } from 'three'

/*
 * What sets the store's materials apart close up, added to three.js's own shaders: brushed steel,
 * edges on glass, and light through leaves. Each is a few sums per pixel, with no extra drawing.
 */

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

/** Glass: nearly nothing seen straight through, bright where it curves away, a band of sky on it. */
export function glassy(material: MeshStandardMaterial): MeshStandardMaterial {
  return extend(material, 'glassy', PLACE, {
    opaque_fragment: /* glsl */ `
      {
        float edge = pow(1.0 - abs(dot(normal, normalize(vec3(0.0, 0.0, 1.0)))), 2.5);
        vec3 place = placeOf(vViewPosition);
        // Flat panes have no edges to catch the light, so they get slanting bands of it.
        float slant = fract((place.x + place.z) * 1.1 - place.y * 1.5);
        float band = smoothstep(0.3, 0.36, slant) * (1.0 - smoothstep(0.5, 0.56, slant)) +
                     0.6 * smoothstep(0.62, 0.65, slant) * (1.0 - smoothstep(0.68, 0.71, slant));
        float lit = min(1.0, dot(outgoingLight, vec3(0.5)) + 0.15);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.86, 1.0, 0.98) * lit, min(1.0, edge + band * 0.4));
        gl_FragColor.a = min(0.9, gl_FragColor.a + edge * 0.5 + band * 0.1 * lit);
      }`,
  })
}

/** Tops left out in the weather: snow settles on them, `snow` (0..1) deep. */
export function snowed(
  material: MeshStandardMaterial,
  snow: { value: number }
): MeshStandardMaterial {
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
    { uSnow: snow }
  )
}

/** Leaves: the sun (or moon) behind one shines through it, yellower and greener. */
export function translucent(material: MeshStandardMaterial): MeshStandardMaterial {
  return extend(material, 'translucent', '', {
    lights_fragment_end: /* glsl */ `
      #if NUM_DIR_LIGHTS > 0
        float behind = saturate(dot(-normal, directionalLights[0].direction));
        reflectedLight.directDiffuse += directionalLights[0].color * RECIPROCAL_PI * behind *
                                        sqrt(diffuseColor.rgb) * vec3(0.5, 0.62, 0.16);
      #endif`,
  })
}
