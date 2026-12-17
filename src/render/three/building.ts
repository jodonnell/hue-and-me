import {
  type Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  type Material,
  type Texture,
  Vector2,
  Vector4,
} from 'three'
import { tileAt, type StoreLayout } from '@/src/sim'
import { hash2 } from '../hash'
import { ART_HEIGHTS } from '../artHeights'
import { floorKind, type DecorFace, type DecorKind } from '../looks'
import { PALETTE, mix, shade, tint } from '../palette'
import { isBackWall, ledgePlant } from '../scene'
import { DOOR_LEAF, WINDOW, planDecor, planLamps } from '../storeDecor'
import {
  SMART,
  WORN_THINGS,
  planPaintChips,
  posterTilt,
  type PaintChip,
  type StoreCondition,
  type WornThing,
} from '../storeCondition'
import { Builder } from './builder'
import { glassy, type PaneMist } from './finishes'
import { MIST_GLSL } from './mist'
import { BOARDS } from './reflections'
import { hangingPlant, pottedPlant } from './foliage'
import type { Materials } from './materials'
import { RISE_PX, rise } from './space'
import type { Season } from './seasons'
import {
  GARDEN_PX,
  GARDEN_SEASONS,
  MASKING_TAPE,
  doorSignTexture,
  gardenTexture,
  posterTexture,
  signTexture,
  tapedSignTexture,
} from './textures'

/*
 * The building in 3D: floors, the tall back walls and the cut-away front ledge, the warehouse
 * doors, what hangs on the walls, and the front door's sliding leaves.
 */

/** The width of the dark gap between floorboards (tiles). */
const GAP = 0.013
/** Depth of the floor slab's side under the floor, in world pixels. */
const SLAB = 18
/** How thick the tall back walls are, in tiles: they stand at the inner edge of their tile. */
const BACK_WALL_THICKNESS = 0.32
/** Heights on a tall wall, in world pixels. */
const WALL = { skirting: 6, wainscot: 42, rail: 47, top: ART_HEIGHTS.backWall, cap: 7 } as const
const BEADS = 9

const built = (layout: StoreLayout, x: number, y: number) => {
  const kind = tileAt(layout, x, y)?.kind
  return kind !== undefined && kind !== 'void'
}

/** Flat shapes on the floor: a rounded rectangle, or (with `line`) just its outline. */
export function roundedShape(u0: number, v0: number, u1: number, v1: number, r: number, line = 0) {
  const trace = (shape: Shape, inset: number) => {
    const [x0, y0, x1, y1] = [u0 + inset, -v1 + inset, u1 - inset, -v0 - inset]
    const k = Math.max(0.001, r - inset)
    shape
      .moveTo(x0 + k, y0)
      .lineTo(x1 - k, y0)
      .absarc(x1 - k, y0 + k, k, -Math.PI / 2, 0, false)
      .lineTo(x1, y1 - k)
      .absarc(x1 - k, y1 - k, k, 0, Math.PI / 2, false)
      .lineTo(x0 + k, y1)
      .absarc(x0 + k, y1 - k, k, Math.PI / 2, Math.PI, false)
      .lineTo(x0, y0 + k)
      .absarc(x0 + k, y0 + k, k, Math.PI, Math.PI * 1.5, false)
    return shape
  }
  const shape = trace(new Shape(), 0)
  if (line > 0) shape.holes.push(trace(new Shape(), line))
  return new ShapeGeometry(shape, 8).rotateX(-Math.PI / 2)
}

