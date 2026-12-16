import {
  HalfFloatType,
  Vector4,
  LinearFilter,
  LinearMipmapLinearFilter,
  OrthographicCamera,
  Vector2,
  WebGLRenderTarget,
  type MeshStandardMaterial,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { PLACE } from './finishes'

/*
 * Polished floors. The store is drawn once more from under the floor, looking up (the view a mirror
 * would give), and the floor's materials mix that in, softened and streaked like worn varnish. With
 * this camera the mirror view is exactly the picture upside down, so a floor pixel finds its
 * reflection by flipping its place on screen.
 */

/** Boards across one tile of wooden floor. */
export const BOARDS = 4

/** What the floor materials read (shared by them all). */
export interface Mirror {
  tMirror: { value: WebGLRenderTarget['texture'] | null }
  uMirrorOn: { value: number }
  uViewport: { value: Vector2 }
  /**
   * From a place in this frame's mirror view (0..1) to the same one in the picture, which may have been
   * drawn a frame ago, before the camera moved: how much to stretch (xy) and shift (zw) it.
   */
  uMirrorFit: { value: Vector4 }
}

export const createMirror = (): Mirror => ({
  tMirror: { value: null },
  uMirrorOn: { value: 0 },
  uViewport: { value: new Vector2(1, 1) },
  uMirrorFit: { value: new Vector4(1, 1, 0, 0) },
})

/**
 * Makes a floor material reflect the store, `strength` (0..1) at its shiniest. `boards`: each board
 * lies a hair differently, so reflections break up from one to the next, and dulls at its joints.
 */
export function polish(
  material: MeshStandardMaterial,
  mirror: Mirror,
  strength: number,
  boards = false
): MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mirror)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D tMirror;
        uniform float uMirrorOn;
        uniform vec2 uViewport;
        uniform vec4 uMirrorFit;
        ${PLACE}`
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        if (uMirrorOn > 0.0) {
          vec2 at = gl_FragCoord.xy / uViewport;
          at.y = 1.0 - at.y;
          at = at * uMirrorFit.xy + uMirrorFit.zw;
          // The grain and the joints bend it a little.
          at += (normal.xy - normalize(vNormal).xy) * 0.02;
          float dull = 1.0;
          ${
            boards
              ? `float across = placeOf(vViewPosition).z * ${BOARDS.toFixed(1)};
          float board = fract(sin(floor(across) * 91.7) * 4375.85) - 0.5;
          at += vec2(0.004, 0.009) * board;
          // Varnish pools in the middle of a board and wears thin along its edges.
          dull = 0.45 + 0.55 * smoothstep(0.0, 0.22, 0.5 - abs(fract(across) - 0.5));
          dull *= 1.0 + 0.5 * board;`
              : ''
          }
          vec4 seen = vec4(0.0);
          float total = 0.0;
          for (int i = -4; i <= 4; i++) {
            float away = float(i) / 4.0;
            float weight = 1.0 - 0.7 * abs(away);
            vec2 step = vec2(away * 0.0012, away * 0.011);
            seen += textureLod(tMirror, at + step, 0.5 + 1.6 * abs(away)) * weight;
            total += weight;
          }
          seen /= total;
          float shine = ${strength.toFixed(3)} * uMirrorOn * dull * (1.15 - roughnessFactor * 0.5);
          outgoingLight = mix(outgoingLight, seen.rgb / max(seen.a, 0.001), shine * seen.a);
        }
        #include <opaque_fragment>`
      )
  }
  material.customProgramCacheKey = () => `polish/${strength}/${boards}`
  return material
}

export interface Reflections {
  setSize(width: number, height: number): void
  /** Draws the mirror view as `eye` sees it now, without what's in `hidden`. */
  render(scene: Scene, eye: OrthographicCamera, hidden: readonly Object3D[]): void
  /** Lines the last picture up with `eye`: every frame, drawn again or not. */
  fit(eye: OrthographicCamera): void
  destroy(): void
}

export function createReflections(renderer: WebGLRenderer, mirror: Mirror): Reflections {
  const target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  })
  const under = new OrthographicCamera()
  return {
    setSize(width, height) {
      mirror.uViewport.value.set(width, height)
      target.setSize(Math.max(1, Math.round(width / 3)), Math.max(1, Math.round(height / 3)))
    },
    render(scene, eye, hidden) {
      under.position.set(eye.position.x, -eye.position.y, eye.position.z)
      under.lookAt(0, 0, 0)
      Object.assign(under, {
        left: eye.left,
        right: eye.right,
        top: -eye.bottom,
        bottom: -eye.top,
        near: eye.near,
        far: eye.far,
      })
      under.updateProjectionMatrix()
      const shown = hidden.filter((object) => object.visible)
      for (const object of shown) object.visible = false
      const alpha = renderer.getClearAlpha()
      renderer.setClearAlpha(0)
      // Nothing may read the picture while it's being drawn.
      mirror.tMirror.value = null
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, under)
      renderer.setRenderTarget(null)
      renderer.setClearAlpha(alpha)
      mirror.tMirror.value = target.texture
      for (const object of shown) object.visible = true
    },
    fit(eye) {
      const [width, height] = [under.right - under.left, under.top - under.bottom]
      mirror.uMirrorFit.value.set(
        (eye.right - eye.left) / width,
        (eye.top - eye.bottom) / height,
        (eye.left - under.left) / width,
        (-under.bottom - eye.top) / height
      )
    },
    destroy() {
      target.dispose()
    },
  }
}
