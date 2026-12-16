import {
  DepthTexture,
  HalfFloatType,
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

/*
 * What's done to the 3D picture after it's drawn: soft shade where things meet (ambient occlusion),
 * a glow round anything brighter than white (bulbs, screens, sunlit edges), then film-like colour.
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
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive)
    const { uniforms } = this.lay
    uniforms.tDiffuse.value = readBuffer.texture
    uniforms.tShade.value = this.gtaoMap
    uniforms.tDepth.value = this.depthTexture
    const { near, far } = this.camera as OrthographicCamera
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
    uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 } },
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
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      varying vec2 vUv;
      void main() {
        vec3 color = NeutralToneMapping(texture2D(tDiffuse, vUv).rgb);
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
  setSize(width: number, height: number): void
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
  shade.updatePdMaterial({
    radius: 6,
    samples: 8,
    rings: 2,
    lumaPhi: 10,
    depthPhi: 2,
    normalPhi: 3,
  })
  const glow = new GlowPass(new Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold)
  const gradeMaterial = createGrade()
  const grade = new ShaderPass(gradeMaterial)
  for (const pass of [draw, shade, glow, grade]) composer.addPass(pass)
  return {
    setSize: (width, height) => composer.setSize(width, height),
    setEffects(withShade, withGlow) {
      shade.enabled = withShade
      glow.enabled = withGlow
    },
    render: () => composer.render(),
    destroy() {
      for (const pass of [draw, shade, glow, grade]) pass.dispose()
      gradeMaterial.dispose()
      composer.dispose()
    },
  }
}
