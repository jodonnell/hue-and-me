import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  ShaderChunk,
  ShaderMaterial,
  Sprite,
  type Object3D,
  SpriteMaterial,
  Vector3,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { StoreLayout } from '@/src/sim'
import { AMBIENCE, type Ambience } from '../lighting'
import { entranceDoorways } from '../storeDecor'
import type { Building, LampSpot } from './building'
import { TOWARDS_CAMERA, rise } from './space'
import { MOON, daylightAt, moonlight, stepDaylight, sunAt, type Sun } from './sun'
import { glowTexture } from './textures'
import { WEATHER_LOOKS, type WeatherLook } from './weather'

/*
 * The 3D store's lights, following the day (`AMBIENCE` in `lighting.ts`, `sunAt`): a sun from the
 * south-west that casts the shadows and sinks towards evening, the sky's soft light, a cool light
 * from behind that edges people and machines, a faint studio reflection for metal and glaze, and
 * the wall lamps with their cones of light. At lights out the lamps go out one by one
 * (`closing.ts`), so each has its own materials.
 */

const SKY = { above: 0xe9ecff, below: 0x9a6a44, strength: 0.7 } as const
const EDGE = { color: 0x8fb4ff, strength: 0.75, from: { x: 1, y: 0.55, z: -0.75 } } as const
const REFLECTION = 0.32
const LAMP = { color: 0xffb05a, strength: 3.4, reach: 4.6 } as const
/**
 * Real lamp lights at most (each costs every pixel something); any more only glow. A store with fewer
 * lamps has the rest as spares, unlit: every shader is worked out for how many lights there are, so
 * an expansion that brought one more lamp would make them all again, mid-game.
 */
const MOST_LAMPS = 8
const SHADOW_MAP = 3072
const CLOUD = 0xb4c4dc
const LIGHTNING = { color: 0xdfe8ff, strength: 2.2 } as const
/** How bright a lit bulb is, against white (over 1 glows, `post.ts`). */
const BULB = 6
/** The cone of light under a lamp: radii and length, in tiles. */
const CONE = { top: 0.16, bottom: 0.72, length: 1.5 } as const
/** How bright the lamps are until they're switched off at closing time: after hours' light. */
const BEFORE_CLOSING = AMBIENCE.afterHours.lamps

/** A wall lamp's own glows, light and bulb, which go out together. */
interface Lamp {
  halo: SpriteMaterial
  wash: MeshBasicMaterial
  cone: ShaderMaterial
  /** Its real light, if it's one of the first `MOST_LAMPS`. */
  light: PointLight | null
  bulb: MeshBasicMaterial | null
  /** What's hidden while it's off (never the light: the number of lights must stay the same). */
  glows: Object3D[]
}

