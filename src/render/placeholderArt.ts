import { Container, Graphics, Text } from 'pixi.js'
import {
  CONFIG,
  SEALED_STATES,
  canBeHammered,
  type CanState,
  type Direction,
  type IngredientDefinition,
  type MachineKind,
  type StationType,
} from '@/src/sim'
import {
  parseStationKey,
  type ArtKey,
  type CharacterLook,
  type CharacterView,
  type DecorFace,
  type DecorKind,
  type DoorSign,
  type WallRun,
} from './artKeys'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from './iso'
import { eastFace, isoCircleRadii, isoRoundedRect, southFace } from './isoShapes'
import { PALETTE, mix, shade, tint } from './palette'
import { ART_HEIGHTS, MIXER_CANISTERS } from './artHeights'
import { shelfParts, type ShelfPart } from './shelfArt'
import {
  registerLayout,
  registerMonitorFaces,
  type Point3,
  type RegisterLayout,
} from './registerArt'

/*
 * Placeholder art drawn in code: rounded, outlined, softly shaded shapes in the spirit of the Store spec.
 * Each image is drawn around its anchor at (0, 0): floor tiles, walls and stations around the
 * north corner of their footprint on the floor, characters around their feet. Only `atlas.ts`
 * uses this; swap the atlas for sprite sheets and this file can go.
 */

/** Characters keep the bold ink outline; everything else gets a softer, warm brown edge. */
const INK = PALETTE.ink
const EDGE = PALETTE.edge
const OUTLINE = 2.2

/** The edge colour for a shape of `color`: its own colour, darkened, leaning brown. */
function edgeOf(color: number): number {
  return mix(shade(color, 0.6), EDGE, 0.35)
}
const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif'

/**
 * Where `faceText` puts lettering while an image is being drawn: over all of its shapes (only
 * used where nothing in the same image stands in front of the words).
 */
let lettering: Container | null = null

/**
 * Draws the image for `key` into a new container (shapes, and any lettering over them),
 * anchored at (0, 0).
 */
export function drawPlaceholder(key: ArtKey): Container {
  const root = new Container()
  const g = new Graphics()
  const words = new Container()
  root.addChild(g, words)
  lettering = words
  try {
    drawInto(g, key)
  } finally {
    lettering = null
  }
  return root
}

function drawInto(g: Graphics, key: ArtKey): void {
  if (key.startsWith('floor/')) drawFloor(g, key.slice('floor/'.length))
  else if (key.startsWith('wall/back/')) drawBackWall(g, key.slice('wall/back/'.length) as WallRun)
  else if (key === 'wall/front') drawLedge(g, ART_HEIGHTS.frontWall)
  else if (key === 'wall/front/plant') {
    drawLedge(g, ART_HEIGHTS.frontWall)
    drawPottedPlant(g, ART_HEIGHTS.frontWall)
  } else if (key === 'door/warehouse') drawWarehouseDoor(g)
  else if (key === 'door/warehouseLow') drawLowWarehouseDoor(g)
  else if (key.startsWith('decor/')) {
    const [, kind, face] = key.split('/') as [string, DecorKind, DecorFace]
    drawDecor(g, kind, face)
  } else if (key.startsWith('door/front/'))
    drawDoorLeaf(g, key.slice('door/front/'.length) as DoorSign | 'plain')
  else if (key.startsWith('can/')) drawCan(g, key.slice('can/'.length) as CanState)
  else if (key.startsWith('customer/')) {
    const [, look, view] = key.split('/') as [string, string, CharacterView]
    drawCustomer(g, Number(look), view)
  } else if (key.startsWith('player/')) {
    const [, look, view] = key.split('/') as [string, CharacterLook, CharacterView]
    drawCharacter(g, look, view)
  } else if (key.startsWith('stationFront/')) {
    const station = parseStationKey(key, true)
    if (station?.type === 'shelf')
      shelfFrame(g, station.width, station.height, station.facing, 'front')
  } else {
    const station = parseStationKey(key)
    if (station) STATION_ART[station.type](g, station.width, station.height, station.facing)
  }
}

// ---------------------------------------------------------------------------------------------
// Building blocks

interface BlockSpec {
  u0: number
  v0: number
  u1: number
  v1: number
  /** Height of the block, and of its base above the floor, in pixels. */
  h: number
  z0?: number
  /** Corner radius in tiles. */
  r?: number
  top: number
  side: number
  outline?: number
}

/**
 * A rounded block: the footprint extruded upwards, sides shaded darker towards the floor, with
 * an ink outline around the whole silhouette. The outline is drawn as thick strokes under every
 * slice, which the slice fills then cover, so only the outer edge stays visible.
 */
function block(g: Graphics, spec: BlockSpec): void {
  const { u0, v0, u1, v1, h, top, side } = spec
  const z0 = spec.z0 ?? 0
  const r = spec.r ?? 0.1
  const outline = spec.outline ?? OUTLINE
  const steps = Math.max(1, Math.ceil(h / 3))
  const slice = (i: number) => isoRoundedRect(u0, v0, u1, v1, z0 + (h * i) / steps, r)
  const edge = edgeOf(side)
  for (let i = 0; i <= steps; i++) {
    g.poly(slice(i)).stroke({ width: outline * 2, color: edge, join: 'round' })
  }
  for (let i = 0; i <= steps; i++) {
    g.poly(slice(i)).fill(mix(shade(side, 0.28), side, i / steps))
  }
  // Clean vertical edges at the left, right and front of the silhouette (the stacked slice
  // outlines alone leave them slightly ragged).
  const bottom = slice(0)
  const { left, right, front } = extremes(bottom)
  for (const index of [left, right]) {
    g.moveTo(bottom[index], bottom[index + 1]).lineTo(bottom[index], bottom[index + 1] - h)
  }
  g.stroke({ width: outline, color: edge, cap: 'round' })
  if (r <= 0.02) {
    // A sharp front corner between the two visible faces.
    g.moveTo(bottom[front], bottom[front + 1])
      .lineTo(bottom[front], bottom[front + 1] - h)
      .stroke({ width: Math.max(1, outline * 0.6), color: shade(side, 0.45) })
  }
  g.poly(slice(steps))
    .fill(top)
    .stroke({ width: 2, color: shade(top, 0.35), join: 'round' })
  // Soft highlight on the top face, towards the light (north-west).
  g.poly(isoRoundedRect(u0 + 0.06, v0 + 0.06, (u0 + u1) / 2, (v0 + v1) / 2, z0 + h, r)).fill({
    color: 0xffffff,
    alpha: 0.18,
  })
}

/** Indices (of x values) in a flat point list of the leftmost, rightmost and lowest points. */
function extremes(points: number[]): { left: number; right: number; front: number } {
  let left = 0
  let right = 0
  let front = 0
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] < points[left]) left = i
    if (points[i] > points[right]) right = i
    if (points[i + 1] > points[front + 1]) front = i
  }
  return { left, right, front }
}

/** A soft shadow on the floor around a footprint. */
function shadow(g: Graphics, u0: number, v0: number, u1: number, v1: number, alpha = 0.2): void {
  // A few widening layers, so the shadow is dark under the object and fades out softly.
  for (const [grow, share] of [
    [0.16, 0.3],
    [0.09, 0.35],
    [0.03, 0.45],
  ]) {
    g.poly(
      isoRoundedRect(
        u0 - 0.03 - grow / 2,
        v0 + 0.02 - grow / 2,
        u1 + 0.08 + grow,
        v1 + 0.1 + grow,
        0,
        0.25 + grow
      )
    ).fill({ color: PALETTE.shadow, alpha: alpha * share })
  }
}

interface CylinderSpec {
  u: number
  v: number
  /** Radius in tiles. */
  r: number
  z0: number
  h: number
  body: number
  top: number
  band?: number
}

/** An upright cylinder (cans, tubs, bins), outlined, with a highlight stripe. */
function cylinder(g: Graphics, spec: CylinderSpec): void {
  const { rx, ry } = isoCircleRadii(spec.r)
  const base = worldToScreen(spec.u, spec.v, spec.z0)
  const topY = base.y - spec.h
  const edge = edgeOf(spec.body)
  g.ellipse(base.x, base.y, rx, ry)
    .fill(shade(spec.body, 0.25))
    .stroke({ width: OUTLINE * 0.8, color: edge })
  g.rect(base.x - rx, topY, rx * 2, spec.h).fill(shade(spec.body, 0.08))
  if (spec.band !== undefined) {
    g.rect(base.x - rx, topY + spec.h * 0.35, rx * 2, spec.h * 0.35).fill(spec.band)
  }
  // Rounded shading: a highlight towards the light, the far side in shade.
  g.rect(base.x - rx * 0.6, topY, rx * 0.35, spec.h).fill({ color: 0xffffff, alpha: 0.3 })
  g.rect(base.x + rx * 0.4, topY, rx * 0.6, spec.h).fill({ color: PALETTE.shadow, alpha: 0.12 })
  g.moveTo(base.x - rx, base.y)
    .lineTo(base.x - rx, topY)
    .moveTo(base.x + rx, base.y)
    .lineTo(base.x + rx, topY)
    .stroke({ width: OUTLINE * 0.8, color: edge })
  g.ellipse(base.x, topY, rx, ry)
    .fill(spec.top)
    .stroke({ width: OUTLINE * 0.8, color: edgeOf(spec.top) })
}

/** Where a mixer canister's label is centred below its top, and its half height, in pixels. */
const LABEL_FROM_TOP = 10
const LABEL_HALF_HEIGHT = 7

/**
 * An ingredient's symbol (the same shapes as the HTML panels' `IngredientSymbol`), `size` pixels
 * across, centred on (x, y), filled with `fill` and outlined in ink.
 */
function ingredientSymbol(
  g: Graphics,
  symbol: IngredientDefinition['symbol'],
  x: number,
  y: number,
  size: number,
  fill: number
): void {
  const s = size / 20
  const stroke = { width: Math.max(1, 1.5 * s), color: EDGE, join: 'round' as const }
  // Shapes in a 20×20 box centred on (10, 10), like the SVG ones.
  const at = (px: number, py: number): [number, number] => [x + (px - 10) * s, y + (py - 10) * s]
  switch (symbol) {
    case 'circle':
      g.circle(x, y, 6.5 * s)
        .fill(fill)
        .stroke(stroke)
      break
    case 'sun':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        g.moveTo(...at(10 + Math.cos(a) * 5.5, 10 + Math.sin(a) * 5.5)).lineTo(
          ...at(10 + Math.cos(a) * 8.5, 10 + Math.sin(a) * 8.5)
        )
      }
      g.stroke({ ...stroke, cap: 'round' })
      g.circle(x, y, 4 * s)
        .fill(fill)
        .stroke(stroke)
      break
    case 'drop':
      g.moveTo(...at(10, 2.5))
        .bezierCurveTo(...at(7, 7), ...at(5, 9.6), ...at(5, 12.4))
        .bezierCurveTo(...at(5, 15.2), ...at(7.2, 17.4), ...at(10, 17.4))
        .bezierCurveTo(...at(12.8, 17.4), ...at(15, 15.2), ...at(15, 12.4))
        .bezierCurveTo(...at(15, 9.6), ...at(13, 7), ...at(10, 2.5))
        .closePath()
        .fill(fill)
        .stroke(stroke)
      break
    case 'heart':
      g.moveTo(...at(10, 16.5))
        .bezierCurveTo(...at(10, 16.5), ...at(3, 12.3), ...at(3, 7.6))
        .bezierCurveTo(...at(3, 4.2), ...at(8, 3.2), ...at(10, 6))
        .bezierCurveTo(...at(12, 3.2), ...at(17, 4.2), ...at(17, 7.6))
        .bezierCurveTo(...at(17, 12.3), ...at(10, 16.5), ...at(10, 16.5))
        .closePath()
        .fill(fill)
        .stroke(stroke)
      break
    case 'square':
      g.roundRect(x - 6 * s, y - 6 * s, 12 * s, 12 * s, 1.5 * s)
        .fill(fill)
        .stroke(stroke)
      break
  }
}