function floors(b: Builder, layout: StoreLayout): void {
  const employee = (x: number, y: number) => {
    const tile = tileAt(layout, x, y)
    return tile?.kind === 'floor' && tile.zone === 'employee'
  }
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const tile = tileAt(layout, x, y)
      if (tile && tile.kind !== 'void') {
        b.box(
          { u0: x, v0: y, u1: x + 1, v1: y + 1, z0: -SLAB, h: SLAB - 1, r: 0 },
          {
            color: PALETTE.slab,
          }
        )
      }
      if (!tile || (tile.kind !== 'floor' && tile.kind !== 'entrance')) continue
      if (tile.zone === 'employee') {
        b.sheet(x, y, x + 1, y + 1, -0.6, { color: shade(PALETTE.employeeFloorLine, 0.45) })
      } else {
        b.sheet(x, y, x + 1, y + 1, -0.6, { color: PALETTE.customerFloorLine })
        const tone = hash2(x * 5 + 1, y * 3 + 2)
        const color =
          tone < 0.5
            ? shade(PALETTE.customerFloor, tone * 0.12)
            : tint(PALETTE.customerFloor, (tone - 0.5) * 0.3)
        const half = GAP / 2
        b.sheet(x + half, y + half, x + 1 - half, y + 1 - half, 0, { color, finish: 'floorStone' })
      }
      marks(b, floorKind(tile.zone, tile.area, tile.kind === 'entrance'), x, y)
    }
    // Boards run east along each row, one to three and a half tiles long, over the tiles' joins.
    for (let row = 0; row < BOARDS; row++) {
      const v0 = y + row / BOARDS
      for (let x = 0; x < layout.width; x++) {
        if (!employee(x, y) || (x > 0 && employee(x - 1, y))) continue
        let end = x
        while (employee(end, y)) end++
        let from = x
        for (let i = 0; from < end; i++) {
          const random = hash2(i * 31 + y * 7 + x, row * 13 + y)
          const length = i === 0 ? 0.6 + random * 2 : 1 + random * 2.5
          const to = end - (from + length) < 0.5 ? end : from + length
          const tones = PALETTE.floorPlanks
          const tone = tones[Math.floor(hash2(i * 5 + y, row * 11 + x + y * 3) * tones.length)]
          b.sheet(from + GAP / 2, v0 + GAP / 2, to - GAP / 2, v0 + 1 / BOARDS - GAP / 2, 0, {
            color: tone,
            finish: 'floorWood',
          })
          from = to
        }
      }
    }
  }
}

/** What's painted or laid on a floor tile: the queue's footprints, machine places, mats. */
function marks(b: Builder, kind: ReturnType<typeof floorKind>, x: number, y: number): void {
  const flat = (inset: number, z: number, r: number, color: number, line = 0) =>
    b.at(roundedShape(x + inset, y + inset, x + 1 - inset, y + 1 - inset, r, line), 0, 0, z, {
      color,
    })
  if (kind === 'queue') {
    for (const [u, v] of [
      [0.38, 0.35],
      [0.62, 0.6],
    ]) {
      const color = mix(PALETTE.customerFloor, PALETTE.queueMark, 0.7)
      b.at(roundedShape(u - 0.06, v - 0.11, u + 0.06, v + 0.11, 0.06), x, y, 0.5, { color })
    }
  } else if (kind === 'equipment') {
    flat(0.1, 0.5, 0.08, PALETTE.equipmentMark, 0.03)
  } else if (kind === 'doorway') {
    flat(0.06, 0.5, 0.04, shade(PALETTE.door, 0.1))
    flat(0.18, 1, 0.06, PALETTE.openingMat)
  } else if (kind === 'opening') {
    flat(0.12, 0.6, 0.1, PALETTE.openingMat)
  } else if (kind === 'entrance') {
    const mat = { u0: x + 0.06, v0: y + 0.13, u1: x + 0.94, v1: y + 0.87 }
    b.box({ ...mat, h: 2 }, { color: shade(PALETTE.entranceMat, 0.35) })
    for (let i = 0; i < 8; i++) {
      const v0 = mat.v0 + 0.07 + i * 0.077
      b.box(
        { u0: mat.u0 + 0.07, u1: mat.u1 - 0.07, v0, v1: v0 + 0.06, h: 3 },
        {
          color: PALETTE.entranceMat,
        }
      )
    }
  }
}

/**
 * A run of tall wall along the north (`south` facing) or west edge, from `a0` to `a1` tiles along
 * it: glazed tiles over deep green beadboard, with a skirting, a cap rail and a pale cap.
 */
