import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  Vector2,
  type MeshStandardMaterial,
  type Scene,
} from 'three'
import { ART_HEIGHTS } from '../artHeights'
import { pourPoint, type PourStream } from '../effects'
import type { WorldSpot } from '../scene'
import { NEW_STREAM, stepStream, type Stream, type Surface } from './liquid'
import { rise } from './space'

/*
 * Liquid paint in 3D: the surface in a can (with rings where it lands and ribbons of a new pigment
 * mixing in), the glossy stream from a canister, and the drops it throws up. How it all moves is in
 * `liquid.ts`.
 */

/**
 * Lights a paint by how bright the light is, not by its colour, so a blue is the same blue at
 * sunset as at noon: players match colours by eye. Never so bright that it washes out, nor so dark
 * that it's lost. Its shine still takes the light's colour.
 */
const TRUE_COLOR = /* glsl */ `
  vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
  {
    vec3 onto = max(diffuseColor.rgb, vec3(0.004));
    float light = dot(totalDiffuse / onto, vec3(0.2126, 0.7152, 0.0722));
    totalDiffuse = onto * clamp(light, 0.3, 1.12);
  }
`
const DIFFUSE_LINE =
  'vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;'

/** Makes `material` keep its colour whatever the light (`TRUE_COLOR`). */
export function trueColor<M extends MeshStandardMaterial>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(DIFFUSE_LINE, TRUE_COLOR)
  }
  material.customProgramCacheKey = () => 'trueColor'
  return material
}

/** Past every sunbeam and lamp glow (`sunlight.ts`, `lights.ts`). */
export const OVER_BEAMS = 10

export interface PaintSurface {
  mesh: Mesh
  setPaint(color: number, gloss: number): void
  /** Rings and ribbons, the ribbons in `streak`; `nowMs` runs the rings outwards. */
  setMotion(surface: Surface, streak: number, nowMs: number): void
  destroy(): void
}

/** The shape of the paint in a can of inside radius `r`: flat, climbing a little up the wall. */
export function paintShape(r: number): BufferGeometry {
  // (From the wall in, so it faces up: facing down, it would shadow itself in speckles.)
  const profile = [
    [r, 0.014],
    [r * 0.93, 0.005],
    [r * 0.8, 0.001],
    [r * 0.45, 0],
    [0, 0],
  ].map(([x, y]) => new Vector2(x, y))
  return new LatheGeometry(profile, 36)
}