/** A filled, outlined polygon. */
function panel(g: Graphics, points: number[], color: number, outline = 2): void {
  g.poly(points).fill(color)
  if (outline > 0) g.stroke({ width: outline, color: EDGE, join: 'round' })
}

// ---------------------------------------------------------------------------------------------
// Floor, walls and door

function drawFloor(g: Graphics, kind: string): void {
  const employee =
    kind === 'employee' || kind === 'equipment' || kind === 'opening' || kind === 'doorway'
  if (employee) woodFloor(g)
  else stoneFloor(g)

  if (kind === 'queue') {
    // Footprints marking where customers line up.
    for (const [u, v] of [
      [0.38, 0.35],
      [0.62, 0.6],
    ]) {
      const p = worldToScreen(u, v)
      g.ellipse(p.x, p.y, 9, 5).fill({ color: PALETTE.queueMark, alpha: 0.7 })
    }
  } else if (kind === 'equipment') {
    g.poly(isoRoundedRect(0.1, 0.1, 0.9, 0.9, 0, 0.08)).stroke({
      width: 3,
      color: PALETTE.equipmentMark,
      alpha: 0.75,
    })
  } else if (kind === 'doorway') {
    g.poly(isoRoundedRect(0.06, 0.06, 0.94, 0.94, 0, 0.04)).fill(shade(PALETTE.door, 0.1))
    g.poly(isoRoundedRect(0.18, 0.18, 0.82, 0.82, 0, 0.06)).fill(PALETTE.openingMat)
  } else if (kind === 'opening') {
    g.poly(isoRoundedRect(0.12, 0.12, 0.88, 0.88, 0, 0.1)).fill(PALETTE.openingMat)
  } else if (kind === 'entrance') {
    g.poly(isoRoundedRect(0.1, 0.15, 0.9, 0.85, 0, 0.12))
      .fill(PALETTE.entranceMat)
      .stroke({ width: 2, color: shade(PALETTE.entranceMat, 0.3) })
  }
}

/** A flat quad on the floor, from (u0, v0) to (u1, v1) in tiles. */
function floorQuad(u0: number, v0: number, u1: number, v1: number): number[] {
  return isoRoundedRect(u0, v0, u1, v1, 0, 0, 0)
}

/** Where each board's end joint falls, so neighbouring rows of boards don't line up. */
const PLANK_JOINTS = [0.34, 0.78, 0.12, 0.58]

/**
 * Warm floorboards running east-west, four to a tile, each a slightly different tone with an end
 * joint and a little grain. No line round the tile, so the boards run on across the floor.
 */
function woodFloor(g: Graphics): void {
  const tones = PALETTE.floorPlanks
  const rows = PLANK_JOINTS.length
  for (let i = 0; i < rows; i++) {
    const v0 = i / rows
    const v1 = (i + 1) / rows
    const joint = PLANK_JOINTS[i]
    // Two lengths of board meeting at the joint, the second a shade off the first.
    g.poly(floorQuad(0, v0, joint, v1)).fill(tones[i % tones.length])
    g.poly(floorQuad(joint, v0, 1, v1)).fill(tones[(i + 2) % tones.length])
    // Grain: a faint lighter streak along each board.
    const a = worldToScreen(0.05, v0 + (v1 - v0) * 0.4)
    const b = worldToScreen(0.95, v0 + (v1 - v0) * 0.4)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1, color: 0xffffff, alpha: 0.08 })
    const c = worldToScreen(joint, v0)
    const d = worldToScreen(joint, v1)
    g.moveTo(c.x, c.y).lineTo(d.x, d.y).stroke({
      width: 1.2,
      color: PALETTE.employeeFloorLine,
      alpha: 0.6,
    })
  }
  for (let i = 0; i <= rows; i++) {
    const a = worldToScreen(0, i / rows)
    const b = worldToScreen(1, i / rows)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke({ width: 1.3, color: PALETTE.employeeFloorLine, alpha: 0.55 })
}

/** Shades of the big stone tiles, so the floor has a gentle variation. */
const STONE_SHADES = [0, 0.025, 0.04, 0.015]

/** Pale stone tiles, four to a floor tile, with grout and a soft polish towards the light. */
function stoneFloor(g: Graphics): void {
  const base = PALETTE.customerFloor
  for (let i = 0; i < 4; i++) {
    const u0 = (i % 2) * 0.5
    const v0 = Math.floor(i / 2) * 0.5
    g.poly(floorQuad(u0, v0, u0 + 0.5, v0 + 0.5)).fill(shade(base, STONE_SHADES[i]))
    g.poly(floorQuad(u0 + 0.04, v0 + 0.04, u0 + 0.26, v0 + 0.26)).fill({
      color: 0xffffff,
      alpha: 0.22,
    })
  }
  for (const t of [0, 0.5]) {
    const a = worldToScreen(0, t)
    const b = worldToScreen(1, t)
    const c = worldToScreen(t, 0)
    const d = worldToScreen(t, 1)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).moveTo(c.x, c.y).lineTo(d.x, d.y)
  }
  g.stroke({ width: 1.4, color: PALETTE.customerFloorLine })
}

/** How thick the tall back walls are, in tiles: they stand at the inner edge of their tile. */
const BACK_WALL_THICKNESS = 0.22
/** Heights on a tall wall's face, in world pixels: skirting, wainscot, rail and top trim. */
const SKIRTING_TOP = 5
const WAINSCOT_TOP = 34
const RAIL_TOP = 38
const TRIM = 7
/** Subway tile rows on a tall wall, in pixels, and tiles across one floor tile's width. */
const SUBWAY_ROW = 8
const SUBWAY_ACROSS = 5

type WallFace = 'south' | 'east'

/**
 * A quad on a vertical face: on a south face (constant v = `at`) from u = a0 to a1, on an east
 * face (constant u = `at`) from v = a0 to a1, between heights z0 and z1.
 */
function faceQuad(
  face: WallFace,
  at: number,
  a0: number,
  a1: number,
  z0: number,
  z1: number
): number[] {
  return face === 'south' ? southFace(a0, a1, at, z0, z1) : eastFace(at, a0, a1, z0, z1)
}

/** A point on a vertical face (see `faceQuad`). */
function facePoint(face: WallFace, at: number, a: number, z: number) {
  return face === 'south' ? worldToScreen(a, at, z) : worldToScreen(at, a, z)
}

/**
 * The inside face of a tall wall, one tile wide: teal wainscot under a cream rail, then cream
 * subway tiles up to a trim. East faces are a touch darker (the light comes from the south-west).
 * Joints are laid out per whole tile, so neighbouring wall tiles join without a seam.
 */
function wallFace(g: Graphics, face: WallFace, at: number, a0: number, a1: number, h: number) {
  const dim = face === 'east' ? 0.06 : 0
  const q = (z0: number, z1: number) => faceQuad(face, at, a0, a1, z0, z1)
  g.poly(q(0, SKIRTING_TOP)).fill(shade(PALETTE.wainscot, 0.35 + dim))
  g.poly(q(SKIRTING_TOP, WAINSCOT_TOP)).fill(shade(PALETTE.wainscot, dim))
  g.poly(q(WAINSCOT_TOP, RAIL_TOP)).fill(shade(PALETTE.wallTile, 0.04 + dim))
  g.poly(q(RAIL_TOP, h - TRIM)).fill(shade(PALETTE.wallTile, dim))
  g.poly(q(h - TRIM, h)).fill(shade(PALETTE.wallTop, 0.08 + dim))
  // Square tiles on the wainscot, two rows.
  const mid = (SKIRTING_TOP + WAINSCOT_TOP) / 2
  for (const z of [mid]) {
    const p0 = facePoint(face, at, a0, z)
    const p1 = facePoint(face, at, a1, z)
    g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
  }
  for (let k = 0; k <= 8; k++) {
    const a = k / 8
    if (a < a0 || a > a1) continue
    const p0 = facePoint(face, at, a, SKIRTING_TOP)
    const p1 = facePoint(face, at, a, WAINSCOT_TOP)
    g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
  }
  g.stroke({ width: 1, color: shade(PALETTE.wainscot, 0.3), alpha: 0.7 })
  // Subway tiles: rows of bricks, every other row offset by half a brick.
  const grout = shade(PALETTE.wallGrout, dim)
  let row = 0
  for (let z = RAIL_TOP; z < h - TRIM; z += SUBWAY_ROW, row++) {
    const p0 = facePoint(face, at, a0, z)
    const p1 = facePoint(face, at, a1, z)
    g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
    const top = Math.min(z + SUBWAY_ROW, h - TRIM)
    const offset = row % 2 === 0 ? 0 : 0.5 / SUBWAY_ACROSS
    for (let k = 0; k <= SUBWAY_ACROSS; k++) {
      const a = k / SUBWAY_ACROSS + offset
      if (a <= a0 || a >= a1) continue
      const b0 = facePoint(face, at, a, z)
      const b1 = facePoint(face, at, a, top)
      g.moveTo(b0.x, b0.y).lineTo(b1.x, b1.y)
    }
  }
  g.stroke({ width: 1, color: grout, alpha: 0.9 })
  // The rail's shadow, and a soft darkening towards the floor.
  const r0 = facePoint(face, at, a0, RAIL_TOP)
  const r1 = facePoint(face, at, a1, RAIL_TOP)
  g.moveTo(r0.x, r0.y).lineTo(r1.x, r1.y).stroke({ width: 1.5, color: EDGE, alpha: 0.25 })
  g.poly(q(0, 12)).fill({ color: EDGE, alpha: 0.12 })
}

/**
 * A tall back wall: thin, standing at the edge of its tile next to the floor (south edge for the
 * north wall, east edge for the west wall), with a pale cap on top. Drawn without an outline so a
 * run of wall tiles reads as one smooth wall.
 */