function tallWall(b: Builder, face: DecorFace, a0: number, a1: number): void {
  const t = BACK_WALL_THICKNESS
  /** A box `out` tiles proud of the wall's face at 1. */
  const box = (from: number, to: number, back: number, out: number, z0: number, z1: number) => {
    const [c0, c1] = [1 - back, 1 + out]
    const span =
      face === 'south' ? { u0: from, u1: to, v0: c0, v1: c1 } : { u0: c0, u1: c1, v0: from, v1: to }
    return { ...span, z0, h: z1 - z0 }
  }
  b.box(
    { ...box(a0, a1, t, 0, 0, WALL.top - 1), r: 0 },
    {
      color: PALETTE.wallTile,
      finish: 'subway',
    }
  )
  const green = { color: PALETTE.wainscot, finish: 'satin' } as const
  b.box(
    { ...box(a0, a1, 0, 0.012, 0, WALL.wainscot), r: 0 },
    {
      color: shade(PALETTE.wainscot, 0.5),
    }
  )
  for (let k = 0; k < (a1 - a0) * BEADS; k++) {
    const from = a0 + k / BEADS
    b.box(
      { ...box(from + 0.006, from + 1 / BEADS - 0.006, 0, 0.028, 0, WALL.wainscot), r: 0.01 },
      green
    )
  }
  b.box(
    { ...box(a0, a1, 0, 0.05, 0, WALL.skirting + 2), r: 0.012 },
    {
      color: shade(PALETTE.wainscot, 0.3),
      finish: 'satin',
    }
  )
  const cream = { color: PALETTE.wallTop, finish: 'satin' } as const
  b.box({ ...box(a0, a1, 0, 0.065, WALL.wainscot, WALL.rail), r: 0.02 }, cream)
  b.box({ ...box(a0, a1, t, 0.03, WALL.top - WALL.cap - 4, WALL.top - WALL.cap), r: 0.01 }, cream)
  const cap = { color: PALETTE.wallTop, finish: 'outdoors' } as const
  b.box({ ...box(a0, a1, t + 0.04, 0.06, WALL.top - WALL.cap, WALL.top), r: 0.02 }, cap)
}

/** The walls and ledges (`b`), and the coping round the slab under the floor (`under`). */
function walls(b: Builder, under: Builder, layout: StoreLayout): void {
  const solid = (x: number, y: number) => {
    const kind = tileAt(layout, x, y)?.kind
    return kind === 'wall' || kind === 'warehouseDoor'
  }
  const corner = 1 - BACK_WALL_THICKNESS
  for (const face of ['south', 'east'] as const) {
    const length = face === 'south' ? layout.width : layout.height
    const on = (a: number) => (face === 'south' ? solid(a, 0) : solid(0, a))
    for (let a = 0; a < length; a++) {
      if (!on(a) || (a > 0 && on(a - 1))) continue
      let end = a
      while (end < length && on(end)) end++
      // The walls meet behind the corner tile's inner corner.
      tallWall(b, face, a === 0 ? corner : a, end)
    }
  }
  const top = ART_HEIGHTS.frontWall
  for (let y = 0; y < layout.height; y++) {
    for (let x = 0; x < layout.width; x++) {
      const kind = tileAt(layout, x, y)?.kind
      const tile = { u0: x, v0: y, u1: x + 1, v1: y + 1 }
      if (kind === 'warehouseDoor') {
        warehouseDoor(b, x, y)
      } else if (kind === 'wall' && !isBackWall(x, y)) {
        // A pale stone ledge under a coping that overhangs its open sides.
        b.box({ ...tile, h: top - 6, r: 0 }, { color: PALETTE.ledgeSide })
        const lip = 0.045
        const side = (dx: number, dy: number) => (solid(x + dx, y + dy) ? 0 : lip)
        b.box(
          {
            u0: x - side(-1, 0),
            v0: y - side(0, -1),
            u1: x + 1 + side(1, 0),
            v1: y + 1 + side(0, 1),
            z0: top - 6,
            h: 6,
            r: 0,
          },
          { color: PALETTE.ledgeTop, finish: 'outdoors' }
        )
        if (ledgePlant(layout, x, y)) pottedPlant(b, x + 0.5, y + 0.5, top)
      }
      // The floor slab's coping: a thin pale lip round the building's open edges.
      if (built(layout, x, y) && !built(layout, x, y + 1)) {
        under.box(
          { u0: x, u1: x + 1, v0: y + 0.94, v1: y + 1.05, z0: -5, h: 5, r: 0 },
          {
            color: PALETTE.ledgeTop,
            finish: 'outdoors',
          }
        )
      }
      if (built(layout, x, y) && !built(layout, x + 1, y)) {
        under.box(
          { u0: x + 0.94, u1: x + 1.05, v0: y, v1: y + 1, z0: -5, h: 5, r: 0 },
          {
            color: PALETTE.ledgeTop,
            finish: 'outdoors',
          }
        )
      }
    }
  }
}

