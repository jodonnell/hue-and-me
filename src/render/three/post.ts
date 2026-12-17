import {
  DepthTexture,
  Object3D,
  GLSL3,
  Matrix4,
  NoBlending,
  RGBFormat,
  RawShaderMaterial,
  UnsignedInt101111Type,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type OrthographicCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { SharpBand } from './miniature'
import { createUpscale } from './upscale'

/*
 * What's done to the 3D picture after it's drawn: soft shade where things meet (ambient occlusion),
 * a glow round anything brighter than white (bulbs, screens, sunlit edges), then film-like colour, and
 * a crisp stretch to the screen's size if it was drawn smaller.
 */

/** What glows (brighter than this), and how much of each size of glow there is, smallest first. */
const BLOOM = { threshold: 1.5, shares: [0.17, 0.21, 0.25, 0.29, 0.34, 0.2] } as const
const SHADE = { radius: 0.42, distanceExponent: 1.4, thickness: 0.6, samples: 8, scale: 1.15 }

/** Compact colour, brighter than white allowed: half the memory traffic of half floats. */
const COLOR = { format: RGBFormat, type: UnsignedInt101111Type } as const

/** The shade is worked out with a pattern of directions this many pixels square. */
const PATTERN = 5

/**
 * Smooths the shade's grain away. Its pattern repeats every `PATTERN` pixels, so the average of that
 * many square has none left; pixels off this one's surface (the plane its depth slopes along) don't
 * count, so shade stays on the side of an edge it belongs to. Stands in for `GTAOPass`'s own smoothing,
 * which writes to `tNormal` and `cameraProjectionMatrixInverse`: unused here, but they must exist.
 */
const createSmoothing = () =>
  new ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null as Texture | null },
      tDepth: { value: null as Texture | null },
      tNormal: { value: null as Texture | null },
      resolution: { value: new Vector2(1, 1) },
      cameraProjectionMatrixInverse: { value: new Matrix4() },
      uRange: { value: 1 },
    },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tDepth;
      uniform vec2 resolution;
      uniform float uRange;
      varying vec2 vUv;
      float depthAt(vec2 offset) {
        return textureLod(tDepth, vUv + offset / resolution, 0.0).r * uRange;
      }
      // The gentler slope of the two sides: the other may be over an edge.
      float slope(float before, float here, float after) {
        float a = here - before;
        float b = after - here;
        return abs(a) < abs(b) ? a : b;
      }
      void main() {
        float here = depthAt(vec2(0.0));
        vec2 lean = vec2(
          slope(depthAt(vec2(-1.0, 0.0)), here, depthAt(vec2(1.0, 0.0))),
          slope(depthAt(vec2(0.0, -1.0)), here, depthAt(vec2(0.0, 1.0)))
        );
        float shade = 0.0;
        float total = 0.0;
        const int reach = ${(PATTERN - 1) / 2};
        for (int y = -reach; y <= reach; y++) {
          for (int x = -reach; x <= reach; x++) {
            vec2 offset = vec2(float(x), float(y));
            float off = depthAt(offset) - here - dot(lean, offset);
            float weight = 1.0 / (1.0 + off * off * 2500.0);
            shade += textureLod(tDiffuse, vUv + offset / resolution, 0.0).r * weight;
            total += weight;
          }
        }
        gl_FragColor = vec4(vec3(shade / total), 1.0);
      }
    `,
  })

/** Ambient occlusion worked out at half size; the final pass lays it over the picture (`LAY`). */
class ShadePass extends GTAOPass {
  constructor(scene: Scene, camera: Camera) {
    super(scene, camera, 1, 1)
    this.output = GTAOPass.OUTPUT.Off
    // Its own smoothing compares a few scattered pixels, which leaves the shade grainy.
    this.pdMaterial.dispose()
    this.pdMaterial = createSmoothing()
    this.pdMaterial.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture
  }

  draw(renderer: WebGLRenderer, unused: WebGLRenderTarget): void {
    const { near, far } = this.camera as OrthographicCamera
    this.pdMaterial.uniforms.uRange.value = far - near
    this.render(renderer, unused, unused, 0, false)
  }
}

/** Sizes of the glow, each half the one before, starting from a quarter of the picture. */
const GLOWS = 6

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const FLAT = {
  blending: NoBlending,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
} as const

/**
 * The glow: what's brighter than white, shrunk by halves and then added back up from the widest. Small
 * pictures throughout, and few reads each.
 */
function createGlow() {
  const targets = Array.from({ length: GLOWS }, () => [
    new WebGLRenderTarget(1, 1, { ...COLOR, depthBuffer: false }),
    new WebGLRenderTarget(1, 1, { ...COLOR, depthBuffer: false }),
  ])
  const shrink = new ShaderMaterial({
    ...FLAT,
    uniforms: {
      tFrom: { value: null as Texture | null },
      uStep: { value: new Vector2() },
      uFirst: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFrom;
      uniform vec2 uStep;
      uniform float uFirst;
      varying vec2 vUv;
      vec3 at(float x, float y) {
        vec3 c = texture2D(tFrom, vUv + vec2(x, y) * uStep).rgb;
        // Only what's brighter than white glows.
        float light = dot(c, vec3(0.299, 0.587, 0.114));
        return uFirst > 0.0 ? c * smoothstep(${BLOOM.threshold.toFixed(2)}, ${(BLOOM.threshold + 0.01).toFixed(2)}, light) : c;
      }
      void main() {
        vec3 sum = at(0.0, 0.0) * 4.0;
        sum += at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
        sum += (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0;
        gl_FragColor = vec4(sum / 16.0, 1.0);
      }
    `,
  })
  const grow = new ShaderMaterial({
    ...FLAT,
    uniforms: {
      tOwn: { value: null as Texture | null },
      tWider: { value: null as Texture | null },
      uStep: { value: new Vector2() },
      uShare: { value: new Vector2() },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tOwn;
      uniform sampler2D tWider;
      uniform vec2 uStep;
      uniform vec2 uShare;
      varying vec2 vUv;
      vec3 at(float x, float y) {
        return texture2D(tWider, vUv + vec2(x, y) * uStep).rgb;
      }
      void main() {
        vec3 sum = at(0.0, 0.0) * 4.0;
        sum += at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
        sum += (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0;
        gl_FragColor = vec4(texture2D(tOwn, vUv).rgb * uShare.x + sum / 16.0 * uShare.y, 1.0);
      }
    `,
  })
  const quad = new FullScreenQuad(shrink)
  return {
    texture: targets[0][1].texture,
    setSize(width: number, height: number) {
      targets.forEach((pair, i) => {
        const by = 4 * 2 ** i
        for (const target of pair) {
          target.setSize(Math.max(1, Math.round(width / by)), Math.max(1, Math.round(height / by)))
        }
      })
    },
    render(renderer: WebGLRenderer, from: WebGLRenderTarget) {
      let source = from
      quad.material = shrink
      for (const [i, [small]] of targets.entries()) {
        shrink.uniforms.tFrom.value = source.texture
        // (Between pixels, so each read is the average of four.)
        shrink.uniforms.uStep.value.set(1 / source.width, 1 / source.height)
        shrink.uniforms.uFirst.value = i === 0 ? 1 : 0
        renderer.setRenderTarget(small)
        quad.render(renderer)
        source = small
      }
      quad.material = grow
      for (let i = GLOWS - 2; i >= 0; i--) {
        const wider = i === GLOWS - 2 ? targets[i + 1][0] : targets[i + 1][1]
        grow.uniforms.tOwn.value = targets[i][0].texture
        grow.uniforms.tWider.value = wider.texture
        grow.uniforms.uStep.value.set(1 / wider.width, 1 / wider.height)
        // The wider glows count for a little more, as light scattered in a lens.
        grow.uniforms.uShare.value.set(BLOOM.shares[i], i === GLOWS - 2 ? BLOOM.shares[i + 1] : 1)
        renderer.setRenderTarget(targets[i][1])
        quad.render(renderer)
      }
    },
    destroy() {
      for (const pair of targets) for (const target of pair) target.dispose()
      shrink.dispose()
      grow.dispose()
      quad.dispose()
    },
  }
}

/**
 * The shade for a pixel of the full picture, from the half-size one: that of its neighbours at its own
 * depth, so shade never bleeds over an edge.
 */
const LAY = /* glsl */ `
  float shadeAt(vec2 uv) {
    if (uShade == 0.0) return 1.0;
    float here = texture2D(tDepth, uv).r;
    vec2 cell = uv * uShadeSize - 0.5;
    vec2 corner = floor(cell);
    vec2 f = cell - corner;
    float shade = 0.0;
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1));
      vec2 at = (corner + o + 0.5) / uShadeSize;
      vec2 near = mix(1.0 - f, f, o) + 0.02;
      float apart = abs(texture2D(tDepth, at).r - here) * uRange;
      float weight = near.x * near.y / (0.02 + apart * apart * 40.0);
      shade += texture2D(tShade, at).r * weight;
      total += weight;
    }
    return mix(1.0, shade / total, 0.85);
  }
`

/**
 * Everything that's done pixel by pixel, in one go: corner shade, glow, blur for the miniature look,
 * tone mapping (which keeps paint colours true), a gentle grade, and dither against banding.
 */
const createGrade = () =>
  new RawShaderMaterial({
    uniforms: {
      tDiffuse: { value: null as Texture | null },
      tShade: { value: null as Texture | null },
      tDepth: { value: null as Texture | null },
      tGlow: { value: null as Texture | null },
      uShade: { value: 1 },
      uGlow: { value: 1 },
      uShadeSize: { value: new Vector2(1, 1) },
      // Depth is 0..1 over the camera's whole range: this makes it tiles.
      uRange: { value: 1 },
      toneMappingExposure: { value: 1 },
      // The miniature look: how far the blur reaches (share of the picture), and what stays sharp.
      uBlur: { value: new Vector2(0, 0) },
      uSharp: { value: new Vector2(0, 1) },
    },
    depthTest: false,
    depthWrite: false,
    glslVersion: GLSL3,
    vertexShader: /* glsl */ `
      precision highp float;
      uniform mat4 modelViewMatrix;
      uniform mat4 projectionMatrix;
      in vec3 position;
      in vec2 uv;
      out vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      #define texture2D texture
      uniform sampler2D tDiffuse;
      uniform sampler2D tShade;
      uniform sampler2D tDepth;
      uniform sampler2D tGlow;
      uniform float uShade;
      uniform float uGlow;
      uniform vec2 uShadeSize;
      uniform float uRange;
      out vec4 result;
      uniform vec2 uBlur;
      uniform vec2 uSharp;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      in vec2 vUv;
      ${LAY}
      /** The picture at this spot, out of focus towards the top and bottom if asked. */
      vec3 seen() {
        vec3 color = texture2D(tDiffuse, vUv).rgb;
        if (uBlur.y == 0.0) return color;
        float off = max(uSharp.x - vUv.y, vUv.y - uSharp.y) / 0.16;
        if (off <= 0.0) return color;
        vec2 reach = uBlur * smoothstep(0.0, 1.0, off);
        float total = 1.0;
        for (int i = 1; i <= 20; i++) {
          float turn = float(i) * 2.39996;
          vec2 spot = vec2(cos(turn), sin(turn)) * sqrt(float(i) / 20.0);
          // (Capped, or a bulb would leave dots.)
          color += min(texture2D(tDiffuse, vUv + spot * reach).rgb, vec3(3.0));
          total += 1.0;
        }
        return color / total;
      }
      void main() {
        vec3 color = NeutralToneMapping(seen() * shadeAt(vUv) + texture2D(tGlow, vUv).rgb * uGlow);
        color = sRGBTransferOETF(vec4(color, 1.0)).rgb;
        float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
        // Cool shadows, warm lights, a little more contrast and colour.
        color += mix(vec3(0.004, 0.000, 0.010), vec3(0.014, 0.004, -0.012), smoothstep(0.1, 0.8, light));
        color = mix(color, color * color * (3.0 - 2.0 * color), 0.16);
        color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.07);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        result = vec4(clamp(color + (grain - 0.5) / 255.0, 0.0, 1.0), 1.0);
      }
    `,
  })

export interface Post {
  /** The size it's drawn at, and whether it's to be stretched to a bigger canvas. */
  setSize(width: number, height: number, stretched: boolean): void
  /** The miniature look: what stays sharp, and the blur's reach elsewhere (pixels drawn). */
  setMiniature(band: SharpBand | null, reach: number): void
  /** Whether corners are shaded, and bright things glow (dropped on slow graphics cards). */
  setEffects(shade: boolean, glow: boolean): void
  /** Gets the shaders of everything in the scene ready, all at once, while the page goes on. */
  prepare(): Promise<void>
  render(): void
  destroy(): void
}

export function createPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: OrthographicCamera
): Post {
  // Smooth-edged (multisampled) while it's drawn, and plain for everything after.
  const drawn = new WebGLRenderTarget(1, 1, {
    ...COLOR,
    samples: 4,
    depthTexture: new DepthTexture(1, 1),
  })
  // Only for a picture that's to be stretched: what's done is put here first.
  const finished = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  const shade = new ShadePass(scene, camera)
  // See-through things aren't in the depth, so they cast no shade.
  shade.setGBuffer(drawn.depthTexture ?? undefined)
  shade.updateGtaoMaterial(SHADE)
  const glow = createGlow()
  const grade = createGrade()
  const { uniforms } = grade
  uniforms.tDiffuse.value = drawn.texture
  uniforms.tDepth.value = drawn.depthTexture
  uniforms.tGlow.value = glow.texture
  const upscale = createUpscale()
  upscale.uniforms.tDiffuse.value = finished.texture
  const quad = new FullScreenQuad(grade)
  const size = new Vector2(1, 1)
  const on = { shade: true, glow: true, stretched: false }
  return {
    setSize(width, height, stretched) {
      size.set(width, height)
      on.stretched = stretched
      drawn.setSize(width, height)
      // Not kept around at full size for nothing.
      finished.setSize(stretched ? width : 1, stretched ? height : 1)
      const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)]
      shade.setSize(w, h)
      uniforms.uShadeSize.value.set(w, h)
      glow.setSize(width, height)
      upscale.uniforms.uFrom.value.copy(size)
    },
    setMiniature(band, reach) {
      const { uBlur, uSharp } = uniforms
      if (band) uBlur.value.set(reach / size.x, reach / size.y)
      else uBlur.value.set(0, 0)
      // (The picture's own heights count from the bottom.)
      if (band) uSharp.value.set(1 - band.bottom, 1 - band.top)
    },
    setEffects(withShade, withGlow) {
      on.shade = withShade
      on.glow = withGlow
    },
    async prepare() {
      // Only what the camera draws: the rest is drawn by something else (`batching.ts`).
      const seen = new Object3D()
      seen.traverse = (visit) =>
        scene.traverse((object) => {
          if (object.layers.test(camera.layers)) visit(object)
        })
      // (Shaders differ by what they draw to.)
      renderer.setRenderTarget(drawn)
      const ready = renderer.compileAsync(seen, camera, scene)
      renderer.setRenderTarget(null)
      await ready
    },
    render() {
      renderer.setRenderTarget(drawn)
      renderer.clear()
      renderer.render(scene, camera)
      if (on.shade) shade.draw(renderer, finished)
      if (on.glow) glow.render(renderer, drawn)
      const { near, far } = camera
      uniforms.uRange.value = far - near
      uniforms.tShade.value = shade.gtaoMap
      uniforms.uShade.value = on.shade ? 1 : 0
      uniforms.uGlow.value = on.glow ? 1 : 0
      quad.material = grade
      renderer.setRenderTarget(on.stretched ? finished : null)
      quad.render(renderer)
      if (on.stretched) {
        quad.material = upscale
        renderer.setRenderTarget(null)
        quad.render(renderer)
      }
    },
    destroy() {
      drawn.depthTexture?.dispose()
      for (const item of [drawn, finished, shade, grade, upscale, quad]) item.dispose()
      glow.destroy()
    },
  }
}