function drawBackWall(g: Graphics, run: WallRun): void {
  const h = ART_HEIGHTS.backWall
  const t = 1 - BACK_WALL_THICKNESS
  const [u0, v0] = run === 'north' ? [0, t] : run === 'west' ? [t, 0] : [t, t]
  // Ends of the wall (faces that only show where a run stops) in the cap's colour.
  g.poly(eastFace(1, v0, 1, 0, h)).fill(shade(PALETTE.wallTop, 0.22))
  g.poly(southFace(u0, 1, 1, 0, h)).fill(shade(PALETTE.wallTop, 0.16))
  if (run === 'north') wallFace(g, 'south', 1, 0, 1, h)
  if (run === 'west') wallFace(g, 'east', 1, 0, 1, h)
  const cap = isoRoundedRect(u0, v0, 1, 1, h, 0, 0)
  g.poly(cap).fill(PALETTE.wallTop)
  // A darker line along the cap's inner edge, where it meets the face.
  const edge =
    run === 'north'
      ? [worldToScreen(0, 1, h), worldToScreen(1, 1, h)]
      : run === 'west'
        ? [worldToScreen(1, 0, h), worldToScreen(1, 1, h)]
        : []
  if (edge.length) {
    g.moveTo(edge[0].x, edge[0].y)
      .lineTo(edge[1].x, edge[1].y)
      .stroke({ width: 1.5, color: shade(PALETTE.wallTop, 0.3) })
  }
}

/**
 * A low front wall: a pale stone ledge, cut away so the store shows. No outline round each tile,
 * only a faint joint across the top, so the ledge runs on smoothly.
 */
function drawLedge(g: Graphics, h: number): void {
  g.poly(southFace(0, 1, 1, 0, h)).fill(PALETTE.ledgeSide)
  g.poly(eastFace(1, 0, 1, 0, h)).fill(shade(PALETTE.ledgeSide, 0.12))
  g.poly(southFace(0, 1, 1, 0, 4)).fill({ color: EDGE, alpha: 0.18 })
  g.poly(eastFace(1, 0, 1, 0, 4)).fill({ color: EDGE, alpha: 0.22 })
  g.poly(isoRoundedRect(0, 0, 1, 1, h, 0, 0)).fill(PALETTE.ledgeTop)
  g.poly(isoRoundedRect(0.04, 0.04, 0.5, 0.5, h, 0, 0)).fill({ color: 0xffffff, alpha: 0.25 })
  const a = worldToScreen(0, 0, h)
  const b = worldToScreen(0, 1, h)
  const c = worldToScreen(1, 1, h)
  const d = worldToScreen(1, 0, h)
  // The front edges catch the light; the joint to the next stone is a faint line.
  g.moveTo(b.x, b.y).lineTo(c.x, c.y).lineTo(d.x, d.y).stroke({
    width: 1.5,
    color: 0xffffff,
    alpha: 0.7,
  })
  g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1, color: PALETTE.ledgeSide, alpha: 0.9 })
}