/** The locked warehouse door, in a tall wall or lying in the line of a low one. */
function warehouseDoor(b: Builder, x: number, y: number): void {
  const wood = { color: PALETTE.door, finish: 'wood' } as const
  const brass = { color: PALETTE.doorLock, finish: 'metal' } as const
  if (isBackWall(x, y)) {
    const boards = 4
    for (let i = 0; i < boards; i++) {
      const u0 = x + 0.14 + (i * 0.72) / boards
      b.box({ u0: u0 + 0.006, u1: u0 + 0.72 / boards, v0: y + 1, v1: y + 1.06, h: 86 }, wood)
    }
    b.box({ u0: x + 0.42, u1: x + 0.58, v0: y + 1.05, v1: y + 1.12, z0: 34, h: 13 }, brass)
    return
  }
  const h = ART_HEIGHTS.frontWall
  b.box({ u0: x, v0: y, u1: x + 1, v1: y + 1, h: 6, r: 0 }, { color: PALETTE.ledgeSide })
  for (let i = 0; i < 4; i++) {
    const v0 = y + 0.04 + i * 0.23
    b.box({ u0: x + 0.3, u1: x + 0.7, v0: v0 + 0.006, v1: v0 + 0.23, h: h + 10 }, wood)
  }
  b.box({ u0: x + 0.4, u1: x + 0.6, v0: y + 0.4, v1: y + 0.6, z0: h + 10, h: 13 }, brass)
  b.at(new TorusGeometry(0.06, 0.016, 8, 16, Math.PI), x + 0.5, y + 0.5, h + 23, {
    color: PALETTE.metalDark,
    finish: 'metal',
  })
}

/** A lamp's glow: where its bulb is, in three.js space, and which way it faces. */
export interface LampSpot {
  face: DecorFace
  x: number
  y: number
  z: number
}

/**
 * A black lamp arm high on the wall (`b`), with its dome shade (`shade`) or, in a worn store, a bare
 * bulb's flex and holder (`bare`, 9.1). The bulb hangs in the same place either way, so the light is
 * the same. Returns where its bulb is.
 */
function lamp(b: Builder, shade: Builder, bare: Builder, face: DecorFace, along: number): LampSpot {
  const black = { color: PALETTE.lampShade, finish: 'satin' } as const
  const at = (out: number): [number, number] =>
    face === 'south' ? [along + 0.5, 1 + out] : [1 + out, along + 0.5]
  const [pu, pv] = at(0)
  const [cu, cv] = at(0.3)
  const [mu, mv] = at(0.2)
  b.ball(pu, pv, 150, 0.06, black)
  b.rod([pu, pv, 150], [mu, mv, 157], 0.016, black)
  b.rod([mu, mv, 157], [cu, cv, 148], 0.016, black)
  shade.lathe(
    cu,
    cv,
    [
      [0.19, 126],
      [0.185, 129],
      [0.14, 138],
      [0.07, 145],
      [0.03, 149],
      [0, 150],
    ],
    black
  )
  // A short flex down from the arm's end to a brass holder, just over the bulb.
  bare.rod([cu, cv, 149], [cu, cv, 139], 0.009, black)
  bare.tube(
    { u: cu, v: cv, r: 0.032, rTop: 0.026, z0: 132, h: 8 },
    {
      color: PALETTE.doorLock,
      finish: 'metal',
    }
  )
  return { face, x: cu, y: rise(126), z: cv }
}

const ENLARGED = 1.18
const DECOR_Z = 85

/** Everything built once per layout, and what it needs freed. */
export interface Building {
  group: Group
  /** The floor and everything under it (in `group`): not seen in the floor's own reflection. */
  floor: Group
  lamps: LampSpot[]
  /** The bulbs, lit with the lamps: a mesh with its own material for each, in `lamps`' order. */
  bulbs: Group
  /**
   * Tints what's seen through the windows: the weather, and the time of day. Rain runs down them,
   * and they mist up `mist` (`mistOn`).
   */
  setOutside(tint: Color, rain: number, mist: number, nowMs: number): void
  /** What's seen through the windows is in `season`'s colours. */
  setSeason(season: Season): void
  /**
   * Shows each worn thing (9.1) as worn or put right. Both looks are built with the store, so this
   * only shows one and hides the other. Returns whether anything changed.
   */
  setCondition(condition: Readonly<StoreCondition>): boolean
  destroy(): void
}

interface PaneRain {
  uRain: { value: number }
  uTime: { value: number }
  uMist: { value: number }
  /** The corner of the season's view in the view's texture (`GARDEN_SEASONS`). */
  uSeason: { value: Vector2 }
}

/** The most texels of the garden picture one pixel of a window's view takes in (`glaze`). */
const GARDEN_BLUR = 8

