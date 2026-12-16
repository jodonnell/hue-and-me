import {
  DepthTexture,
  HalfFloatType,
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
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { CopyShader } from 'three/addons/shaders/CopyShader.js'
import type { SharpBand } from './miniature'
import { createUpscale } from './upscale'

/*
 * What's done to the 3D picture after it's drawn: soft shade where things meet (ambient occlusion),
 * a glow round anything brighter than white (bulbs, screens, sunlit edges), then film-like colour, and
 * a crisp stretch to the screen's size if it was drawn smaller.
 */

const BLOOM = { strength: 0.42, radius: 0.75, threshold: 1.5 } as const
const SHADE = { radius: 0.42, distanceExponent: 1.4, thickness: 0.6, samples: 8, scale: 1.15 }

/**
 * Draws the scene smooth-edged (multisampled) once, then hands on a plain copy: every later pass
 * working on multisampled pictures would cost several times as much.
 */
class ScenePass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, {
    format: RGBFormat,
    type: UnsignedInt101111Type,
    samples: 4,
    depthTexture: new DepthTexture(1, 1),
  })
  private readonly copy = new ShaderMaterial({
    ...CopyShader,
    uniforms: { tDiffuse: { value: this.target.texture }, opacity: { value: 1 } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  })
  private readonly quad = new FullScreenQuad(this.copy)

  private readonly scene: Scene
  private readonly camera: Camera

  constructor(scene: Scene, camera: Camera) {
    super()
    this.scene = scene
    this.camera = camera
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height)
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(writeBuffer)
    this.quad.render(renderer)
  }

  override dispose(): void {
    this.target.depthTexture?.dispose()
    this.target.dispose()
    this.copy.dispose()
    this.quad.dispose()
  }
}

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

/**
 * Ambient occlusion worked out at half size, then laid over the full-size picture: each pixel takes
 * the shade of its neighbours at its own depth, so shade never bleeds over an edge.
 */
class ShadePass extends GTAOPass {
  private readonly lay = new ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null as Texture | null },
      tShade: { value: null as Texture | null },
      tDepth: { value: null as Texture | null },
      uShadeSize: { value: new Vector2(1, 1) },
      // Depth is 0..1 over the camera's whole range: this makes it tiles.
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
      uniform sampler2D tShade;
      uniform sampler2D tDepth;
      uniform vec2 uShadeSize;
      uniform float uRange;
      varying vec2 vUv;
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        float here = texture2D(tDepth, vUv).r;
        vec2 cell = vUv * uShadeSize - 0.5;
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
        gl_FragColor = vec4(color.rgb * mix(1.0, shade / total, 0.85), 1.0);
      }
    `,
  })
  private readonly quad = new FullScreenQuad(this.lay)

  constructor(scene: Scene, camera: Camera, width: number, height: number) {
    super(scene, camera, width, height)
    // Its own smoothing compares a few scattered pixels, which leaves the shade grainy.
    this.pdMaterial.dispose()
    this.pdMaterial = createSmoothing()
    this.pdMaterial.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture
  }

  override setSize(width: number, height: number): void {
    const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)]
    super.setSize(w, h)
    this.lay.uniforms.uShadeSize.value.set(w, h)
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean
  ): void {
    this.output = GTAOPass.OUTPUT.Off
    const { near, far } = this.camera as OrthographicCamera
    this.pdMaterial.uniforms.uRange.value = far - near
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive)
    const { uniforms } = this.lay
    uniforms.tDiffuse.value = readBuffer.texture
    uniforms.tShade.value = this.gtaoMap
    uniforms.tDepth.value = this.depthTexture
    uniforms.uRange.value = far - near
    renderer.setRenderTarget(writeBuffer)
    this.quad.render(renderer)
  }

  override dispose(): void {
    super.dispose()
    this.lay.dispose()
    this.quad.dispose()
  }
}

/** Glow, from a half-size picture down. */
class GlowPass extends UnrealBloomPass {
  override setSize(width: number, height: number): void {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
  }
}

/** Tone mapping (which keeps paint colours true), a gentle grade, and dither against banding. */
const createGrade = () =>
  new RawShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      toneMappingExposure: { value: 1 },
      // The miniature look: how far the blur reaches (share of the picture), and what stays sharp.
      uBlur: { value: new Vector2(0, 0) },
      uSharp: { value: new Vector2(0, 1) },
    },
    vertexShader: /* glsl */ `
      precision highp float;
      uniform mat4 modelViewMatrix;
      uniform mat4 projectionMatrix;
      attribute vec3 position;
      attribute vec2 uv;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform vec2 uBlur;
      uniform vec2 uSharp;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      varying vec2 vUv;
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
        vec3 color = NeutralToneMapping(seen());
        color = sRGBTransferOETF(vec4(color, 1.0)).rgb;
        float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
        // Cool shadows, warm lights, a little more contrast and colour.
        color += mix(vec3(0.004, 0.000, 0.010), vec3(0.014, 0.004, -0.012), smoothstep(0.1, 0.8, light));
        color = mix(color, color * color * (3.0 - 2.0 * color), 0.16);
        color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.07);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(clamp(color + (grain - 0.5) / 255.0, 0.0, 1.0), 1.0);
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
  render(): void
  destroy(): void
}

export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera): Post {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  const composer = new EffectComposer(renderer, target)
  composer.setPixelRatio(1)
  const draw = new ScenePass(scene, camera)
  const shade = new ShadePass(scene, camera, 1, 1)
  // See-through things aren't in the depth, so they cast no shade.
  shade.setGBuffer(draw.target.depthTexture ?? undefined)
  shade.updateGtaoMaterial(SHADE)
  const glow = new GlowPass(new Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
  const gradeMaterial = createGrade()
  const grade = new ShaderPass(gradeMaterial)
  const upscaleMaterial = createUpscale()
  const upscale = new ShaderPass(upscaleMaterial)
  const passes = [draw, shade, glow, grade, upscale]
  for (const pass of passes) composer.addPass(pass)
  const size = new Vector2(1, 1)
  return {
    setSize(width, height, stretched) {
      size.set(width, height)
      composer.setSize(width, height)
      upscale.uniforms.uFrom.value.copy(size)
      upscale.enabled = stretched
    },
    setMiniature(band, reach) {
      const { uBlur, uSharp } = grade.uniforms
      if (band) uBlur.value.set(reach / size.x, reach / size.y)
      else uBlur.value.set(0, 0)
      // (The picture's own heights count from the bottom.)
      if (band) uSharp.value.set(1 - band.bottom, 1 - band.top)
    },
    setEffects(withShade, withGlow) {
      shade.enabled = withShade
      glow.enabled = withGlow
    },
    render: () => composer.render(),
    destroy() {
      for (const pass of passes) pass.dispose()
      gradeMaterial.dispose()
      upscaleMaterial.dispose()
      composer.dispose()
    },
  }
}