function drawWarehouseDoor(g: Graphics): void {
  drawBackWall(g, 'north')
  panel(g, southFace(0.14, 0.86, 1, 0, 86), PALETTE.door)
  for (const u of [0.32, 0.5, 0.68]) {
    const a = worldToScreen(u, 1, 4)
    const b = worldToScreen(u, 1, 82)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke({ width: 1.5, color: shade(PALETTE.door, 0.35) })
  // Padlock: it stays locked until the warehouse is bought.
  const lock = worldToScreen(0.5, 1, 40)
  g.roundRect(lock.x - 9, lock.y - 6, 18, 15, 3)
    .fill(PALETTE.doorLock)
    .stroke({ width: 2, color: EDGE })
  g.moveTo(lock.x - 6, lock.y - 6)
    .arc(lock.x, lock.y - 6, 6, Math.PI, 0)
    .stroke({ width: 3, color: EDGE })
}

/**
 * The locked warehouse door in a low (cut-away) wall: a door leaf lying in the wall's line, its
 * face turned away from the viewer, so its top and a padlock floating over it say what it is.
 */
function drawLowWarehouseDoor(g: Graphics): void {
  block(g, {
    u0: 0.3,
    v0: 0.04,
    u1: 0.7,
    v1: 0.96,
    h: ART_HEIGHTS.frontWall + 10,
    r: 0.02,
    top: PALETTE.door,
    side: shade(PALETTE.door, 0.25),
    outline: 1.5,
  })
  const lock = worldToScreen(0.5, 0.5, ART_HEIGHTS.frontWall + 34)
  g.roundRect(lock.x - 9, lock.y - 6, 18, 15, 3)
    .fill(PALETTE.doorLock)
    .stroke({ width: 2, color: EDGE })
  g.moveTo(lock.x - 6, lock.y - 6)
    .arc(lock.x, lock.y - 6, 6, Math.PI, 0)
    .stroke({ width: 3, color: EDGE })
}

// ---------------------------------------------------------------------------------------------
// Stations

type StationArt = (g: Graphics, w: number, h: number, facing: Direction) => void

function counterBody(g: Graphics, w: number, h: number, top: number = PALETTE.counterTop): void {
  shadow(g, 0, 0, w, h)
  block(g, {
    u0: 0.03,
    v0: 0.08,
    u1: w - 0.03,
    v1: h - 0.08,
    h: ART_HEIGHTS.counter,
    r: 0.08,
    top,
    side: PALETTE.counterBody,
  })
  // Panel seams on the customer-facing front.
  for (let i = 1; i < w; i++) {
    const a = worldToScreen(i, h - 0.08, 6)
    const b = worldToScreen(i, h - 0.08, ART_HEIGHTS.counter - 6)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke({ width: 1.5, color: shade(PALETTE.counterBody, 0.3) })
  if (top === PALETTE.counterTop) marbleVeins(g, w, h, ART_HEIGHTS.counter)
}

/** Faint grey veins across a marble top `w` by `h` tiles at height `z`, one or two per tile. */
function marbleVeins(g: Graphics, w: number, h: number, z: number): void {
  for (let i = 0; i < Math.max(w, h); i++) {
    const along = w >= h
    const at = (a: number, b: number) =>
      along
        ? worldToScreen(i + a, 0.1 + b * (h - 0.2), z)
        : worldToScreen(0.1 + b * (w - 0.2), i + a, z)
    const p0 = at(0.15, 0.2)
    const p1 = at(0.45, 0.55)
    const p2 = at(0.8, 0.7)
    g.moveTo(p0.x, p0.y).quadraticCurveTo(p1.x, p1.y - 3, p2.x, p2.y)
    const q0 = at(0.5, 0.15)
    const q1 = at(0.7, 0.4)
    g.moveTo(q0.x, q0.y).lineTo(q1.x, q1.y)
  }
  g.stroke({ width: 1, color: PALETTE.counterVein, alpha: 0.7, cap: 'round' })
}

/**
 * Draws the register's monitor (`registerMonitorFaces`): the glass in screen green, the back in
 * metal with an amber price display for customers, the sides darker.
 */
function registerMonitor(g: Graphics, layout: RegisterLayout, z: number): void {
  const colors = { glass: PALETTE.screen, back: PALETTE.metal, side: PALETTE.metalDark }
  for (const face of registerMonitorFaces(layout, z)) {
    if (!face.visible) continue
    const project = ([u, v, pz]: Point3): [number, number] => {
      const p = worldToScreen(u, v, pz)
      return [p.x, p.y]
    }
    panel(g, face.points.flatMap(project), colors[face.kind], 2)
    if (face.kind === 'back') {
      // A small amber price readout in the middle of the back.
      const [a, b] = face.points
      const at = (t: number, dz: number): [number, number] =>
        project([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z + dz])
      panel(g, [...at(0.25, 6), ...at(0.75, 6), ...at(0.75, 14), ...at(0.25, 14)], 0xf2b33d, 1.5)
    }
  }
}

/** One layer of a storage shelf's wooden frame (`shelfParts`). */
function shelfFrame(
  g: Graphics,
  w: number,
  h: number,
  facing: Direction,
  layer: ShelfPart['layer']
): void {
  const wood = { top: PALETTE.woodLight, side: PALETTE.wood, outline: 2 }
  for (const part of shelfParts(w, h, facing)) {
    if (part.layer !== layer) continue
    const { u0, v0, u1, v1, z0, h: height } = part
    // Posts are slim with sharp corners; boards slightly rounded.
    const r = u1 - u0 <= 0.1 ? 0.02 : 0.03
    block(g, { u0, v0, u1, v1, z0, h: height, r, ...wood })
  }
}

function crate(g: Graphics, height: number, brand?: string): void {
  shadow(g, 0, 0, 1, 1)
  block(g, {
    u0: 0.08,
    v0: 0.08,
    u1: 0.92,
    v1: 0.92,
    h: height,
    r: 0.06,
    top: PALETTE.woodLight,
    side: PALETTE.wood,
  })
  for (const z of [height * 0.35, height * 0.7]) {
    const a = worldToScreen(0.1, 0.92, z)
    const b = worldToScreen(0.9, 0.92, z)
    const c = worldToScreen(0.92, 0.1, z)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y)
  }
  g.stroke({ width: 1.5, color: shade(PALETTE.wood, 0.35) })
  if (brand) {
    // A stencilled supplier's name on a label across the front.
    g.poly(southFace(0.2, 0.8, 0.92, height * 0.38, height * 0.67)).fill(PALETTE.cream)
    faceText(brand, worldToScreen(0.5, 0.92, height * 0.525), 'south', 6, PALETTE.ink)
  }
}

/** Draws cylinders back to front so nearer ones overlap further ones. */
function cylinders(g: Graphics, specs: CylinderSpec[]): void {
  for (const spec of [...specs].sort((a, b) => a.u + a.v - (b.u + b.v))) cylinder(g, spec)
}

/** Which visible face shows a station's front: east for east/west-facing, else south. */
function frontFace(
  facing: Direction,
  w: number,
  h: number,
  inset: number
): (a: number, b: number, z0: number, z1: number) => number[] {
  if (facing === 'east' || facing === 'west') {
    return (a, b, z0, z1) => eastFace(w - inset, a * h, b * h, z0, z1)
  }
  return (a, b, z0, z1) => southFace(a * w, b * w, h - inset, z0, z1)
}

const STATION_ART: Record<StationType | MachineKind, StationArt> = {
  expressShaker(g) {
    drawShaker(g, 0, 0, PALETTE.orange)
    bolt(g, 0.96, 0.5, 28)
  },

  dualShaker(g, w, h) {
    // Two shakers side by side along its working side, one per slot.
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) drawShaker(g, u, v, PALETTE.teal)
  },

  advancedMixer(g) {
    drawMixer(g, PALETTE.counterBody)
    bolt(g, 0.92, 0.55, 34)
  },

  autoLidHammer(g) {
    drawLidBench(g, PALETTE.metal, PALETTE.metalDark, false)
    // A press on a post behind the lid spot, its head hanging over the can.
    block(g, {
      u0: 0.66,
      v0: 0.14,
      u1: 0.86,
      v1: 0.34,
      z0: 40,
      h: 58,
      r: 0.03,
      top: PALETTE.shakerBody,
      side: shade(PALETTE.shakerBody, 0.2),
      outline: 2,
    })
    block(g, {
      u0: 0.2,
      v0: 0.22,
      u1: 0.86,
      v1: 0.36,
      z0: 98,
      h: 10,
      r: 0.03,
      top: PALETTE.shakerBody,
      side: shade(PALETTE.shakerBody, 0.2),
      outline: 2,
    })
    const light = worldToScreen(0.94, 0.6, 30)
    g.circle(light.x, light.y, 5).fill(PALETTE.plant).stroke({ width: 1.5, color: EDGE })
  },

  canSupply(g) {
    crate(g, 30, BRANDS.cans)
    const can = {
      r: 0.15,
      z0: 30,
      h: 30,
      body: PALETTE.can,
      top: PALETTE.canLid,
      band: PALETTE.teal,
    }
    cylinders(g, [
      { u: 0.32, v: 0.32, ...can },
      { u: 0.68, v: 0.32, ...can },
      { u: 0.32, v: 0.68, ...can },
      { u: 0.68, v: 0.68, ...can },
    ])
  },

  sheenSupply(g) {
    crate(g, 30, BRANDS.sheens)
    const tub = { r: 0.14, z0: 30, h: 20, top: PALETTE.cream }
    cylinders(g, [
      { u: 0.3, v: 0.35, body: 0xe6e0d4, band: PALETTE.metalDark, ...tub },
      { u: 0.7, v: 0.35, body: PALETTE.can, band: PALETTE.orange, ...tub },
      { u: 0.48, v: 0.7, body: PALETTE.can, band: PALETTE.teal, ...tub },
    ])
    // A sparkle for "gloss".
    const s = worldToScreen(0.75, 0.75, 62)
    g.star(s.x, s.y, 4, 9, 3).fill(0xffffff).stroke({ width: 1.5, color: EDGE })
  },

  mixer(g) {
    drawMixer(g, PALETTE.mixerBody)
  },

  lidStation(g) {
    drawLidBench(g, PALETTE.woodLight, PALETTE.wood, true)
  },

  shaker(g) {
    drawShaker(g, 0, 0, PALETTE.shakerBody)
  },

  shelf(g, w, h, facing) {
    if (facing === 'north') {
      // A storage counter at the back of the front desk, worked from behind it: the desk's body
      // with a wooden top (cans stand on it at counter height).
      counterBody(g, w, h, PALETTE.woodLight)
      return
    }
    shadow(g, 0, 0, w, h)
    // The top board and front posts are a second image, drawn over the cans (`shelfParts`).
    shelfFrame(g, w, h, facing, 'back')
    // The spots cans stand on are drawn with the slots (`shelfSlotSpots`), as their number grows.
  },

  disposalBin(g) {
    shadow(g, 0.15, 0.15, 0.85, 0.85)
    cylinder(g, {
      u: 0.5,
      v: 0.5,
      r: 0.3,
      z0: 0,
      h: 44,
      body: PALETTE.binBody,
      top: shade(PALETTE.binBody, 0.3),
    })
    cylinder(g, {
      u: 0.5,
      v: 0.5,
      r: 0.33,
      z0: 44,
      h: 6,
      body: tint(PALETTE.binBody, 0.25),
      top: tint(PALETTE.binBody, 0.4),
    })
    // Slats and a pedal.
    const c = worldToScreen(0.5, 0.5, 0)
    const { rx } = isoCircleRadii(0.3)
    for (const dx of [-0.45, 0, 0.45]) {
      g.moveTo(c.x + dx * rx, c.y - 8).lineTo(c.x + dx * rx, c.y - 36)
    }
    g.stroke({ width: 2.5, color: tint(PALETTE.binBody, 0.5) })
    g.roundRect(c.x - 7, c.y + 2, 14, 6, 2)
      .fill(PALETTE.metalDark)
      .stroke({ width: 1.5, color: EDGE })
  },

  pickupArea(g, w, h) {
    counterBody(g, w, h)
    const z = ART_HEIGHTS.counter
    g.poly(isoRoundedRect(0.15, 0.22, w - 0.15, h - 0.22, z, 0.08))
      .fill(tint(PALETTE.teal, 0.55))
      .stroke({ width: 2, color: PALETTE.teal })
    for (let u = 0.35; u < w - 0.2; u += 0.3) {
      const a = worldToScreen(u, 0.24, z)
      const b = worldToScreen(u + 0.12, h - 0.24, z)
      g.moveTo(a.x, a.y).lineTo(b.x, b.y)
    }
    g.stroke({ width: 2, color: tint(PALETTE.teal, 0.2), alpha: 0.6 })
    // Service bell.
    const bell = worldToScreen(w - 0.3, h - 0.32, z)
    g.ellipse(bell.x, bell.y, 9, 4).fill(PALETTE.metalDark).stroke({ width: 1.5, color: EDGE })
    g.moveTo(bell.x - 7, bell.y - 1)
      .arc(bell.x, bell.y - 1, 7, Math.PI, 0)
      .closePath()
      .fill(PALETTE.doorLock)
      .stroke({ width: 1.5, color: EDGE })
  },

  register(g, w, h, facing) {
    counterBody(g, w, h)
    // 6.1: keypad, drawer and screen face the cashier (`facing`); customers see the monitor's
    // back with its price display (`registerLayout`).
    const layout = registerLayout(facing)
    const z = ART_HEIGHTS.counter
    const till = 16
    const { body } = layout
    block(g, { ...body, z0: z, h: till, r: 0.06, top: PALETTE.metal, side: PALETTE.metalDark })
    // The cash drawer's front, when the cashier's side is one of the visible faces.
    if (layout.operatorSide === 'south') {
      panel(
        g,
        southFace(body.u0 + 0.12, body.u1 - 0.12, body.v1, z + 3, z + till - 5),
        PALETTE.metal,
        1.5
      )
    } else if (layout.operatorSide === 'east') {
      panel(
        g,
        eastFace(body.u1, body.v0 + 0.12, body.v1 - 0.12, z + 3, z + till - 5),
        PALETTE.metal,
        1.5
      )
    }
    // Keypad keys at the cashier's edge.
    for (const key of layout.keys) {
      const p = worldToScreen(key.u, key.v, z + till)
      g.ellipse(p.x, p.y, 3.5, 2).fill(PALETTE.cream).stroke({ width: 1, color: EDGE })
    }
    registerMonitor(g, layout, z + till)
  },

  frontCounter(g, w, h) {
    counterBody(g, w, h)
    // Spots for setting cans down.
    for (let i = 0; i < w; i++) {
      g.poly(isoRoundedRect(i + 0.18, 0.24, i + 0.82, h - 0.24, ART_HEIGHTS.counter, 0.1)).stroke({
        width: 2,
        color: PALETTE.customerFloorLine,
      })
    }
  },

  counter(g, w, h) {
    counterBody(g, w, h)
    const z = ART_HEIGHTS.counter
    // A potted plant and a fan of colour chips.
    cylinder(g, {
      u: w - 0.45,
      v: h / 2,
      r: 0.14,
      z0: z,
      h: 16,
      body: PALETTE.orange,
      top: shade(PALETTE.wood, 0.4),
    })
    const leaf = worldToScreen(w - 0.45, h / 2, z + 16)
    for (const [dx, dy] of [
      [-10, -10],
      [10, -12],
      [0, -20],
    ]) {
      g.ellipse(leaf.x + dx, leaf.y + dy, 8, 13)
        .fill(PALETTE.plant)
        .stroke({ width: 1.5, color: EDGE })
    }
    const fan = worldToScreen(0.6, h / 2, z)
    PALETTE.pigments.slice(0, 5).forEach((color, i) => {
      const angle = -Math.PI / 2 + (i - 2) * 0.32
      g.moveTo(fan.x, fan.y)
        .lineTo(fan.x + Math.cos(angle - 0.12) * 24, fan.y + Math.sin(angle - 0.12) * 14)
        .lineTo(fan.x + Math.cos(angle + 0.12) * 24, fan.y + Math.sin(angle + 0.12) * 14)
        .closePath()
        .fill(tint(color, 0.3))
        .stroke({ width: 1, color: EDGE })
    })
  },

  brushAisle(g, w, h, facing) {
    gondola(g, w, h)
    const face = frontFace(facing, w, h, 0.12)
    for (const z of [12, 40]) {
      for (let i = 0; i < 6; i++) {
        const a = 0.08 + i * 0.15
        panel(g, face(a, a + 0.06, z, z + 14), PALETTE.woodLight, 1.5)
        panel(g, face(a - 0.01, a + 0.07, z + 14, z + 22), PALETTE.pigments[(i + z) % 8], 1.5)
      }
    }
  },

  worktable(g, w, h) {
    shadow(g, 0, 0, w, h)
    const wood = { top: PALETTE.woodLight, side: PALETTE.wood, outline: 2 }
    const z = ART_HEIGHTS.counter
    for (const [u, v] of [
      [0.08, 0.1],
      [w - 0.18, 0.1],
      [0.08, h - 0.2],
      [w - 0.18, h - 0.2],
    ]) {
      block(g, { u0: u, v0: v, u1: u + 0.1, v1: v + 0.1, h: z - 8, r: 0.02, ...wood })
    }
    block(g, { u0: 0.04, v0: 0.06, u1: w - 0.04, v1: h - 0.06, z0: z - 8, h: 8, r: 0.05, ...wood })
    // Old paint on the top: splashes, a ring where a wet can stood, a drip down the front.
    const splash = worldToScreen(w * 0.3, h * 0.7, z)
    g.ellipse(splash.x, splash.y, 10, 4).fill({ color: PALETTE.orange, alpha: 0.7 })
    const blue = worldToScreen(w * 0.72, h * 0.35, z)
    g.ellipse(blue.x, blue.y, 7, 3).fill({ color: PALETTE.pigments[1], alpha: 0.6 })
    g.circle(blue.x + 9, blue.y + 1, 1.6).fill({ color: PALETTE.pigments[1], alpha: 0.6 })
    const ring = worldToScreen(w * 0.55, h * 0.6, z)
    const { rx, ry } = isoCircleRadii(0.13)
    g.ellipse(ring.x, ring.y, rx, ry).stroke({ width: 2, color: PALETTE.pigments[0], alpha: 0.55 })
    const drip = worldToScreen(w * 0.3, h - 0.06, z - 2)
    g.roundRect(drip.x - 2, drip.y - 2, 4, 9, 2).fill({ color: PALETTE.orange, alpha: 0.8 })
  },

  supplyRack(g, w, h) {
    // Metal shelving with jugs of ingredients and tubs of sheen on two shelves.
    shadow(g, 0, 0, w, h)
    const metal = { top: PALETTE.metal, side: PALETTE.metalDark, outline: 2 }
    const post = (u: number, v: number) =>
      block(g, { u0: u, v0: v, u1: u + 0.08, v1: v + 0.08, h: 92, r: 0.02, ...metal })
    post(0.06, 0.12)
    post(w - 0.14, 0.12)
    for (const z of [4, 46, 86]) {
      block(g, { u0: 0.06, v0: 0.12, u1: w - 0.06, v1: h - 0.12, z0: z, h: 5, r: 0.02, ...metal })
    }
    const jugs: CylinderSpec[] = []
    const along = Math.max(w, h)
    for (const [z, row] of [
      [9, 0],
      [51, 1],
    ] as const) {
      for (let i = 0; i < along * 2; i++) {
        const t = (i + 0.5) / 2
        const color = CONFIG.ingredients[(i + row * 2) % CONFIG.ingredients.length].swatch
        jugs.push({
          u: w >= h ? t : w / 2,
          v: w >= h ? h / 2 : t,
          r: 0.13,
          z0: z,
          h: 26,
          body: PALETTE.can,
          top: PALETTE.canLid,
          band: color,
        })
      }
    }
    cylinders(g, jugs)
    post(0.06, h - 0.2)
    post(w - 0.14, h - 0.2)
  },

  canCases(g, w, h) {
    // 5.10: a metal shelf of shrink-wrapped cases of empty cans, taken one case at a time.
    warehouseShelf(g, w, h, (u, v, z) => drawCanCase(g, u, v, z))
  },

  sheenCases(g, w, h) {
    // Cases of sheen tubs, one band color per sheen.
    const bands = [PALETTE.metalDark, PALETTE.orange, PALETTE.teal, PALETTE.cream]
    let i = 0
    warehouseShelf(g, w, h, (u, v, z) => drawSheenCase(g, u, v, z, bands[i++ % bands.length]))
  },

  cartridgeRack(g, w, h) {
    // Cartridges of every ingredient stood in a rack, their caps the ingredient's color.
    shadow(g, 0, 0, w, h)
    const metal = { top: PALETTE.metal, side: PALETTE.metalDark, outline: 2 }
    const along = Math.max(w, h)
    for (const z of [4, 50]) {
      block(g, { u0: 0.06, v0: 0.2, u1: w - 0.06, v1: h - 0.2, z0: z, h: 5, r: 0.02, ...metal })
    }
    const specs: CylinderSpec[] = []
    const perRow = Math.ceil(CONFIG.ingredients.length / 2)
    for (const [row, z] of [
      [0, 9],
      [1, 55],
    ] as const) {
      for (let i = 0; i < perRow; i++) {
        const ingredient = CONFIG.ingredients[row * perRow + i]
        if (!ingredient) continue
        const t = ((i + 0.5) / perRow) * along
        specs.push({
          u: w >= h ? t : w / 2,
          v: w >= h ? h / 2 : t,
          r: 0.1,
          z0: z,
          h: 34,
          body: PALETTE.can,
          top: ingredient.swatch,
          band: ingredient.swatch,
        })
      }
    }
    cylinders(g, specs)
    for (const [u, v] of [
      [0.06, 0.2],
      [w - 0.14, 0.2],
    ]) {
      block(g, { u0: u, v0: v, u1: u + 0.08, v1: v + 0.08, h: 92, r: 0.02, ...metal })
    }
  },

  bulkStorage(g, w, h) {
    // Pallets of boxed supplies, stacked two and three high.
    shadow(g, 0, 0, w, h)
    for (let u = 0; u < w; u++) {
      for (let v = 0; v < h; v++) {
        block(g, {
          u0: u + 0.04,
          v0: v + 0.06,
          u1: u + 0.96,
          v1: v + 0.94,
          h: 8,
          r: 0.02,
          top: PALETTE.wood,
          side: shade(PALETTE.wood, 0.2),
          outline: 2,
        })
        const levels = (u + v) % 2 === 0 ? 3 : 2
        for (let level = 0; level < levels; level++) {
          block(g, {
            u0: u + 0.1,
            v0: v + 0.12,
            u1: u + 0.9,
            v1: v + 0.88,
            z0: 8 + level * 26,
            h: 24,
            r: 0.04,
            top: tint(PALETTE.woodLight, 0.3),
            side: PALETTE.woodLight,
            outline: 2,
          })
        }
        // The front row's cartons carry a (made-up) maker's name and stripe.
        if (v === h - 1) {
          const brand = BRANDS.cartons[u % BRANDS.cartons.length]
          const stripe = u % 2 === 0 ? PALETTE.orange : PALETTE.teal
          g.poly(southFace(u + 0.1, u + 0.9, v + 0.88, 12, 18)).fill(stripe)
          faceText(brand, worldToScreen(u + 0.5, v + 0.88, 24), 'south', 7, PALETTE.ink)
        }
        // Tape across the top box.
        const z = 8 + levels * 26 - 2
        const a = worldToScreen(u + 0.5, v + 0.12, z)
        const b = worldToScreen(u + 0.5, v + 0.88, z)
        g.moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke({ width: 4, color: tint(PALETTE.wood, 0.2) })
      }
    }
  },

  sampleAisle(g, w, h, facing) {
    gondola(g, w, h)
    const face = frontFace(facing, w, h, 0.12)
    const chips = [...PALETTE.pigments.map((c) => tint(c, 0.45)), ...PALETTE.pigments]
    let n = 0
    for (const z of [8, 30, 52]) {
      for (let i = 0; i < 6; i++) {
        const a = 0.06 + i * 0.155
        panel(g, face(a, a + 0.12, z, z + 16), chips[n++ % chips.length], 1.5)
      }
    }
  },
}