/**
 * Glass over a window's view, with drops running down it that bend what's behind them, misted up
 * round its edges on wet and cold days (6.2), but where a drop has just run.
 */
function glaze(view: MeshBasicMaterial, rain: PaneRain): void {
  view.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, rain)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uRain;
        uniform float uTime;
        uniform float uMist;
        uniform vec2 uSeason;
        ${MIST_GLSL}`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float lane = floor(vMapUv.x * 22.0);
        float luck = fract(sin(lane * 91.7) * 4375.85);
        // Each lane's drop stops and starts on its way down, with a wet trail above it.
        float run = uTime * (0.00012 + 0.00016 * luck) + luck * 7.0;
        float head = 1.0 - fract(run + 0.06 * sin(run * 19.0));
        float above = vMapUv.y - head;
        float across = abs(fract(vMapUv.x * 22.0) - 0.5);
        float drop = step(0.0, above) * (1.0 - smoothstep(0.0, 0.35, above)) *
                     (1.0 - smoothstep(0.15, 0.4, across)) * uRain;
        // Each season's view is a quarter of the picture, kept within it however small it's drawn:
        // a pixel takes in at most ${GARDEN_BLUR} of its texels across, and keeps that far in from its edges,
        // so the picture's smaller copies never mix in the next season's. (How much goes by the
        // view itself, not the drops, which would jump at their edges.)
        vec2 alongX = dFdx(vMapUv) * 0.5;
        vec2 alongY = dFdy(vMapUv) * 0.5;
        const float most = ${(GARDEN_BLUR / GARDEN_PX).toFixed(6)};
        alongX *= min(1.0, most / max(length(alongX), 1e-6));
        alongY *= min(1.0, most / max(length(alongY), 1e-6));
        const float edge = ${((2 * GARDEN_BLUR) / GARDEN_PX).toFixed(6)};
        vec2 inView = clamp(vMapUv + vec2(0.0, 0.12 * drop), edge, 1.0 - edge);
        vec4 seen = textureGrad(map, inView * 0.5 + uSeason, alongX, alongY);
        diffuseColor *= seen;
        diffuseColor.rgb += 0.28 * drop;
        // Mist, pale in the light of the day: greyer than the view, and as dark at night.
        float mist = uMist > 0.0 ? mistAt(vMapUv, uMist) * (1.0 - min(1.0, drop * 2.5)) : 0.0;
        vec3 fogged = mix(diffuse, vec3(dot(diffuse, vec3(0.3333))), 0.55) * 0.92 + 0.03;
        diffuseColor.rgb = mix(diffuseColor.rgb, fogged, mist);
        // The panes: light across them slantwise, and along their edges.
        float slant = vMapUv.x + vMapUv.y * 0.7;
        float sheen = smoothstep(0.62, 0.66, slant) * (1.0 - smoothstep(0.84, 0.88, slant)) +
                      0.6 * smoothstep(0.93, 0.95, slant) * (1.0 - smoothstep(0.99, 1.01, slant));
        vec2 rim = abs(vMapUv - 0.5) * 2.0;
        sheen += 0.8 * smoothstep(0.88, 1.0, max(rim.x, rim.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vec3(0.95, 1.0, 1.0) + 0.04, 0.26 * sheen);`
      )
  }
  view.customProgramCacheKey = () => 'glazed'
}

