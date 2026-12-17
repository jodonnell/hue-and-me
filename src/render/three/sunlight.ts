import {
  AdditiveBlending,
  AddEquation,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  DstColorFactor,
  Group,
  Mesh,
  OneFactor,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three'
import { hash2 } from '../art/materials'
import type { LightOpening } from '../lighting'
import type { Sun } from './sun'
import { TOWARDS_CAMERA, rise } from './space'

/*
 * Sunlight coming in through the windows and the glass doors (`windowOpenings`, `doorOpenings`):
 * bright dappled patches on the floor, beams in the air, and dust drifting in the beams. The
 * shapes lean with the sun in the shaders, so it can move without rebuilding anything.
 */

const PATCH_HEIGHT = 0.024
const PATCH_STRENGTH = 2.2
const BEAM_STRENGTH = 1.1
/** How bright the shafts from over the wall are, against a window's. */
const HIGH_STRENGTH = 0.3
const MOTES_PER_OPENING = 10

/** Places a point of light: `along` the opening's wall, `h` up it, then `fall` tiles down the beam. */
const PLACE = /* glsl */ `
  uniform vec2 uSun;
  // x: the wall's line; y: 1 on a wall facing east, 0 facing south; z: how bright its light is.
  attribute vec3 aWall;
  vec3 place(float along, float h, float fall) {
    vec2 onWall = aWall.y > 0.5 ? vec2(aWall.x, along) : vec2(along, aWall.x);
    vec2 floorAt = onWall + uSun * fall;
    return vec3(floorAt.x, h - fall, floorAt.y);
  }
`

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`

export interface Sunlight {
  group: Group
  /** `high` are gaps over the wall: broad, faint shafts with no window to them. */
  setOpenings(openings: readonly LightOpening[], high: readonly LightOpening[]): void
  setSun(sun: Sun, strength: number): void
  /** `pxPerTile`: device pixels a tile covers along the screen. */
  update(nowMs: number, still: boolean, pxPerTile: number): void
  destroy(): void
}

export function createSunlight(): Sunlight {
  const uniforms = {
    uSun: { value: new Vector2(1, -1) },
    uColor: { value: new Color() },
    uStrength: { value: 1 },
    uTime: { value: 0 },
    uPixels: { value: 1 },
    uInto: { value: new Vector3(-TOWARDS_CAMERA.x, -TOWARDS_CAMERA.y, -TOWARDS_CAMERA.z) },
  }

  const patchMaterial = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    // Multiplies what's there up, so the floor's grain and joints show through the light.
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: DstColorFactor,
    blendDst: OneFactor,
    vertexShader: /* glsl */ `
      ${PLACE}
      attribute vec2 aEdge;
      varying vec2 vEdge;
      varying vec2 vFloor;
      varying float vHeight;
      varying float vBright;
      void main() {
        vBright = aWall.z;
        vec3 at = place(position.x, position.y, position.y);
        vEdge = aEdge;
        vFloor = at.xz;
        vHeight = position.y;
        at.y = ${PATCH_HEIGHT};
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uTime;
      varying vec2 vEdge;
      varying vec2 vFloor;
      varying float vHeight;
      varying float vBright;
      void main() {
        // Light from higher up has spread further, so its edges are softer.
        float soft = 0.05 + 0.09 * vHeight;
        vec2 edge = smoothstep(vec2(0.0), vec2(soft), vEdge) *
                    smoothstep(vec2(0.0), vec2(soft), 1.0 - vEdge);
        // Leaves outside, stirring.
        vec2 sway = vec2(sin(uTime * 0.0007), cos(uTime * 0.0009)) * 0.12;
        float leaves = noise(vFloor * 3.1 + sway) * 0.65 + noise(vFloor * 7.3 - sway * 2.0) * 0.35;
        float light = edge.x * edge.y * mix(0.45, 1.15, smoothstep(0.28, 0.62, leaves));
        gl_FragColor = vec4(uColor * uStrength * vBright * light * ${PATCH_STRENGTH.toFixed(2)}, 1.0);
      }
    `,
  })

  const beamMaterial = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      ${PLACE}
      // The opening: along from, along to, bottom, top.
      attribute vec4 aOpening;
      varying vec3 vWorld;
      varying vec4 vOpening;
      varying vec3 vWall;
      void main() {
        vec3 at = place(position.x, position.y, position.z);
        vWorld = at;
        vOpening = aOpening;
        vWall = aWall;
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec2 uSun;
      uniform vec3 uInto;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uTime;
      varying vec3 vWorld;
      varying vec4 vOpening;
      varying vec3 vWall;

      // A place or direction in the beam's own terms: along the wall, up it, down the beam.
      vec3 inBeam(vec3 p) {
        bool east = vWall.y > 0.5;
        float fall = east ? p.x / uSun.x : p.z / uSun.y;
        return vec3(east ? p.z - fall * uSun.y : p.x - fall * uSun.x, p.y + fall, fall);
      }

      void main() {
        bool east = vWall.y > 0.5;
        vec3 wall = east ? vec3(vWall.x, 0.0, 0.0) : vec3(0.0, 0.0, vWall.x);
        vec3 from = inBeam(vWorld - wall);
        vec3 dir = inBeam(uInto);
        dir += vec3(lessThan(abs(dir), vec3(1e-4))) * 1e-4;
        vec3 lo = vec3(vOpening.x, vOpening.z, 0.0);
        vec3 hi = vec3(vOpening.y, vOpening.w, vOpening.w);
        // How far the line of sight goes through the beam before leaving it, or meeting the floor.
        vec3 exits = max((lo - from) / dir, (hi - from) / dir);
        float through = min(min(exits.x, min(exits.y, exits.z)), vWorld.y / -uInto.y);
        if (through <= 0.001) discard;
        vec3 middle = from + dir * through * 0.5;
        float fade = exp(-middle.z * 0.55);
        // Light from over the wall has no window to start at: it gathers as it falls.
        if (vWall.z < 1.0) fade = smoothstep(0.2, 1.8, middle.z) * 0.8;
        fade *= vWall.z;
        // Streaks run along the beam; the air drifts slowly through it.
        float streaks = 0.55 + 0.9 * noise(vec2(middle.x * 9.0, middle.y * 9.0) + uTime * 0.00008);
        float light = through * fade * streaks * uStrength * ${BEAM_STRENGTH.toFixed(2)};
        gl_FragColor = vec4(uColor * light, 1.0);
      }
    `,
  })

  const moteMaterial = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      ${PLACE}
      uniform float uTime;
      uniform float uPixels;
      attribute float aSeed;
      varying float vLight;
      void main() {
        float t = uTime * 0.00016 + aSeed * 40.0;
        float fall = position.z + 0.08 * sin(t * 1.3);
        vec3 at = place(position.x + 0.05 * sin(t), position.y + 0.06 * cos(t * 0.7), fall);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        vLight = at.y > 0.03 ? 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 5.0), 2.0) : 0.0;
        gl_PointSize = uPixels * (0.014 + 0.022 * fract(aSeed * 7.7));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vLight;
      void main() {
        float spot = 1.0 - smoothstep(0.05, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(uColor * uStrength * vLight * spot * 1.1, 1.0);
      }
    `,
  })

  const patches = new Mesh(new BufferGeometry(), patchMaterial)
  const beams = new Mesh(new BufferGeometry(), beamMaterial)
  const motes = new Points(new BufferGeometry(), moteMaterial)
  patches.renderOrder = 1
  beams.renderOrder = 5
  motes.renderOrder = 6
  const group = new Group()
  for (const object of [patches, beams, motes]) {
    object.frustumCulled = false
    group.add(object)
  }

  const fill = (
    object: Mesh | Points,
    attributes: Record<string, { size: number; data: number[] }>
  ) => {
    object.geometry.dispose()
    const geometry = new BufferGeometry()
    for (const [name, { size, data }] of Object.entries(attributes)) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size))
    }
    object.geometry = geometry
    object.visible = (attributes.position?.data.length ?? 0) > 0
  }

  return {
    group,
    setOpenings(openings, high) {
      const patch = { position: [] as number[], wall: [] as number[], edge: [] as number[] }
      const beam = { position: [] as number[], wall: [] as number[], opening: [] as number[] }
      const mote = { position: [] as number[], wall: [] as number[], seed: [] as number[] }
      const unit = new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5).toNonIndexed()
      const corners = unit.getAttribute('position')
      const all = [...openings, ...high]
      all.forEach(({ face, at, a0, a1, z0, z1 }, index) => {
        const bright = index < openings.length ? 1 : HIGH_STRENGTH
        const wall = [at, face === 'east' ? 1 : 0, bright]
        const [h0, h1] = [rise(z0), rise(z1)]
        for (const [i, j] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          patch.position.push(a0 + (a1 - a0) * i, h0 + (h1 - h0) * j, 0)
          patch.edge.push(i, j)
          patch.wall.push(...wall)
        }
        for (let i = 0; i < corners.count; i++) {
          beam.position.push(
            a0 + (a1 - a0) * corners.getX(i),
            h0 + (h1 - h0) * corners.getY(i),
            h1 * corners.getZ(i)
          )
          beam.opening.push(a0, a1, h0, h1)
          beam.wall.push(...wall)
        }
        const count = Math.round(MOTES_PER_OPENING * Math.min(1, (a1 - a0) * (h1 - h0) * 6))
        for (let i = 0; i < count; i++) {
          const h = h0 + (h1 - h0) * hash2(i * 3 + 1, index * 7 + 2)
          mote.position.push(
            a0 + (a1 - a0) * hash2(i * 5 + 3, index * 11 + 4),
            h,
            h * hash2(i * 7 + 5, index * 13 + 6)
          )
          mote.seed.push(hash2(i, index))
          mote.wall.push(...wall)
        }
      })
      unit.dispose()
      fill(patches, {
        position: { size: 3, data: patch.position },
        aEdge: { size: 2, data: patch.edge },
        aWall: { size: 3, data: patch.wall },
      })
      fill(beams, {
        position: { size: 3, data: beam.position },
        aOpening: { size: 4, data: beam.opening },
        aWall: { size: 3, data: beam.wall },
      })
      fill(motes, {
        position: { size: 3, data: mote.position },
        aSeed: { size: 1, data: mote.seed },
        aWall: { size: 3, data: mote.wall },
      })
    },
    setSun(sun, strength) {
      uniforms.uSun.value.set(sun.shift.x, sun.shift.z)
      uniforms.uColor.value.set(sun.color)
      uniforms.uStrength.value = strength
    },
    update(nowMs, still, pxPerTile) {
      uniforms.uTime.value = still ? 0 : nowMs
      uniforms.uPixels.value = pxPerTile
    },
    destroy() {
      for (const object of [patches, beams, motes]) object.geometry.dispose()
      for (const material of [patchMaterial, beamMaterial, moteMaterial]) material.dispose()
    },
  }
}