/** A low metal shelf in the warehouse (5.10) with `item` drawn at each tile, two levels high. */
function warehouseShelf(
  g: Graphics,
  w: number,
  h: number,
  item: (u: number, v: number, z: number) => void
): void {
  shadow(g, 0, 0, w, h)
  const metal = { top: PALETTE.metal, side: PALETTE.metalDark, outline: 2 }
  for (const z of [0, 44]) {
    block(g, { u0: 0.05, v0: 0.12, u1: w - 0.05, v1: h - 0.12, z0: z, h: 6, r: 0.02, ...metal })
    for (let u = 0; u < w; u++) for (let v = 0; v < h; v++) item(u, v, z + 6)
  }
  for (const [u, v] of [
    [0.05, h - 0.2],
    [w - 0.13, h - 0.2],
  ]) {
    block(g, { u0: u, v0: v, u1: u + 0.08, v1: v + 0.08, h: 86, r: 0.02, ...metal })
  }
}

/** A shrink-wrapped case of empty cans, its tops showing through the plastic. */
function drawCanCase(g: Graphics, u: number, v: number, z: number): void {
  block(g, {
    u0: u + 0.12,
    v0: v + 0.2,
    u1: u + 0.88,
    v1: v + 0.8,
    z0: z,
    h: 30,
    r: 0.04,
    top: tint(PALETTE.can, 0.2),
    side: PALETTE.can,
    outline: 2,
  })
  const { rx, ry } = isoCircleRadii(0.11)
  for (const [a, b] of [
    [0.32, 0.36],
    [0.68, 0.36],
    [0.32, 0.64],
    [0.68, 0.64],
  ]) {
    const p = worldToScreen(u + a, v + b, z + 30)
    g.ellipse(p.x, p.y, rx, ry).fill(PALETTE.canLid).stroke({ width: 1.5, color: EDGE })
  }
  g.poly(southFace(u + 0.12, u + 0.88, v + 0.8, z + 8, z + 14)).fill(PALETTE.teal)
}

/** A cardboard case of sheen tubs, banded in the sheen's color. */
function drawSheenCase(g: Graphics, u: number, v: number, z: number, band: number): void {
  block(g, {
    u0: u + 0.14,
    v0: v + 0.22,
    u1: u + 0.86,
    v1: v + 0.78,
    z0: z,
    h: 26,
    r: 0.04,
    top: tint(PALETTE.woodLight, 0.3),
    side: PALETTE.woodLight,
    outline: 2,
  })
  g.poly(southFace(u + 0.14, u + 0.86, v + 0.78, z + 9, z + 17)).fill(band)
  const p = worldToScreen(u + 0.7, v + 0.78, z + 22)
  g.star(p.x, p.y, 4, 5, 2).fill(0xffffff).stroke({ width: 1, color: EDGE })
}

/** The mixer: a body with a nozzle and the ingredient canisters on top. */
function drawMixer(g: Graphics, body: number): void {
  shadow(g, 0, 0, 1, 1)
  block(g, {
    u0: 0.1,
    v0: 0.1,
    u1: 0.9,
    v1: 0.9,
    h: ART_HEIGHTS.mixer,
    top: tint(body, 0.45),
    side: body,
  })
  // Dispensing nozzle and a drip of tint on the front.
  panel(g, southFace(0.36, 0.64, 0.9, 16, 40), 0x2f3550)
  const drip = worldToScreen(0.5, 0.9, 14)
  g.circle(drip.x, drip.y, 4).fill(PALETTE.pigments[0]).stroke({ width: 1.5, color: EDGE })
  // The ingredient canisters on top, each with its symbol on a label (the Mixing spec: no
  // ingredient is known by its color alone), in an arc behind the can's spot in the middle.
  // Labels sit near the tops, and the ones further back stand taller, so every label shows
  // over a can in the mixer.
  const spots = MIXER_CANISTERS
  const ring = CONFIG.ingredients.map((ingredient, i) => {
    const spot = spots[i % spots.length]
    return {
      spec: {
        u: spot.u,
        v: spot.v,
        r: 0.1,
        z0: ART_HEIGHTS.mixer,
        h: spot.h,
        body: ingredient.swatch,
        top: tint(ingredient.swatch, 0.35),
      },
      ingredient,
    }
  })
  for (const { spec, ingredient } of ring.sort(
    (a, b) => a.spec.u + a.spec.v - (b.spec.u + b.spec.v)
  )) {
    cylinder(g, spec)
    const base = worldToScreen(spec.u, spec.v, spec.z0)
    const { rx } = isoCircleRadii(spec.r)
    const labelY = base.y - spec.h + LABEL_FROM_TOP
    // Inset so the canister's outline stays whole.
    const inset = 1.2
    g.rect(
      base.x - rx + inset,
      labelY - LABEL_HALF_HEIGHT,
      (rx - inset) * 2,
      LABEL_HALF_HEIGHT * 2
    ).fill(PALETTE.cream)
    ingredientSymbol(g, ingredient.symbol, base.x, labelY, rx * 1.5, ingredient.swatch)
  }
}

/**
 * One shaker on the tile at (`u`, `v`) of a station's footprint: a body with a clamp plate on
 * top, a round window on the front and a dial on the side.
 */
function drawShaker(g: Graphics, u: number, v: number, body: number): void {
  shadow(g, u, v, u + 1, v + 1)
  block(g, {
    u0: u + 0.08,
    v0: v + 0.08,
    u1: u + 0.92,
    v1: v + 0.92,
    h: ART_HEIGHTS.shaker,
    top: tint(body, 0.45),
    side: body,
  })
  block(g, {
    u0: u + 0.26,
    v0: v + 0.26,
    u1: u + 0.74,
    v1: v + 0.74,
    z0: ART_HEIGHTS.shaker,
    h: ART_HEIGHTS.shakerClamp - ART_HEIGHTS.shaker,
    top: PALETTE.metal,
    side: PALETTE.metalDark,
    outline: 2,
  })
  // Round window on the front, a dial on the side.
  const win = worldToScreen(u + 0.5, v + 0.92, 32)
  g.ellipse(win.x, win.y, 20, 15).fill(0x3a4a5a).stroke({ width: 2.5, color: EDGE })
  g.ellipse(win.x - 6, win.y - 5, 6, 3).fill({ color: 0xffffff, alpha: 0.6 })
  const dial = worldToScreen(u + 0.92, v + 0.5, 42)
  g.circle(dial.x, dial.y, 7).fill(PALETTE.cream).stroke({ width: 2, color: EDGE })
  g.moveTo(dial.x, dial.y)
    .lineTo(dial.x + 4, dial.y - 3)
    .stroke({ width: 2, color: EDGE })
}