export function createBuilding(layout: StoreLayout, materials: Materials): Building {
  const b = new Builder()
  const own: { dispose(): void }[] = []
  const views: MeshBasicMaterial[] = []
  const rain: PaneRain = {
    uRain: { value: 0 },
    uTime: { value: 0 },
    uMist: { value: 0 },
    uSeason: { value: new Vector2(...GARDEN_SEASONS.summer) },
  }
  let shownSeason: Season = 'summer'
  const pictures = new Group()
  const ground = new Builder()
  floors(ground, layout)
  walls(b, ground, layout)
  // Each worn thing (9.1) in both its looks, worn and put right, each in a group of its own.
  const looks = (): Record<WornThing, { group: Group; parts: Builder }> => ({
    posters: { group: new Group(), parts: new Builder() },
    lamps: { group: new Group(), parts: new Builder() },
    paint: { group: new Group(), parts: new Builder() },
    sign: { group: new Group(), parts: new Builder() },
  })
  const worn = looks()
  const smart = looks()
  const shown: StoreCondition = { ...SMART }

  /**
   * A picture flat on a back wall (in `into`), `a` tiles along it from the decoration's start, turned
   * `tilt` radians off straight. With `map` already in use, its material is shared.
   */
  const madeFor = new Map<Texture, Material>()
  const picture = (
    map: Texture,
    face: DecorFace,
    along: number,
    z: number,
    w: number,
    h: number,
    out: number,
    {
      glow = false,
      into = pictures,
      tilt = 0,
    }: { glow?: boolean; into?: Group; tilt?: number } = {}
  ) => {
    let material = madeFor.get(map)
    if (!material) {
      const outside = glow ? new MeshBasicMaterial({ map }) : null
      if (outside) {
        views.push(outside)
        glaze(outside, rain)
      }
      material = outside ?? new MeshStandardMaterial({ map, roughness: 0.7, transparent: true })
      madeFor.set(map, material)
      own.push(map, material)
    }
    const mesh = new Mesh(new PlaneGeometry(w, h), material)
    if (face === 'south') mesh.position.set(along, rise(z), 1 + out)
    else mesh.position.set(1 + out, rise(z), along)
    mesh.rotation.set(0, face === 'south' ? 0 : Math.PI / 2, tilt)
    mesh.receiveShadow = !glow
    into.add(mesh)
  }
  const onWall = (face: DecorFace, a0: number, a1: number, out0: number, out1: number) =>
    face === 'south'
      ? { u0: a0, u1: a1, v0: 1 + out0, v1: 1 + out1 }
      : { u0: 1 + out0, u1: 1 + out1, v0: a0, v1: a1 }

  for (const { kind, face, along } of planDecor(layout)) {
    if (kind === 'storeSign') {
      picture(signTexture(), face, along + 1, 88, 2.1, 1.13, 0.012, { into: smart.sign.group })
      // Worn: a hand-lettered card taped up a little crooked (its tape is in the picture).
      picture(tapedSignTexture(), face, along + 1, 90, 1.62, 1.02, 0.014, {
        into: worn.sign.group,
        tilt: face === 'south' ? -0.045 : 0.045,
      })
    } else if (kind === 'hangingPlant') {
      const [u, v] = face === 'south' ? [along + 0.5, 1.2] : [1.2, along + 0.5]
      const [hu, hv] = face === 'south' ? [u, 1] : [1, v]
      const iron = { color: PALETTE.lampShade } as const
      b.rod([hu, hv, 142], [u, v, 146], 0.014, iron)
      b.rod([u, v, 146], [u, v, 124], 0.008, iron)
      hangingPlant(b, u, v, 110)
    } else if (kind === 'window') {
      windowFrame(b, (a0, a1, o0, o1) => onWall(face, along + a0, along + a1, o0, o1))
      const { a0, a1, z0, z1 } = WINDOW
      const middle = face === 'south' ? (a0 + a1) / 2 : 1 - (a0 + a1) / 2
      picture(gardenTexture(), face, along + middle, (z0 + z1) / 2, a1 - a0, rise(z1 - z0), 0.01, {
        glow: true,
      })
    } else {
      const map = posterTexture(kind satisfies DecorKind)
      if (!map) continue
      const [w, h] = [0.72 * ENLARGED, rise(66 * ENLARGED)]
      const frame = onWall(face, along + 0.5 - w / 2 - 0.03, along + 0.5 + w / 2 + 0.03, 0, 0.03)
      const half = (66 * ENLARGED) / 2 + 2.5
      smart.posters.parts.box(
        { ...frame, z0: DECOR_Z - half, h: half * 2 },
        {
          color: shade(PALETTE.wood, 0.35),
          finish: 'wood',
        }
      )
      picture(map, face, along + 0.5, DECOR_Z, w, h, 0.033, { into: smart.posters.group })
      // Worn: the same poster flat on the wall, unframed and a touch crooked, taped at the top.
      const tilt = posterTilt(face, along)
      picture(map, face, along + 0.5, DECOR_Z, w, h, 0.012, { into: worn.posters.group, tilt })
      for (const side of [-1, 1]) tape(worn.posters.parts, face, along + 0.5, w, h, tilt, side)
    }
  }
  const lamps = planLamps(layout).map(({ face, along }) =>
    lamp(b, smart.lamps.parts, worn.lamps.parts, face, along)
  )
  for (const chip of planPaintChips(layout)) paintChip(worn.paint.parts, chip)
  // Each bulb by itself, with a material of its own, so each lamp can go out in its turn (4.4).
  const bulbs = new Group()
  for (const spot of lamps) {
    const bulb = new Builder().ball(spot.x, spot.z, 127, 0.085, { color: 0xfff0cf, finish: 'glow' })
    const material = new MeshBasicMaterial({ color: 0xffffff, vertexColors: true })
    own.push(material)
    bulbs.add(new Mesh(bulb.merged(), material))
  }
  const group = b.build(materials)
  const floor = ground.build(materials)
  group.add(floor, pictures, bulbs)
  for (const thing of WORN_THINGS) {
    for (const look of [worn[thing], smart[thing]]) {
      look.group.add(look.parts.build(materials))
      group.add(look.group)
    }
    worn[thing].group.visible = !shown[thing]
  }
  return {
    group,
    floor,
    lamps,
    bulbs,
    setOutside(tint, amount, mist, nowMs) {
      for (const view of views) view.color.copy(tint)
      rain.uRain.value = amount
      rain.uMist.value = mist
      rain.uTime.value = nowMs % 10_000_000
    },
    setSeason(season) {
      if (season === shownSeason) return
      shownSeason = season
      const [u, v] = GARDEN_SEASONS[season]
      rain.uSeason.value.set(u, v)
    },
    setCondition(condition) {
      let changed = false
      for (const thing of WORN_THINGS) {
        if (shown[thing] === condition[thing]) continue
        shown[thing] = condition[thing]
        smart[thing].group.visible = shown[thing]
        worn[thing].group.visible = !shown[thing]
        changed = true
      }
      return changed
    },
    destroy() {
      for (const item of own) item.dispose()
    },
  }
}

