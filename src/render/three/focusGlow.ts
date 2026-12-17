import {
  Box3,
  Color,
  CustomBlending,
  Group,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  type Object3D,
} from 'three'
import type { Station } from '@/src/sim'
import {
  GLOW_BAND,
  GLOW_REACH,
  GLOW_ROUND,
  GLOW_UNDER,
  glowStrength,
  planGlow,
  type GlowPatch,
} from '../focusGlow'
import { rise } from './space'

/*
 * The glow round the station in the player's focus (characters 1.5; where and how strong is in
 * `focusGlow.ts`): soft patches of light lying on the floor and on the back wall behind it. They're
 * drawn where they are, so the station and everything on it stand in front of them.
 */

/** Just over the floor (under the rings, `floorMarks.ts`), and just off the wall's face (tiles). */
const OVER_FLOOR = rise(1.2)
const OFF_WALL = 0.031

const VERTEX = /* glsl */ `
  varying vec2 vAt;
  uniform vec2 uSize;
  void main() {
    vAt = (uv - 0.5) * uSize;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  uniform vec2 uHalf;
  uniform vec3 uColor;
  uniform float uStrength;
  void main() {
    // How far out from the station's outline, a rounded rectangle.
    vec2 q = abs(vAt) - (uHalf - ${GLOW_ROUND.toFixed(3)});
    float out_ = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${GLOW_ROUND.toFixed(3)};
    float left = clamp(1.0 - (out_ - ${GLOW_BAND.toFixed(3)}) / ${(GLOW_REACH - GLOW_BAND).toFixed(3)}, 0.0, 1.0);
    float share = out_ <= 0.0 ? ${GLOW_UNDER.toFixed(3)} : pow(left, 1.5);
    // Light added over what's there, which shows through a little: brighter than paint would be.
    float a = uStrength * share;
    gl_FragColor = vec4(uColor * a * 1.1, a * 0.7);
  }
`

interface Patch {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>
  uniforms: {
    uSize: { value: Vector2 }
    uHalf: { value: Vector2 }
    uColor: { value: Color }
    uStrength: { value: number }
  }
}

export interface FocusGlow {
  /** What's drawn, for leaving out of the floor's reflection. */
  group: Group
  /**
   * Glows round `station` (built as `root`), or round nothing, in `color`. Measures the station
   * only when it changes.
   */
  update(
    station: Readonly<Station> | null,
    root: Object3D | null,
    color: number,
    nowMs: number,
    still: boolean
  ): void
  destroy(): void
}

export function createFocusGlow(): FocusGlow {
  const group = new Group()
  const shape = new PlaneGeometry(1, 1)
  // Its most: the floor, and two walls for a station in the corner.
  const patches: Patch[] = Array.from({ length: 3 }, () => {
    const uniforms = {
      uSize: { value: new Vector2(1, 1) },
      uHalf: { value: new Vector2(0.5, 0.5) },
      uColor: { value: new Color() },
      uStrength: { value: 0 },
    }
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    })
    const mesh = new Mesh(shape, material)
    mesh.visible = false
    group.add(mesh)
    return { mesh, uniforms }
  })
  // Drawn, though it adds nothing, while nothing glows: its shader is then ready for the first time.
  patches[0].mesh.visible = true
  const bounds = new Box3()
  let glowing: Object3D | null = null
  let plan: GlowPatch[] = []

  /** Lays patch `i` where `glow` says. */
  function place({ mesh, uniforms }: Patch, glow: GlowPatch): void {
    const [a, b] = glow.middle
    const [w, h] = glow.half
    const size = uniforms.uSize.value.set(2 * (w + GLOW_REACH), 2 * (h + GLOW_REACH))
    uniforms.uHalf.value.set(w, h)
    mesh.scale.set(size.x, size.y, 1)
    if (glow.on === 'floor') {
      mesh.position.set(a, OVER_FLOOR, b)
      mesh.rotation.set(-Math.PI / 2, 0, 0)
    } else if (glow.on === 'south') {
      mesh.position.set(a, b, 1 + OFF_WALL)
      mesh.rotation.set(0, 0, 0)
    } else {
      // Along the west wall, facing east: its own x runs south.
      mesh.position.set(1 + OFF_WALL, b, a)
      mesh.rotation.set(0, Math.PI / 2, 0)
    }
    mesh.updateMatrix()
  }

  return {
    group,
    update(station, root, color, nowMs, still) {
      if (root !== glowing) {
        glowing = root
        plan = []
        if (station && root) {
          // (Its height above the floor: the floor is at 0.)
          root.updateWorldMatrix(true, true)
          bounds.setFromObject(root)
          plan = planGlow(station, Math.max(0.2, bounds.max.y))
        }
        patches.forEach((patch, i) => {
          const glow = plan[i]
          patch.mesh.visible = glow !== undefined
          if (glow) place(patch, glow)
        })
        if (plan.length === 0) patches[0].mesh.visible = true
      }
      const strength = plan.length > 0 ? glowStrength(nowMs, still) : 0
      for (const { uniforms } of patches) {
        uniforms.uColor.value.setHex(color)
        uniforms.uStrength.value = strength
      }
    },
    destroy() {
      group.removeFromParent()
      shape.dispose()
      for (const { mesh } of patches) mesh.material.dispose()
    },
  }
}