/** A lightning bolt on a machine's east face (the express shaker, the advanced mixer). */
function bolt(g: Graphics, u: number, v: number, z: number): void {
  const p = worldToScreen(u, v, z)
  g.poly([
    p.x - 3,
    p.y - 12,
    p.x + 5,
    p.y - 12,
    p.x + 1,
    p.y - 3,
    p.x + 6,
    p.y - 3,
    p.x - 4,
    p.y + 12,
    p.x - 1,
    p.y + 1,
    p.x - 6,
    p.y + 1,
  ])
    .fill(PALETTE.doorLock)
    .stroke({ width: 1.5, color: EDGE, join: 'round' })
}

/** The lid station's bench with its stack of lids (and, for the manual one, a mallet). */
function drawLidBench(g: Graphics, top: number, side: number, mallet: boolean): void {
  shadow(g, 0, 0, 1, 1)
  block(g, { u0: 0.06, v0: 0.12, u1: 0.94, v1: 0.88, h: 40, r: 0.06, top, side })
  for (const z of [40, 45, 50]) {
    cylinder(g, {
      u: 0.34,
      v: 0.42,
      r: 0.17,
      z0: z,
      h: 4,
      body: PALETTE.metal,
      top: tint(PALETTE.metal, 0.3),
    })
  }
  if (!mallet) return
  block(g, {
    u0: 0.5,
    v0: 0.58,
    u1: 0.86,
    v1: 0.66,
    z0: 40,
    h: 5,
    r: 0.03,
    top: PALETTE.woodLight,
    side: PALETTE.wood,
    outline: 2,
  })
  block(g, {
    u0: 0.76,
    v0: 0.48,
    u1: 0.9,
    v1: 0.76,
    z0: 40,
    h: 12,
    r: 0.04,
    top: PALETTE.metal,
    side: PALETTE.metalDark,
    outline: 2,
  })
}

/** A double-sided retail shelf unit. */
function gondola(g: Graphics, w: number, h: number): void {
  shadow(g, 0, 0, w, h)
  block(g, {
    u0: 0.12,
    v0: 0.04,
    u1: w - 0.12,
    v1: h - 0.04,
    h: 74,
    r: 0.06,
    top: PALETTE.cream,
    side: tint(PALETTE.wood, 0.25),
  })
}

// ---------------------------------------------------------------------------------------------
// Characters

const LOOKS: Record<CharacterLook, { apron: number; skin: number; hair: number; bun: boolean }> = {
  teal: { apron: PALETTE.teal, skin: 0xf1c6a1, hair: 0x3b2a20, bun: false },
  orange: { apron: PALETTE.orange, skin: 0xc68a63, hair: 0x6b2f1c, bun: true },
}

/** A short, big-headed shop worker in an apron, feet at (0, 0), facing down-right or away. */
function drawCharacter(g: Graphics, look: CharacterLook, view: CharacterView): void {
  const { apron, skin, hair, bun } = LOOKS[look]
  const line = { width: 2.5, color: INK, join: 'round' as const }
  g.ellipse(0, 0, 25, 11).fill({ color: PALETTE.shadow, alpha: 0.22 })
  // Legs and shoes.
  g.roundRect(-14, -26, 11, 24, 5).fill(PALETTE.trousers).stroke(line)
  g.roundRect(3, -26, 11, 24, 5).fill(PALETTE.trousers).stroke(line)
  g.ellipse(-8, -3, 8, 4.5).fill(INK)
  g.ellipse(9, -3, 8, 4.5).fill(INK)
  // Arms and hands.
  g.roundRect(-28, -58, 12, 30, 6).fill(PALETTE.shirt).stroke(line)
  g.roundRect(16, -58, 12, 30, 6).fill(PALETTE.shirt).stroke(line)
  g.circle(-22, -28, 6).fill(skin).stroke(line)
  g.circle(22, -28, 6).fill(skin).stroke(line)
  // Body.
  g.roundRect(-20, -64, 40, 44, 15).fill(PALETTE.shirt).stroke(line)
  if (view === 'front') {
    g.moveTo(-10, -54)
      .lineTo(-6, -64)
      .moveTo(10, -54)
      .lineTo(6, -64)
      .stroke({ width: 3, color: apron })
    g.roundRect(-15, -55, 30, 36, 8)
      .fill(apron)
      .stroke({ ...line, width: 2 })
    g.roundRect(-8, -38, 16, 9, 3).fill(shade(apron, 0.2))
    apronStains(g, look, view)
  } else {
    // Apron straps crossing the back and a bow at the waist.
    g.moveTo(-14, -62)
      .lineTo(14, -38)
      .moveTo(14, -62)
      .lineTo(-14, -38)
      .stroke({ width: 3, color: apron })
    g.moveTo(-20, -36).lineTo(20, -36).stroke({ width: 4, color: apron })
    g.ellipse(-6, -36, 6, 4)
      .fill(apron)
      .stroke({ ...line, width: 1.5 })
    g.ellipse(6, -36, 6, 4)
      .fill(apron)
      .stroke({ ...line, width: 1.5 })
    apronStains(g, look, view)
  }
  // Oversized head.
  const headY = -90
  if (bun)
    g.circle(view === 'front' ? -4 : 0, headY - 28, 11)
      .fill(hair)
      .stroke(line)
  g.circle(0, headY, 28).fill(skin).stroke(line)
  if (view === 'front') {
    g.moveTo(-28, headY - 2)
      .arc(0, headY - 2, 28, Math.PI, 0)
      .quadraticCurveTo(14, headY - 4, 6, headY - 14)
      .quadraticCurveTo(-8, headY - 2, -28, headY - 2)
      .closePath()
      .fill(hair)
      .stroke(line)
    // Face, turned slightly to the right.
    g.ellipse(-3, headY + 4, 3.2, 4.6).fill(INK)
    g.ellipse(12, headY + 4, 3.2, 4.6).fill(INK)
    g.ellipse(-9, headY + 13, 5, 3).fill({ color: 0xf08a8a, alpha: 0.5 })
    g.ellipse(19, headY + 13, 5, 3).fill({ color: 0xf08a8a, alpha: 0.5 })
    g.moveTo(1, headY + 14)
      .quadraticCurveTo(5.5, headY + 19, 10, headY + 14)
      .stroke({ width: 2, color: INK, cap: 'round' })
  } else {
    g.circle(0, headY - 1, 27)
      .fill(hair)
      .stroke(line)
  }
}

/**
 * Customer looks: shirt, trousers, skin, hair, and a hair style. Customers wear no apron, so they
 * never pass for staff.
 */
const CUSTOMER_LOOKS: {
  shirt: number
  trousers: number
  skin: number
  hair: number
  style: 'short' | 'cap' | 'bun' | 'bald'
}[] = [
  { shirt: 0x7c5cbf, trousers: 0x3e3a52, skin: 0xf1c6a1, hair: 0x2b1d14, style: 'short' },
  { shirt: 0xd8504d, trousers: 0x55606e, skin: 0x8d5a3b, hair: 0x1d1612, style: 'cap' },
  { shirt: 0x4f9d5d, trousers: 0x6b4f35, skin: 0xe5b48f, hair: 0xc9892f, style: 'bun' },
  { shirt: 0xe9b949, trousers: 0x2f4a6b, skin: 0xb27a55, hair: 0x3a2a20, style: 'bald' },
  { shirt: 0x4b86c8, trousers: 0x4a4038, skin: 0xf6d2b5, hair: 0x9b4a2a, style: 'short' },
  { shirt: 0xe07fae, trousers: 0x3b4a3f, skin: 0x6f4630, hair: 0x15110e, style: 'bun' },
]

/** A big-headed customer in a plain shirt (no apron), feet at (0, 0), facing down-right or away. */
function drawCustomer(g: Graphics, lookIndex: number, view: CharacterView): void {
  const look = CUSTOMER_LOOKS[Math.abs(Math.trunc(lookIndex)) % CUSTOMER_LOOKS.length]
  const line = { width: 2.5, color: INK, join: 'round' as const }
  g.ellipse(0, 0, 23, 10).fill({ color: PALETTE.shadow, alpha: 0.22 })
  // Legs and shoes.
  g.roundRect(-13, -24, 10, 22, 5).fill(look.trousers).stroke(line)
  g.roundRect(3, -24, 10, 22, 5).fill(look.trousers).stroke(line)
  g.ellipse(-8, -3, 7.5, 4.5).fill(INK)
  g.ellipse(8, -3, 7.5, 4.5).fill(INK)
  // Arms, hands and body.
  g.roundRect(-26, -54, 11, 28, 6).fill(look.shirt).stroke(line)
  g.roundRect(15, -54, 11, 28, 6).fill(look.shirt).stroke(line)
  g.circle(-20, -26, 5.5).fill(look.skin).stroke(line)
  g.circle(20, -26, 5.5).fill(look.skin).stroke(line)
  g.roundRect(-19, -60, 38, 40, 14).fill(look.shirt).stroke(line)
  if (view === 'front') {
    // A collar and a pocket, so the plain shirt reads as a shirt.
    g.moveTo(-7, -59)
      .lineTo(0, -51)
      .lineTo(7, -59)
      .stroke({ width: 2, color: shade(look.shirt, 0.35), cap: 'round', join: 'round' })
    g.roundRect(4, -46, 9, 8, 2).stroke({ width: 1.5, color: shade(look.shirt, 0.3) })
  }
  const headY = -84
  if (look.style === 'bun') {
    g.circle(view === 'front' ? 3 : 0, headY - 27, 10)
      .fill(look.hair)
      .stroke(line)
  }
  g.circle(0, headY, 26).fill(look.skin).stroke(line)
  if (view === 'front') {
    if (look.style === 'cap') {
      g.moveTo(-26, headY - 4)
        .arc(0, headY - 4, 26, Math.PI, 0)
        .closePath()
        .fill(look.shirt)
        .stroke(line)
      g.ellipse(14, headY - 4, 16, 5)
        .fill(shade(look.shirt, 0.2))
        .stroke(line)
    } else if (look.style !== 'bald') {
      g.moveTo(-26, headY - 3)
        .arc(0, headY - 3, 26, Math.PI, 0)
        .quadraticCurveTo(-4, headY - 6, -26, headY - 3)
        .closePath()
        .fill(look.hair)
        .stroke(line)
    }
    g.ellipse(-3, headY + 5, 3, 4.3).fill(INK)
    g.ellipse(11, headY + 5, 3, 4.3).fill(INK)
    g.moveTo(1, headY + 15)
      .lineTo(9, headY + 15)
      .stroke({ width: 2, color: INK, cap: 'round' })
  } else if (look.style === 'cap') {
    g.circle(0, headY - 2, 25)
      .fill(look.shirt)
      .stroke(line)
  } else if (look.style !== 'bald') {
    g.circle(0, headY - 1, 25)
      .fill(look.hair)
      .stroke(line)
  }
}

// ---------------------------------------------------------------------------------------------
// Cans

/**
 * A paint can, its bottom centre at (0, 0): white body with a teal label and a wire handle. Open
 * (a metal rim around what's inside: bare metal when empty, pale paint otherwise) until a lid
 * goes on: a loose lid sits askew on top, a hammered one sits flat with a rim of dents.
 */