/**
 * A strip of masking tape over the top corner of a worn poster (9.1) on the `side` (-1 left, 1
 * right, as seen), `w` by `h` tiles, hung at `middle` tiles along and turned `tilt` off straight.
 */
function tape(
  b: Builder,
  face: DecorFace,
  middle: number,
  w: number,
  h: number,
  tilt: number,
  side: number
): void {
  // The poster's corner, turned with it, in tiles across and up from its middle.
  const [x, y] = [(side * w) / 2 - side * 0.02, h / 2 - 0.02]
  const across = x * Math.cos(tilt) - y * Math.sin(tilt)
  const up = x * Math.sin(tilt) + y * Math.cos(tilt)
  const strip = new PlaneGeometry(0.18, 0.06).rotateZ(tilt - side * 0.7)
  if (face === 'east') strip.rotateY(Math.PI / 2)
  // (On the west wall the poster's right is further north: along runs the other way.)
  const along = face === 'south' ? middle + across : middle - across
  const [u, v] = face === 'south' ? [along, 1.016] : [1.016, along]
  b.at(strip, u, v, DECOR_Z + up * RISE_PX, { color: MASKING_TAPE })
}

/**
 * A chip in the green panelling's paint (9.1): mostly the older, paler green coat under it, now and
 * then the wood.
 */
function paintChip(b: Builder, { face, along, z, size, seed }: PaintChip): void {
  const shape = new Shape()
  const corners = 7
  for (let i = 0; i < corners; i++) {
    const angle = (i / corners) * Math.PI * 2 + seed
    const reach = (size / 2) * (0.55 + 0.45 * hash2(seed * 97 + i, 5))
    // A little wider than high.
    const [cx, cy] = [Math.cos(angle) * reach * 1.15, Math.sin(angle) * reach * 0.8]
    if (i === 0) shape.moveTo(cx, cy)
    else shape.lineTo(cx, cy)
  }
  const flake = new ShapeGeometry(shape)
  if (face === 'east') flake.rotateY(Math.PI / 2)
  const [u, v] = face === 'south' ? [along, 1.031] : [1.031, along]
  const under = seed < 0.25 ? PALETTE.woodLight : mix(PALETTE.wainscot, PALETTE.cream, 0.42)
  b.at(flake, u, v, z, { color: under })
}