export function createPaintSurface(shape: BufferGeometry, r: number): PaintSurface {
  const uniforms = {
    uStreak: { value: new Color() },
    uRipple: { value: 0 },
    uSwirl: { value: 0 },
    uTurn: { value: 0 },
    uTime: { value: 0 },
    uGloss: { value: 1 },
    // (Not written into the shader: every surface shares one, whatever its size.)
    uRadius: { value: r },
  }
  // Drawn after the sunbeams and the lamps' haze: seen through one, navy paint would look purple.
  const material = new MeshPhysicalMaterial({ transparent: true })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vPaint;\nuniform float uRadius;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPaint = position.xz / uRadius;'
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec2 vPaint;
        uniform vec3 uStreak;
        uniform float uRipple;
        uniform float uSwirl;
        uniform float uTurn;
        uniform float uTime;
        uniform float uGloss;
        // How much new pigment lies here: a ribbon wound up from the middle, thinning as they go.
        float ribbon(vec2 at) {
          float out_ = length(at);
          float round_ = atan(at.y, at.x);
          float wound = round_ + 4.5 * out_ - uTurn * 1.5
            // (Wound only so far: any tighter and the ribbons turn to speckles.)
            + min(uTurn, 5.0) * out_
            + 0.7 * sin(at.x * 5.0 + uTurn) + 0.6 * sin(at.y * 6.0 - uTurn * 0.7);
          float band = smoothstep(0.05, 0.6, sin(wound));
          float pool = 1.0 - smoothstep(0.12, 0.34, out_);
          return max(band * (1.0 - 0.45 * out_), pool);
        }`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        if (uSwirl > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, uStreak, ribbon(vPaint) * uSwirl);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        if (uRipple > 0.0) {
          float out_ = length(vPaint);
          // (Few and broad: finer ones turn to speckles, a can being so small on screen.)
          float ring = cos(out_ * 10.0 - uTime * 0.017) * (1.0 - 0.6 * out_) * smoothstep(0.0, 0.15, out_);
          vec3 lean = vec3(vPaint.x, 0.0, vPaint.y) / max(out_, 0.001) * ring * 0.34 * uRipple;
          normal = normalize(normal + (viewMatrix * vec4(lean, 0.0)).xyz);
        }`
      )
      .replace(DIFFUSE_LINE, TRUE_COLOR)
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        // A bright curve along the far wall, longer and crisper the glossier, so each sheen tells
        // apart: a can is too small on screen for real reflections to.
        float off = abs(atan(vPaint.y + 0.12, -vPaint.x));
        float blur = 0.55 - 0.45 * uGloss;
        float along = 1.0 - smoothstep(1.25 * uGloss - blur, 1.25 * uGloss, off);
        float across = 1.0 - smoothstep(0.02, 0.08 + 0.12 * blur, abs(length(vPaint) - 0.68));
        outgoingLight += vec3(0.85 * uGloss * uGloss * along * across);
        #include <opaque_fragment>`
      )
  }
  material.customProgramCacheKey = () => 'paintSurface'
  const mesh = new Mesh(shape, material)
  mesh.renderOrder = OVER_BEAMS
  mesh.receiveShadow = true
  return {
    mesh,
    setPaint(color, gloss) {
      material.color.setHex(color)
      // From chalky to wet glass, so the sheens tell apart.
      material.roughness = 0.9 - 0.68 * gloss
      material.clearcoat = gloss
      uniforms.uGloss.value = gloss
      material.clearcoatRoughness = 0.32 - 0.26 * gloss
    },
    setMotion({ ripple, swirl, turn }, streak, nowMs) {
      uniforms.uStreak.value.setHex(streak)
      uniforms.uRipple.value = ripple
      uniforms.uSwirl.value = swirl
      uniforms.uTurn.value = turn
      // (Wrapped to whole rings, so it never grows past what a shader can count finely.)
      uniforms.uTime.value = nowMs % ((Math.PI * 2 * 1000) / 17)
    },
    destroy: () => material.dispose(),
  }
}

/** Rings of points along a stream, and points round each. */
const LENGTHS = 26
const SIDES = 10
/** The stream's radius at full flow, in tiles. */
const THICK = 0.046
const DROPS = { count: 7, flightMs: 420, radius: 0.013, reach: 0.15, high: 0.16 } as const
const SPLATS = { count: 5, lastMs: 4500, fadeMs: 2000, radius: 0.034 } as const

/**
 * One of each look poured paint has. Kept for good once made: three.js throws a shader away with the
 * last material using it, and making it again takes long enough to freeze the game for a moment.
 */
interface WetMaterials {
  paint: MeshPhysicalMaterial
  water: MeshPhysicalMaterial
  splat: MeshPhysicalMaterial
}

function wetMaterials(): WetMaterials {
  const wet = () =>
    trueColor(new MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }))
  const [paint, water, splat] = [wet(), wet(), wet()]
  water.transparent = true
  water.opacity = 0.6
  splat.transparent = true
  splat.depthWrite = false
  return { paint, water, splat }
}

interface Pour {
  stream: Stream | null
  source: PourStream
  group: Group
  tube: Mesh<BufferGeometry, MeshPhysicalMaterial>
  materials: WetMaterials
  drops: Mesh[]
  splats: Mesh[]
  /** The worktop the can stands on, above the floor. */
  worktop: number
  /** When paint last landed. */
  landedMs: number
}

export interface Pours {
  /** Gets the shaders ready over the next frames, so the first pour doesn't hold the game up. */
  warm(): void
  /**
   * Draws this frame's `streams`, each landing at `surfaceOf` its station (the paint's height above
   * the floor in world pixels; default the can's top).
   */
  update(
    streams: readonly PourStream[],
    surfaceOf: (stationId: string) => number | undefined,
    at: { nowMs: number; deltaMs: number; still: boolean }
  ): void
  destroy(): void
}