function drawCan(g: Graphics, state: CanState): void {
  const r = 0.14
  const h = ART_HEIGHTS.can
  cylinder(g, {
    u: 0,
    v: 0,
    r,
    z0: 0,
    h,
    body: PALETTE.can,
    top: PALETTE.canLid,
    band: PALETTE.teal,
  })
  const top = worldToScreen(0, 0, h)
  const { rx, ry } = isoCircleRadii(r)
  if (canBeHammered({ state })) {
    // Paint shows round the edge of a lid sitting crooked on top.
    g.ellipse(top.x, top.y, rx * 0.78, ry * 0.78).fill(PALETTE.whitePaint)
    g.ellipse(top.x + rx * 0.18, top.y - 4, rx * 0.95, ry * 0.8)
      .fill(PALETTE.metal)
      .stroke({ width: 2, color: EDGE })
    g.ellipse(top.x + rx * 0.18, top.y - 4, rx * 0.55, ry * 0.45).stroke({
      width: 1.5,
      color: PALETTE.metalDark,
    })
  } else if (SEALED_STATES.has(state)) {
    g.ellipse(top.x, top.y, rx * 0.92, ry * 0.92)
      .fill(PALETTE.metal)
      .stroke({ width: 1.5, color: PALETTE.metalDark })
    g.ellipse(top.x, top.y, rx * 0.6, ry * 0.6).stroke({ width: 1.5, color: PALETTE.metalDark })
    g.ellipse(top.x - rx * 0.25, top.y - ry * 0.2, rx * 0.22, ry * 0.15).fill({
      color: 0xffffff,
      alpha: 0.8,
    })
  } else {
    g.ellipse(top.x, top.y, rx * 0.78, ry * 0.78)
      .fill(state === 'empty' ? shade(PALETTE.canLid, 0.15) : PALETTE.whitePaint)
      .stroke({ width: 1.5, color: shade(PALETTE.canLid, 0.25) })
    g.ellipse(top.x - rx * 0.25, top.y - ry * 0.2, rx * 0.25, ry * 0.18).fill({
      color: 0xffffff,
      alpha: 0.9,
    })
  }
  g.moveTo(top.x - rx, top.y)
    .quadraticCurveTo(top.x, top.y - h * 0.75, top.x + rx, top.y)
    .stroke({ width: 2, color: EDGE, cap: 'round' })
}

// ---------------------------------------------------------------------------------------------
// Lettering, stains and decoration

/** How much a vertical face's horizontal lines slope on screen (2:1 tiles). */
const FACE_SKEW = Math.atan2(TILE_HEIGHT, TILE_WIDTH)

/**
 * Words painted on a vertical face, centred on `at`: a south face (its lines slope down to the
 * right) or an east face (up to the right, read from the south-east).
 */
function faceText(
  text: string,
  at: { x: number; y: number },
  face: DecorFace,
  size: number,
  fill: number,
  weight: '600' | '800' = '800'
): void {
  if (!lettering) return
  const words = new Text({
    text,
    resolution: 2,
    style: { fontFamily: FONT, fontSize: size, fontWeight: weight, fill, letterSpacing: 0.5 },
  })
  words.anchor.set(0.5)
  words.position.set(at.x, at.y)
  words.skew.y = face === 'south' ? FACE_SKEW : -FACE_SKEW
  lettering.addChild(words)
}

/** A paint splat: a blob with a few flecks around it. */
function splat(g: Graphics, x: number, y: number, r: number, color: number, alpha = 1): void {
  g.circle(x, y, r).fill({ color, alpha })
  g.circle(x + r * 1.35, y - r * 0.55, r * 0.38).fill({ color, alpha })
  g.circle(x - r * 1.15, y + r * 0.85, r * 0.3).fill({ color, alpha })
  g.circle(x + r * 0.3, y + r * 1.45, r * 0.26).fill({ color, alpha })
}

/** Old paint on each apron (front, then a fleck on the back), in character pixels. */
const APRON_STAINS: Record<CharacterLook, { x: number; y: number; r: number; color: number }[]> = {
  teal: [
    { x: -7, y: -47, r: 3.2, color: PALETTE.pigments[2] },
    { x: 8, y: -27, r: 2.6, color: PALETTE.pigments[0] },
    { x: 7, y: -51, r: 1.7, color: PALETTE.whitePaint },
  ],
  orange: [
    { x: 7, y: -46, r: 3.2, color: PALETTE.pigments[1] },
    { x: -8, y: -29, r: 2.6, color: PALETTE.pigments[3] },
    { x: -5, y: -52, r: 1.7, color: PALETTE.whitePaint },
  ],
}

/** The paint stains on an apron, seen from the front or (a fleck on the bow) from behind. */
function apronStains(g: Graphics, look: CharacterLook, view: CharacterView): void {
  const stains = APRON_STAINS[look]
  if (view === 'front') {
    for (const s of stains) splat(g, s.x, s.y, s.r, s.color)
  } else {
    splat(g, -9, -37, 1.6, stains[0].color)
  }
}

/** Made-up brand names on posters, cartons and crates (no real paint brand). */
const BRANDS = {
  poster: 'SWIRLOO!',
  primer: 'PRIMLY',
  cans: 'TWIRLWELL',
  sheens: 'GLAZEBY',
  cartons: ['SWIRLOO', 'DABBLETON'],
} as const

/**
 * A point on a wall decoration's face, `a` tiles from its left edge (as seen) and `z` pixels up.
 * The face lies against the wall, on the decoration's anchor line.
 */
function decorPoint(face: DecorFace, width: number, a: number, z: number) {
  return face === 'south' ? worldToScreen(a, 0, z) : worldToScreen(0, width - a, z)
}

/** A quad on a decoration's face, from `a0` to `a1` across and `z0` to `z1` up. */
function decorQuad(
  face: DecorFace,
  width: number,
  a0: number,
  a1: number,
  z0: number,
  z1: number
): number[] {
  const p = (a: number, z: number) => decorPoint(face, width, a, z)
  const corners = [p(a0, z0), p(a1, z0), p(a1, z1), p(a0, z1)]
  return corners.flatMap((c) => [c.x, c.y])
}

/**
 * Posters and the store's sign, flat on a back wall: swatch cards, a made-up paint brand, a
 * primer advert, and a wooden "Hue & Me" sign with paint dripping off it.
 */
function drawDecor(g: Graphics, kind: DecorKind, face: DecorFace): void {
  const width = kind === 'storeSign' ? 2 : 1
  const quad = (a0: number, a1: number, z0: number, z1: number) =>
    decorQuad(face, width, a0, a1, z0, z1)
  const at = (a: number, z: number) => decorPoint(face, width, a, z)
  // A thin shadow behind each poster, as if it stood a little off the wall.
  const shadowed = (a0: number, a1: number, z0: number, z1: number) =>
    g.poly(quad(a0 + 0.03, a1 + 0.03, z0 - 3, z1 - 3)).fill({ color: PALETTE.shadow, alpha: 0.18 })
  switch (kind) {
    case 'lamp':
      drawLamp(g, face)
      return
    case 'hangingPlant':
      drawHangingPlant(g, face)
      return
    case 'storeSign': {
      // Lettering painted straight on the tiles, over a swoosh of brush strokes in paint colours.
      const strokes = [PALETTE.teal, PALETTE.pigments[2], PALETTE.orange, PALETTE.pigments[0]]
      strokes.forEach((color, i) => {
        const z = 50 - i * 5
        const a0 = 0.35 + i * 0.05
        const a1 = 1.55 - i * 0.12
        g.poly(quad(a0, a1, z, z + 6)).fill({ color, alpha: 0.92 })
        // A drip off the end of each stroke.
        const drip = at(a0 + 0.06 + i * 0.03, z)
        g.roundRect(drip.x - 1.5, drip.y - 1, 3, 6 + i * 2, 1.5).fill(color)
      })
      faceText('HUE & ME', at(1, 88), face, 26, PALETTE.ink)
      faceText('PAINT CO.', at(1, 66), face, 13, shade(PALETTE.teal, 0.2))
      return
    }
    case 'swatchPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.cream)
      g.poly(quad(0.14, 0.86, 86, 100)).fill(PALETTE.teal)
      faceText('SWATCHES', at(0.5, 93), face, 7, PALETTE.cream)
      const chips = PALETTE.pigments
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const a = 0.21 + col * 0.2
          const z = 42 + (2 - row) * 14
          g.poly(quad(a, a + 0.16, z, z + 10))
            .fill(tint(chips[(row * 3 + col) % chips.length], row === 0 ? 0.45 : 0))
            .stroke({ width: 1, color: EDGE })
        }
      }
      return
    }
    case 'brandPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.orange)
      // A big splash with a can in front of it.
      const middle = at(0.5, 62)
      splat(g, middle.x, middle.y - 2, 9, PALETTE.cream, 0.9)
      g.poly(quad(0.38, 0.62, 50, 70))
        .fill(PALETTE.can)
        .stroke({ width: 1.5, color: EDGE })
      g.poly(quad(0.38, 0.62, 56, 63)).fill(PALETTE.pigments[1])
      faceText(BRANDS.poster, at(0.5, 86), face, 10, PALETTE.cream)
      faceText('one-coat wonder', at(0.5, 41), face, 5, PALETTE.ink, '600')
      return
    }
    case 'primerPoster': {
      shadowed(0.14, 0.86, 34, 100)
      panel(g, quad(0.14, 0.86, 34, 100), PALETTE.teal)
      // A brush with a fresh stroke of paint.
      g.poly(quad(0.24, 0.76, 50, 58)).fill(PALETTE.cream)
      const handle = at(0.66, 62)
      g.roundRect(handle.x - 3, handle.y - 14, 6, 14, 2)
        .fill(PALETTE.woodLight)
        .stroke({ width: 1.2, color: EDGE })
      g.poly(quad(0.56, 0.76, 58, 64))
        .fill(PALETTE.metal)
        .stroke({ width: 1.2, color: EDGE })
      faceText(BRANDS.primer, at(0.5, 88), face, 10, PALETTE.cream)
      faceText('PRIMER', at(0.5, 77), face, 6, PALETTE.doorLock)
      faceText('sticks like gossip', at(0.5, 41), face, 5, PALETTE.cream, '600')
      return
    }
  }
}

/**
 * A point `out` tiles in front of a one-tile decoration's face, `a` tiles from its left edge (as
 * seen) and `z` pixels up: for things that stand off the wall, like lamps and plants.
 */
function offWall(face: DecorFace, a: number, out: number, z: number) {
  return face === 'south' ? worldToScreen(a, out, z) : worldToScreen(out, 1 - a, z)
}

/** Heights of a wall lamp: its wall plate, and the rim of its shade; and its size. */
const LAMP_PLATE = 122
const LAMP_RIM = 100
const LAMP_SCALE = 1.6