/** A window's deep green frame, glazing bars and cream sill (`WINDOW`). */
function windowFrame(
  b: Builder,
  on: (
    a0: number,
    a1: number,
    out0: number,
    out1: number
  ) => {
    u0: number
    u1: number
    v0: number
    v1: number
  }
): void {
  const { a0, a1, z0, z1 } = WINDOW
  const green = { color: PALETTE.wainscot, finish: 'satin' } as const
  const f = 0.055
  const z = f * 78
  b.box({ ...on(a0 - f, a0, 0, 0.07), z0: z0 - z, h: z1 - z0 + 2 * z }, green)
  b.box({ ...on(a1, a1 + f, 0, 0.07), z0: z0 - z, h: z1 - z0 + 2 * z }, green)
  b.box({ ...on(a0, a1, 0, 0.07), z0: z0 - z, h: z }, green)
  b.box({ ...on(a0, a1, 0, 0.07), z0: z1, h: z }, green)
  const middle = (a0 + a1) / 2
  b.box({ ...on(middle - 0.02, middle + 0.02, 0, 0.05), z0, h: z1 - z0, r: 0 }, green)
  for (const share of [0.25, 0.5, 0.75]) {
    const bar = share === 0.5 ? 2.2 : 1.2
    b.box({ ...on(a0, a1, 0, 0.045), z0: z0 + (z1 - z0) * share - bar, h: bar * 2, r: 0 }, green)
  }
  b.box(
    { ...on(a0 - 0.11, a1 + 0.11, 0, 0.17), z0: z0 - z - 4, h: 5 },
    {
      color: PALETTE.cream,
      finish: 'satin',
    }
  )
}

/** One of the front door's sliding glass leaves. */
export interface DoorLeaf {
  group: Group
  /** Where its west edge is (tiles), how see-through it is, and its sign. */
  set(u: number, alpha: number, sign: 'open' | 'closed'): void
  /** How misted up its glass is (`mistOn`). */
  mist(amount: number): void
  destroy(): void
}

export function createDoorLeaf(y: number, withSign: boolean): DoorLeaf {
  const b = new Builder()
  const { glassInset: inset, glassBottom, glassTop, height, plaque } = DOOR_LEAF
  const green = { color: PALETTE.wainscot, finish: 'satin' } as const
  const [v0, v1] = [-0.035, 0.035]
  b.box({ u0: 0.01, u1: inset, v0, v1, h: height }, green)
  b.box({ u0: 1 - inset, u1: 0.99, v0, v1, h: height }, green)
  b.box({ u0: inset, u1: 1 - inset, v0, v1, h: glassBottom }, green)
  b.box({ u0: inset, u1: 1 - inset, v0, v1, z0: glassTop, h: height - glassTop }, green)
  const handle = withSign ? 0.88 : 0.12
  b.rod([handle, 0.07, 20], [handle, 0.07, 40], 0.018, { color: PALETTE.metal, finish: 'metal' })
  b.box(
    {
      u0: inset,
      u1: 1 - inset,
      v0: -0.008,
      v1: 0.008,
      z0: glassBottom,
      h: glassTop - glassBottom,
      r: 0,
    },
    {
      color: 0xcfeef2,
      finish: 'glass',
    }
  )
  // Its own materials, since the leaves fade as they open.
  const frame = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, transparent: true })
  const pane: PaneMist = { uMist: { value: 0 }, uPane: { value: new Vector4() } }
  const glass = glassy(
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.05,
      transparent: true,
      depthWrite: false,
    }),
    pane
  )
  const group = new Group()
  for (const { finish, geometry } of b.geometries()) {
    const mesh = new Mesh(geometry, finish === 'glass' ? glass : frame)
    mesh.castShadow = finish !== 'glass'
    group.add(mesh)
  }
  const signs = withSign
    ? { open: doorSignTexture('open'), closed: doorSignTexture('closed') }
    : null
  const board =
    signs && new MeshStandardMaterial({ roughness: 0.7, transparent: true, side: DoubleSide })
  if (signs && board) {
    board.map = signs.closed
    const size = new PlaneGeometry(plaque.u1 - plaque.u0, rise(plaque.z1 - plaque.z0) * 1.25)
    const mesh = new Mesh(size, board)
    mesh.position.set((plaque.u0 + plaque.u1) / 2, rise((plaque.z0 + plaque.z1) / 2), 0.05)
    group.add(mesh)
  }
  return {
    group,
    set(u, alpha, sign) {
      group.position.set(u, 0, y + DOOR_LEAF.line)
      pane.uPane.value.set(
        u + inset,
        rise(glassBottom),
        1 - 2 * inset,
        rise(glassTop - glassBottom)
      )
      frame.opacity = alpha
      glass.opacity = 0.32 * alpha
      if (board && signs) {
        board.opacity = alpha
        board.map = signs[sign]
      }
    },
    mist(amount) {
      pane.uMist.value = amount
    },
    destroy() {
      for (const child of group.children) if (child instanceof Mesh) child.geometry.dispose()
      group.removeFromParent()
      for (const item of [frame, glass, board, signs?.open, signs?.closed]) item?.dispose()
    },
  }
}