export function createPours(scene: Scene): Pours {
  const pours = new Map<string, Pour>()
  const dropShape = new SphereGeometry(1, 10, 8)
  const splatShape = new CircleGeometry(1, 18).rotateX(-Math.PI / 2)

  // Too small to see, but drawn, with every shader that poured paint and a can of it need.
  const spare = { materials: wetMaterials(), surface: createPaintSurface(dropShape, 1) }
  // (Glossy, as every paint is a little: without it, it's another shader.)
  spare.surface.setPaint(0xffffff, 1)
  const warmer = new Group()
  for (const material of Object.values(spare.materials)) warmer.add(new Mesh(dropShape, material))
  warmer.add(spare.surface.mesh)
  for (const child of warmer.children) child.frustumCulled = false
  warmer.scale.setScalar(1e-5)
  warmer.visible = false
  scene.add(warmer)
  let warmFrames = 0

  function create(source: PourStream): Pour {
    const points = LENGTHS * SIDES
    const geometry = new BufferGeometry()
    for (const name of ['position', 'normal']) {
      const attribute = new BufferAttribute(new Float32Array(points * 3), 3)
      geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage))
    }
    const index: number[] = []
    for (let i = 0; i < LENGTHS - 1; i++) {
      for (let j = 0; j < SIDES; j++) {
        const [a, b] = [i * SIDES + j, i * SIDES + ((j + 1) % SIDES)]
        index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES)
      }
    }
    geometry.setIndex(index)
    const materials = wetMaterials()
    const tube = new Mesh(geometry, materials.paint)
    tube.castShadow = true
    tube.frustumCulled = false
    const drops = Array.from({ length: DROPS.count }, () => new Mesh(dropShape, materials.paint))
    const splats = Array.from({ length: SPLATS.count }, () => new Mesh(splatShape, materials.splat))
    const group = new Group()
    group.add(tube, ...drops, ...splats)
    scene.add(group)
    return {
      stream: NEW_STREAM,
      source,
      group,
      tube,
      materials,
      drops,
      splats,
      worktop: 0,
      landedMs: -Infinity,
    }
  }

  const spot: WorldSpot = { x: 0, y: 0, z: 0 }
  const next: WorldSpot = { x: 0, y: 0, z: 0 }

  /** Shapes the tube along the arc from the stream's tail to its head. */
  function shapeTube({ tube, source }: Pour, stream: Stream, nowMs: number, still: boolean): void {
    // (Numbers one by one, not in lists: this runs for hundreds of points every frame of a pour.)
    const position = tube.geometry.getAttribute('position')
    const normal = tube.geometry.getAttribute('normal')
    const positions = position.array
    const normals = normal.array
    const thick = THICK * (0.35 + 0.65 * Math.sqrt(stream.flow))
    const { head, tail } = stream
    for (let i = 0; i < LENGTHS; i++) {
      const along = i / (LENGTHS - 1)
      const k = tail + (head - tail) * along
      pourPoint(source, k, spot)
      pourPoint(source, Math.min(1, k + 0.01), next)
      if (k > 0.99) {
        pourPoint(source, k - 0.01, next)
        next.x = 2 * spot.x - next.x
        next.y = 2 * spot.y - next.y
        next.z = 2 * spot.z - next.z
      }
      let dx = next.x - spot.x
      let dy = rise(next.z - spot.z)
      let dz = next.y - spot.y
      const length = Math.hypot(dx, dy, dz) || 1
      dx /= length
      dy /= length
      dz /= length
      // Across it: level, and at right angles to both.
      const flat = Math.hypot(dx, dz)
      const ax = flat > 1e-4 ? -dz / flat : 1
      const az = flat > 1e-4 ? dx / flat : 0
      const bx = dy * az
      const by = dz * ax - dx * az
      const bz = -dy * ax
      // It stretches thinner as it falls, with lumps running down it, and is round at loose ends.
      const lump = still ? 0 : 0.13 * Math.sin(k * 15 - nowMs * 0.03)
      const startEnd = tail > 0 ? Math.min(1, along * 5) : 1
      const headEnd = head < 1 ? Math.min(1, (1 - along) * 6) : 1
      const r = thick * (1.15 - 0.4 * k + lump) * Math.sqrt(startEnd * headEnd)
      for (let j = 0; j < SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2
        const c = Math.cos(angle)
        const s = Math.sin(angle)
        const at = (i * SIDES + j) * 3
        normals[at] = ax * c + bx * s
        normals[at + 1] = by * s
        normals[at + 2] = az * c + bz * s
        positions[at] = spot.x + normals[at] * r
        positions[at + 1] = rise(spot.z) + normals[at + 1] * r
        positions[at + 2] = spot.y + normals[at + 2] * r
      }
    }
    position.needsUpdate = true
    normal.needsUpdate = true
  }

  /** Drops thrown up round where it lands, falling back in. */
  function moveDrops({ drops, source }: Pour, landing: boolean, flow: number, nowMs: number): void {
    const { to } = source
    drops.forEach((drop, i) => {
      const run = nowMs / DROPS.flightMs + i / drops.length
      const k = run % 1
      drop.visible = landing
      const angle = (i * 2.4 + Math.floor(run) * 1.7) % (Math.PI * 2)
      const reach = DROPS.reach * k * (0.55 + 0.45 * ((i * 7) % 5) * 0.25)
      const high = DROPS.high * 4 * k * (1 - k) * (0.5 + 0.5 * flow)
      drop.position.set(
        to.x + Math.cos(angle) * reach,
        rise(to.z) + high,
        to.y + Math.sin(angle) * reach
      )
      drop.scale.setScalar(DROPS.radius * (1 - 0.4 * k) * (0.6 + 0.4 * flow))
    })
  }

  return {
    warm() {
      warmFrames = 3
    },
    update(streams, surfaceOf, { nowMs, deltaMs, still }) {
      warmer.visible = warmFrames-- > 0
      for (const source of streams) {
        let pour = pours.get(source.stationId)
        if (!pour) pours.set(source.stationId, (pour = create(source)))
        // A different canister starts a stream of its own.
        if (pour.source.ingredient !== source.ingredient) pour.stream = NEW_STREAM
        pour.source = source
        pour.worktop = source.to.z - ART_HEIGHTS.can
        pour.stream ??= NEW_STREAM
      }
      for (const [id, pour] of pours) {
        const live = streams.find((s) => s.stationId === id)
        if (!live && !pour.group.visible) continue
        pour.group.visible = true
        const z = surfaceOf(id)
        if (z !== undefined) pour.source = { ...pour.source, to: { ...pour.source.to, z } }
        pour.stream = pour.stream && stepStream(pour.stream, live?.flow ?? 0, deltaMs, still)
        const { stream, source, tube, drops, splats, materials } = pour
        const splatMaterial = materials.splat
        const clear = source.ingredient === 'water'
        tube.visible = stream !== null
        const landing = stream !== null && stream.head >= 1
        if (stream) {
          tube.material = clear ? materials.water : materials.paint
          tube.material.color.setHex(source.color)
          for (const drop of drops) drop.material = tube.material
          shapeTube(pour, stream, nowMs, still)
        }
        moveDrops(pour, landing && !still, stream?.flow ?? 0, nowMs)
        // Flecks on the worktop round the can: none from water, which dries.
        const landed = nowMs - pour.landedMs
        if (landing && !clear) {
          if (landed > SPLATS.lastMs || !splatMaterial.color.equals(tube.material.color)) {
            splatMaterial.color.copy(tube.material.color)
          }
          pour.landedMs = nowMs
        }
        const left = (SPLATS.lastMs - (nowMs - pour.landedMs)) / SPLATS.fadeMs
        splatMaterial.opacity = Math.min(1, Math.max(0, left))
        splats.forEach((splat, i) => {
          splat.visible = !still && left > 0
          const angle = 0.4 + i * 2.1
          const away = 0.2 + 0.035 * ((i * 3) % 4)
          const { x, y } = source.to
          splat.position.set(
            x + Math.cos(angle) * away,
            rise(pour.worktop + 0.8),
            y + Math.sin(angle) * away
          )
          const size = SPLATS.radius * (0.45 + 0.55 * (((i * 5) % 4) / 3))
          splat.scale.set(size * 1.25, 1, size)
        })
        // Kept for the next pour here (`WetMaterials`).
        if (!stream && !(left > 0)) pour.group.visible = false
      }
    },
    destroy() {
      for (const { group, tube, materials } of pours.values()) {
        group.removeFromParent()
        tube.geometry.dispose()
        for (const material of Object.values(materials)) material.dispose()
      }
      pours.clear()
      warmer.removeFromParent()
      spare.surface.destroy()
      for (const material of Object.values(spare.materials)) material.dispose()
      dropShape.dispose()
      splatShape.dispose()
    },
  }
}