/** A black dome wall lamp on a short arm, high on the wall, with its bulb glowing under it. */
function drawLamp(g: Graphics, face: DecorFace): void {
  const k = LAMP_SCALE
  const plate = offWall(face, 0.5, 0, LAMP_PLATE)
  const elbow = offWall(face, 0.5, 0.22, LAMP_PLATE + 2)
  const rim = offWall(face, 0.5, 0.26, LAMP_RIM)
  // Glow on the wall around the lamp.
  g.ellipse(plate.x, plate.y + 10, 22 * k, 16 * k).fill({ color: PALETTE.lampLight, alpha: 0.18 })
  g.roundRect(plate.x - 4 * k, plate.y - 6 * k, 8 * k, 12 * k, 2 * k).fill(PALETTE.lampShade)
  g.moveTo(plate.x, plate.y)
    .quadraticCurveTo(elbow.x, elbow.y - 8 * k, rim.x, rim.y - 13 * k)
    .stroke({ width: 2.5 * k, color: PALETTE.lampShade, cap: 'round' })
  // The dome: a rounded cap over a flared rim.
  g.moveTo(rim.x - 11 * k, rim.y)
    .bezierCurveTo(
      rim.x - 10 * k,
      rim.y - 9 * k,
      rim.x - 6 * k,
      rim.y - 14 * k,
      rim.x,
      rim.y - 14 * k
    )
    .bezierCurveTo(
      rim.x + 6 * k,
      rim.y - 14 * k,
      rim.x + 10 * k,
      rim.y - 9 * k,
      rim.x + 11 * k,
      rim.y
    )
    .closePath()
    .fill(PALETTE.lampShade)
  g.moveTo(rim.x - 5 * k, rim.y - 11 * k)
    .quadraticCurveTo(rim.x - 8 * k, rim.y - 6 * k, rim.x - 8 * k, rim.y - 2 * k)
    .stroke({ width: 1.5 * k, color: 0xffffff, alpha: 0.25, cap: 'round' })
  g.ellipse(rim.x, rim.y, 11 * k, 3.5 * k).fill(shade(PALETTE.lampShade, 0.3))
  g.ellipse(rim.x, rim.y + 0.5 * k, 7 * k, 2.4 * k).fill(tint(PALETTE.lampLight, 0.65))
}

/** Leaves of a hanging plant: around the pot's top, then trailing down, in pot pixels. */
const PLANT_LEAVES: { x: number; y: number; r: number; angle: number; dark: boolean }[] = [
  { x: -11, y: -8, r: 7, angle: -0.6, dark: true },
  { x: 11, y: -8, r: 7, angle: 0.6, dark: true },
  { x: -4, y: -14, r: 7, angle: -0.2, dark: false },
  { x: 6, y: -15, r: 6.5, angle: 0.3, dark: false },
  { x: 0, y: -9, r: 6, angle: 0, dark: false },
  { x: -15, y: -1, r: 6, angle: -1, dark: false },
  { x: 15, y: -1, r: 6, angle: 1, dark: false },
]
/** Vines trailing from the pot: x offset, length in pixels, and sway. */
const PLANT_VINES = [
  { x: -12, length: 34, sway: -5 },
  { x: -4, length: 50, sway: 3 },
  { x: 7, length: 42, sway: -3 },
  { x: 13, length: 26, sway: 4 },
]

/** A potted plant hung on the wall from a bracket, its vines trailing down the tiles. */
function drawHangingPlant(g: Graphics, face: DecorFace): void {
  const hook = offWall(face, 0.5, 0, 120)
  const pot = offWall(face, 0.5, 0.22, 94)
  g.moveTo(hook.x, hook.y)
    .lineTo(pot.x, hook.y + 4)
    .lineTo(pot.x, pot.y - 16)
    .stroke({ width: 2, color: PALETTE.lampShade, cap: 'round', join: 'round' })
  for (const vine of PLANT_VINES) {
    const x0 = pot.x + vine.x
    const y0 = pot.y - 2
    g.moveTo(x0, y0)
      .quadraticCurveTo(
        x0 + vine.sway,
        y0 + vine.length * 0.6,
        x0 - vine.sway * 0.4,
        y0 + vine.length
      )
      .stroke({ width: 1.5, color: PALETTE.leafDark, cap: 'round' })
    for (let i = 1; i <= 4; i++) {
      const t = i / 4.4
      const x = x0 + vine.sway * Math.sin(t * Math.PI) * 0.9
      const y = y0 + vine.length * t
      const side = i % 2 === 0 ? 1 : -1
      g.ellipse(x + side * 3, y, 3.4, 2.2).fill(i % 2 ? PALETTE.leaf : PALETTE.leafDark)
    }
  }
  // Terracotta pot: a tapered body under a rim.
  g.moveTo(pot.x - 11, pot.y - 12)
    .lineTo(pot.x + 11, pot.y - 12)
    .lineTo(pot.x + 8, pot.y + 2)
    .quadraticCurveTo(pot.x, pot.y + 5, pot.x - 8, pot.y + 2)
    .closePath()
    .fill(PALETTE.pot)
    .stroke({ width: 1.5, color: shade(PALETTE.pot, 0.4), join: 'round' })
  g.roundRect(pot.x - 13, pot.y - 15, 26, 5, 2).fill(tint(PALETTE.pot, 0.15))
  g.rect(pot.x - 7, pot.y - 9, 3, 9).fill({ color: 0xffffff, alpha: 0.2 })
  for (const leaf of PLANT_LEAVES) {
    const x = pot.x + leaf.x
    const y = pot.y - 12 + leaf.y
    g.ellipse(x, y, leaf.r * 0.62, leaf.r).fill(leaf.dark ? PALETTE.leafDark : PALETTE.leaf)
    g.moveTo(x, y + leaf.r * 0.7)
      .lineTo(x + Math.sin(leaf.angle) * leaf.r * 0.6, y - leaf.r * 0.6)
      .stroke({ width: 1, color: shade(PALETTE.leafDark, 0.2), alpha: 0.6 })
  }
}

/** Leaves of a potted plant: angle from straight up (radians), length and width in pixels. */
const POTTED_LEAVES: { angle: number; length: number; width: number; dark: boolean }[] = [
  { angle: -1.25, length: 30, width: 9, dark: true },
  { angle: 1.25, length: 30, width: 9, dark: true },
  { angle: -0.85, length: 36, width: 10, dark: false },
  { angle: 0.85, length: 36, width: 10, dark: false },
  { angle: -0.4, length: 40, width: 10, dark: true },
  { angle: 0.45, length: 38, width: 10, dark: false },
  { angle: 0.05, length: 44, width: 11, dark: false },
]

/** A big leafy plant in a cream pot, standing in the middle of its tile at height `z`. */
function drawPottedPlant(g: Graphics, z: number): void {
  const base = worldToScreen(0.5, 0.5, z)
  const { rx, ry } = isoCircleRadii(0.2)
  g.ellipse(base.x + 4, base.y + 2, rx * 1.1, ry * 1.1).fill({ color: PALETTE.shadow, alpha: 0.18 })
  const stem = { x: base.x, y: base.y - 26 }
  for (const leaf of POTTED_LEAVES) {
    const tipX = stem.x + Math.sin(leaf.angle) * leaf.length
    const tipY = stem.y - Math.cos(leaf.angle) * leaf.length * 0.9
    const nx = Math.cos(leaf.angle) * leaf.width
    const ny = Math.sin(leaf.angle) * leaf.width
    const mx = (stem.x + tipX) / 2
    const my = (stem.y + tipY) / 2
    const color = leaf.dark ? PALETTE.leafDark : PALETTE.leaf
    g.moveTo(stem.x, stem.y)
      .quadraticCurveTo(mx + nx, my + ny, tipX, tipY)
      .quadraticCurveTo(mx - nx, my - ny, stem.x, stem.y)
      .fill(color)
      .stroke({ width: 1.2, color: edgeOf(color), join: 'round' })
    g.moveTo(stem.x, stem.y)
      .lineTo(mx, my)
      .stroke({ width: 1, color: tint(color, 0.3), alpha: 0.6 })
  }
  // The pot: a tapered cream tub with a rim.
  const top = base.y - 26
  g.moveTo(base.x - rx, top)
    .lineTo(base.x - rx * 0.78, base.y)
    .quadraticCurveTo(base.x, base.y + ry * 0.9, base.x + rx * 0.78, base.y)
    .lineTo(base.x + rx, top)
    .closePath()
    .fill(PALETTE.cream)
    .stroke({ width: 1.5, color: edgeOf(PALETTE.cream), join: 'round' })
  g.rect(base.x + rx * 0.3, top + 2, rx * 0.5, 22).fill({ color: PALETTE.shadow, alpha: 0.08 })
  g.ellipse(base.x, top, rx, ry)
    .fill(shade(PALETTE.cream, 0.08))
    .stroke({ width: 1.5, color: edgeOf(PALETTE.cream) })
  g.ellipse(base.x, top + 1, rx * 0.8, ry * 0.7).fill(0x5a3e2b)
}

/** Height of the front door's glass leaves, in world pixels. */
const DOOR_LEAF_HEIGHT = 64

/**
 * One sliding glass leaf of the front door, filling its tile along the wall line: a teal frame
 * round clear glass, a pull handle at the edge where the leaves meet, and on the west leaf a
 * plaque saying "OPEN" or "CLOSED". See-through, and faded while open (see `gameView`), so it
 * doesn't hide customers walking past just inside.
 */
function drawDoorLeaf(g: Graphics, sign: DoorSign | 'plain'): void {
  const v = 0.5
  const h = DOOR_LEAF_HEIGHT
  const frame = PALETTE.teal
  // The leaf's top edge and the glass, framed.
  g.poly(isoRoundedRect(0.02, v - 0.05, 0.98, v + 0.05, h, 0)).fill(tint(frame, 0.2))
  g.poly(southFace(0.06, 0.94, v + 0.05, 5, h - 5)).fill({ color: 0xcfeef2, alpha: 0.38 })
  g.poly(southFace(0.06, 0.94, v + 0.05, 5, h - 5)).stroke({
    width: 5,
    color: frame,
    join: 'round',
  })
  g.poly(southFace(0.02, 0.98, v + 0.05, 0, h)).stroke({ width: 2, color: EDGE, join: 'round' })
  // A glint across the glass.
  const a = worldToScreen(0.24, v + 0.05, h - 12)
  const b = worldToScreen(0.44, v + 0.05, 14)
  g.moveTo(a.x, a.y)
    .lineTo(b.x, b.y)
    .stroke({ width: 4, color: 0xffffff, alpha: 0.5, cap: 'round' })
  // The handle, at the edge that meets the other leaf.
  const handle = worldToScreen(sign === 'plain' ? 0.14 : 0.86, v + 0.05, 30)
  g.roundRect(handle.x - 2.5, handle.y - 12, 5, 24, 2.5)
    .fill(PALETTE.metal)
    .stroke({ width: 1.5, color: EDGE })
  if (sign === 'plain') return
  const open = sign === 'open'
  g.poly(southFace(0.14, 0.78, v + 0.05, 32, 47))
    .fill(PALETTE.cream)
    .stroke({ width: 1.5, color: EDGE, join: 'round' })
  faceText(
    open ? 'OPEN' : 'CLOSED',
    worldToScreen(0.46, v + 0.05, 39.5),
    'south',
    9,
    open ? PALETTE.money : PALETTE.focusWarning
  )
}