/**
 * Skips lamps too far from a pixel to light it. The engine works every light out for every pixel,
 * which with a lamp on every few tiles of wall is most of the work.
 */
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
  /(getPointLightInfo\([\s\S]*?)(RE_Direct\( directLight)/,
  '$1if ( directLight.visible ) $2'
)

export interface Lights {
  /**
   * Lights `building`'s lamps for `layout`. What the old lamps own is handed to `retire` to free (at
   * once without it), so it can wait until the new ones are drawn and keep the shaders they share.
   */
  build(layout: StoreLayout, building: Building, retire?: (free: () => void) => void): void
  /**
   * Lights the store for this moment: the part of the day, and `progress` (0..1) through the open
   * day, which the sun follows (`stepDaylight`; at once if `still`), under that `weather`, with
   * lightning `flash` (0..1) bright. At closing time `switches` says how on each lamp is (0..1, in
   * `Building.lamps`' order: `lampSwitch`), from after hours' light; otherwise (`null`) they all
   * shine as the ambience says.
   */
  follow(
    ambience: Ambience,
    progress: number,
    weather: WeatherLook,
    flash: number,
    deltaMs: number,
    still: boolean,
    switches?: readonly number[] | null
  ): void
  /** The sun (or moon) now, and how strongly it shines in (0..1 and over). */
  sunlight(): { sun: Sun; strength: number }
  /** The light the store spills on the ground round it. */
  spill(): Color
  /** How dark it is outside (0..1). */
  dark(): number
  /** How far the moon is up (0..1). */
  night(): number
  /** The light on what's seen through the windows. */
  outside(): Color
  destroy(): void
}

export function createLights(scene: Scene, renderer: WebGLRenderer): Lights {
  const sky = new HemisphereLight(SKY.above, SKY.below, SKY.strength)
  const edge = new DirectionalLight(EDGE.color, EDGE.strength)
  edge.position.set(EDGE.from.x, EDGE.from.y, EDGE.from.z)
  const sun = new DirectionalLight()
  sun.castShadow = true
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.025
  const lamps = new Group()
  scene.add(sky, edge, sun, sun.target, lamps)

  const generator = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const environment = generator.fromScene(room, 0.04)
  room.dispose()
  generator.dispose()
  scene.environment = environment.texture

  const glow = glowTexture()
  const halo = new SpriteMaterial({
    color: LAMP.color,
    map: glow,
    blending: AdditiveBlending,
    depthWrite: false,
  })
  const doorway = new SpriteMaterial({
    color: 0xe8dcc8,
    map: glow,
    blending: AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  })
  const wash = new MeshBasicMaterial({
    color: LAMP.color,
    map: glow,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  })
  const washShape = new PlaneGeometry(1.9, 2.4)
  const coneShape = new CylinderGeometry(CONE.top, CONE.bottom, CONE.length, 40, 1, true)
  const cone = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(LAMP.color) },
      uStrength: { value: 0 },
      uTowards: { value: new Vector3(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z) },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying float vDown;
      void main() {
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vDown = 1.0 - uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uTowards;
      uniform float uStrength;
      varying vec3 vNormalW;
      varying float vDown;
      void main() {
        // Thin at its edges, where there's less lit air to look through.
        float body = pow(abs(dot(normalize(vNormalW), uTowards)), 2.2);
        // (Never below nothing: a pixel's samples can fall just past the edge, and NaN spreads.)
        float fade = pow(clamp(1.0 - vDown, 0.0, 1.0), 1.8);
        gl_FragColor = vec4(uColor * body * fade * uStrength, 1.0);
      }
    `,
  })
  let lampList: Lamp[] = []
  let switches: readonly number[] | null = null
  let ambience: Ambience | null = null
  let weather = WEATHER_LOOKS.clear
  let flash = 0
  let dark = 0
  let daylight = daylightAt({ progress: 0, night: false })
  let layoutSize = { width: 1, height: 1 }
  let shining = { sun: sunAt(0), strength: 1 }
  const spill = new Color()
  const outside = new Color(1, 1, 1)
  const tone = new Color()
  const cloud = new Color()

  /** Points the sun the way its light travels, its shadows covering the whole building. */
  function aim({ shift }: Sun): void {
    const [cx, cz] = [layoutSize.width / 2, layoutSize.height / 2]
    const radius = Math.hypot(cx, cz) + 1
    sun.target.position.set(cx, 0, cz)
    sun.position.set(-shift.x, 1, -shift.z).setLength(radius * 2)
    sun.position.add(sun.target.position)
    const box = sun.shadow.camera
    box.left = box.bottom = -radius
    box.right = box.top = radius
    box.near = radius * 0.5
    box.far = radius * 3.5
    box.updateProjectionMatrix()
  }

  function apply(): void {
    if (!ambience) return
    const { brightness, red, green, blue, lamps: lit, sun: day } = ambience
    const { progress, night: moonlit, fade, evening: late } = daylight
    const night = moonlight(ambience)
    const { grey } = weather
    // Clouds take the gold out of the light, and lightning comes from wherever it last did.
    const clear = moonlit ? MOON : sunAt(progress)
    tone.set(clear.color).lerp(cloud.set(CLOUD), grey * 0.8)
    const now = { ...clear, color: tone.lerp(cloud.set(LIGHTNING.color), flash).getHex() }
    const strength = (moonlit ? night : Math.min(1, day)) * fade * weather.sun + flash
    shining = { sun: now, strength: moonlit ? strength * 0.35 : strength }
    aim(now)
    // Clouds spread the light, so shadows blur; lightning's are the sharpest.
    const spread = (1 - weather.sun) * (1 - flash)
    sun.shadow.radius = 3.5 + 7 * spread - 1.5 * flash
    sun.color.set(now.color)
    sun.intensity = now.strength * strength + LIGHTNING.strength * flash
    // The sky's light goes down with the sun, so the lamps take over.
    const dusk = 1 - 0.28 * late ** 2 * (1 - night)
    sky.intensity = SKY.strength * brightness ** 1.6 * dusk * weather.sky + flash * 0.5
    sky.color.set(SKY.above).lerp(cloud.set(CLOUD), grey * 0.6)
    sky.color.multiply(tone.setRGB(red, green, blue))
    edge.intensity = EDGE.strength * (0.7 + 0.5 * late)
    scene.environmentIntensity = REFLECTION * brightness * dusk
    // A grey day makes the lamps count for more.
    // (It stays light outside until the last third of the day.)
    dark = Math.max(late ** 2, night, grey * 0.75)
    const warmth = 0.8 + 0.45 * Math.max(late, grey * 0.8)
    let total = 0
    for (let i = 0; i < lampList.length; i++) {
      const lamp = lampList[i]
      const level = switches ? BEFORE_CLOSING * (switches[i] ?? 1) : lit
      total += level
      const glow = level * warmth
      if (lamp.light) lamp.light.intensity = LAMP.strength * glow
      lamp.halo.opacity = 0.26 * glow * (1 + 0.7 * weather.fog)
      lamp.wash.opacity = 0.22 * glow
      lamp.cone.uniforms.uStrength.value = 0.3 * glow
      lamp.bulb?.color.setScalar(0.25 + (BULB - 0.25) * level)
      const on = glow > 0.002
      for (const part of lamp.glows) part.visible = on
    }
    // What the lamps together give the doorways and the street.
    const together = lampList.length > 0 ? total / lampList.length : lit
    const evening = together * warmth
    doorway.opacity = 0.2 * weather.fog * (0.4 + 0.6 * together)
    // Grey in bad weather, gold towards evening, and deep blue once the lights are out.
    const open = (1 - night) * (1 - 0.45 * grey)
    outside
      .set(0x1b2a55)
      .lerp(cloud.setRGB(1, 1 - 0.3 * late * (1 - grey), 1 - 0.5 * late * (1 - grey)), open)
    outside.addScalar(flash * 0.6)
    spill.set(now.color).multiplyScalar(0.1 * strength + 0.25 * flash)
    spill.add(tone.set(LAMP.color).multiplyScalar(0.16 * evening))
  }

  const addLamp = (spot: LampSpot, real: boolean, bulb: MeshBasicMaterial | null): Lamp => {
    const [dx, dz] = spot.face === 'south' ? [0, 1] : [1, 0]
    // Copies share their shaders, so they cost nothing to make while loading.
    const lamp: Lamp = {
      halo: halo.clone(),
      wash: wash.clone(),
      cone: cone.clone(),
      light: null,
      bulb,
      glows: [],
    }
    const sprite = new Sprite(lamp.halo)
    sprite.scale.setScalar(1.25)
    sprite.position.set(spot.x + dx * 0.1, spot.y - 0.16, spot.z + dz * 0.1)
    sprite.renderOrder = 4
    // Light washing down the wall from under the shade.
    const onWall = new Mesh(washShape, lamp.wash)
    onWall.position.set(spot.x - dx * 0.26, spot.y - 0.5, spot.z - dz * 0.26)
    if (spot.face === 'east') onWall.rotation.y = Math.PI / 2
    onWall.renderOrder = 3
    const beam = new Mesh(coneShape, lamp.cone)
    beam.position.set(spot.x, spot.y - CONE.length / 2 + 0.02, spot.z)
    beam.renderOrder = 4
    for (const mesh of [onWall, beam]) mesh.userData.sharedGeometry = true
    lamps.add(sprite, onWall, beam)
    lamp.glows.push(sprite, onWall, beam)
    if (real) {
      lamp.light = new PointLight(LAMP.color, LAMP.strength, LAMP.reach, 1.6)
      lamp.light.position.set(spot.x + dx * 0.12, spot.y - rise(8), spot.z + dz * 0.12)
      lamps.add(lamp.light)
    }
    return lamp
  }

  function dropLamps(retire: (free: () => void) => void = (free) => free()): void {
    for (const child of [...lamps.children]) {
      if (child instanceof PointLight) child.dispose()
      child.removeFromParent()
    }
    const old = lampList
    retire(() => {
      for (const lamp of old) {
        lamp.halo.dispose()
        lamp.wash.dispose()
        lamp.cone.dispose()
      }
    })
    lampList = []
  }

  return {
    build(layout, building, retire) {
      dropLamps(retire)
      // In fog, the light from the doorways hangs in the air.
      for (const door of entranceDoorways(layout)) {
        const sprite = new Sprite(doorway)
        sprite.scale.set(door.width * 3, door.width * 2, 1)
        sprite.position.set(door.x + door.width / 2, 1.2, door.y + 2)
        sprite.renderOrder = 4
        lamps.add(sprite)
      }
      lampList = building.lamps.map((spot, i) => {
        const bulb = building.bulbs.children[i]
        const own =
          bulb instanceof Mesh && bulb.material instanceof MeshBasicMaterial ? bulb.material : null
        return addLamp(spot, i < MOST_LAMPS, own)
      })
      // Unlit, they light nothing (`directLight.visible` is false), but keep the count.
      for (let i = lampList.length; i < MOST_LAMPS; i++) {
        lamps.add(new PointLight(LAMP.color, 0, LAMP.reach, 1.6))
      }
      layoutSize = { width: layout.width, height: layout.height }
      aim(shining.sun)
      apply()
    },
    follow(next, progress, look, bright, deltaMs, still, lampsOn = null) {
      ambience = next
      switches = lampsOn
      weather = look
      flash = bright
      const night = moonlight(next) > 0
      daylight = stepDaylight(daylight, { progress, night }, deltaMs, still)
      apply()
    },
    sunlight: () => shining,
    spill: () => spill,
    dark: () => dark,
    night: () => (ambience ? moonlight(ambience) : 0),
    outside: () => outside,
    destroy() {
      for (const item of [
        sun,
        sky,
        edge,
        environment,
        glow,
        halo,
        doorway,
        wash,
        washShape,
        cone,
        coneShape,
      ]) {
        item.dispose()
      }
      dropLamps()
      scene.environment = null
    },
  }
}
