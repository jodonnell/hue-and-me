import { Graphics } from 'pixi.js'
import { FLOOR_VARIANTS, type DoorSign, type WallRun } from '../artKeys'
import { worldToScreen } from '../iso'
import { eastFace, isoRoundedRect, southFace } from '../isoShapes'
import { PALETTE, shade, tint } from '../palette'
import { ART_HEIGHTS } from '../artHeights'
import { EDGE, block, faceQuad, facePoint, faceText, floorQuad, panel, type WallFace } from './kit'
import { DOOR_LEAF } from '../storeDecor'
import { hash2 } from './materials'

/*
 * The building (see `drawArt.ts`): floor tiles, the back walls, the front ledge, the warehouse
 * doors and the front door's sliding leaves.
 */

export function drawFloor(g: Graphics, kind: string, variant: number): void {
  const employee =
    kind === 'employee' || kind === 'equipment' || kind === 'opening' || kind === 'doorway'
  if (employee) woodFloor(g, variant)
  else stoneFloor(g, variant)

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

/** Boards to a floor tile, running east-west. */
const PLANK_ROWS = 4
/** Share of floor tiles where a board has an end joint (the rest carry the board on). */
const PLANK_JOINTS = 0.4

/**
 * Where board `row` has its end joint in a floor tile of `variant` (0..1 along the tile), or
 * `null` where the board runs straight through. Fixed per variant, and every row has a joint in
 * at least one variant, so boards run one to `FLOOR_VARIANTS` tiles long.
 */
function plankJoint(variant: number, row: number): number | null {
  const forced = variant === (row * 3 + 1) % FLOOR_VARIANTS
  if (!forced && hash2(variant * 13 + 5, row * 7 + 3) >= PLANK_JOINTS) return null
  return 0.12 + 0.76 * hash2(variant * 7 + 1, row * 3 + 2)
}

/** The tone of the board that runs east from the joint in a tile of `variant`. */
function plankTone(variant: number, row: number): number {
  const tones = PALETTE.floorPlanks
  return tones[Math.floor(hash2(variant * 5 + 3, row * 11 + 1) * tones.length) % tones.length]
}

/** The tone of the board coming into a tile of `variant` from the west: from the last joint. */
function incomingTone(variant: number, row: number): number {
  for (let k = 1; k <= FLOOR_VARIANTS; k++) {
    const west = (variant - k + FLOOR_VARIANTS * 2) % FLOOR_VARIANTS
    if (plankJoint(west, row) !== null) return plankTone(west, row)
  }
  return plankTone(variant, row)
}

/**
 * Warm honey-to-chestnut floorboards running east-west, four to a tile, each a slightly different
 * tone with a little grain, running on across tiles with an end joint only now and then (see
 * `plankJoint`). There's no line round the tile, so the floor reads as one.
 */
function woodFloor(g: Graphics, variant: number): void {
  const line = PALETTE.employeeFloorLine
  for (let i = 0; i < PLANK_ROWS; i++) {
    const v0 = i / PLANK_ROWS
    const v1 = (i + 1) / PLANK_ROWS
    const joint = plankJoint(variant, i)
    const incoming = incomingTone(variant, i)
    if (joint === null) {
      g.poly(floorQuad(0, v0, 1, v1)).fill(incoming)
    } else {
      g.poly(floorQuad(0, v0, joint, v1)).fill(incoming)
      g.poly(floorQuad(joint, v0, 1, v1)).fill(plankTone(variant, i))
    }
    // A lit edge along the board's north side, and grain: faint streaks along it.
    g.poly(floorQuad(0, v0, 1, v0 + 0.035)).fill({ color: 0xffffff, alpha: 0.07 })
    for (const [t, color, alpha] of [
      [0.35, 0xffffff, 0.07],
      [0.62, line, 0.14],
      [0.8, line, 0.08],
    ] as const) {
      const s0 = hash2(variant + t, i) * 0.5
      const a = worldToScreen(s0, v0 + (v1 - v0) * t)
      const b = worldToScreen(s0 + 0.45, v0 + (v1 - v0) * t)
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1, color, alpha })
    }
    if (joint !== null) {
      const c = worldToScreen(joint, v0)
      const d = worldToScreen(joint, v1)
      g.moveTo(c.x, c.y).lineTo(d.x, d.y).stroke({ width: 1.2, color: line, alpha: 0.7 })
    }
  }
  for (let i = 0; i <= PLANK_ROWS; i++) {
    const a = worldToScreen(0, i / PLANK_ROWS)
    const b = worldToScreen(1, i / PLANK_ROWS)
    g.moveTo(a.x, a.y).lineTo(b.x, b.y)
  }
  g.stroke({ width: 1.3, color: line, alpha: 0.6 })
}

/** Pale stone tiles, four to a floor tile, each a touch different, with grout and a polish. */
function stoneFloor(g: Graphics, variant: number): void {
  const base = PALETTE.customerFloor
  for (let i = 0; i < 4; i++) {
    const u0 = (i % 2) * 0.5
    const v0 = Math.floor(i / 2) * 0.5
    const tone = hash2(variant * 4 + i, 9)
    g.poly(floorQuad(u0, v0, u0 + 0.5, v0 + 0.5)).fill(
      tone < 0.5 ? shade(base, tone * 0.07) : tint(base, (tone - 0.5) * 0.25)
    )
    g.poly(floorQuad(u0 + 0.04, v0 + 0.04, u0 + 0.26, v0 + 0.26)).fill({
      color: 0xffffff,
      alpha: 0.22,
    })
    // A faint cloud in the stone.
    const p = worldToScreen(
      u0 + 0.15 + 0.2 * hash2(i, variant),
      v0 + 0.15 + 0.2 * hash2(variant, i)
    )
    g.ellipse(p.x, p.y, 9, 3.5).fill({ color: PALETTE.customerFloorLine, alpha: 0.12 })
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
/** Heights on a tall wall's face, in world pixels: skirting, beadboard, cap rail and top trim. */
const SKIRTING_TOP = 6
const WAINSCOT_TOP = 42
const RAIL_TOP = 47
const TRIM = 7
/** Subway tile rows on a tall wall, in pixels, and tiles across one floor tile's width. */
const SUBWAY_ROW = 8
const SUBWAY_ACROSS = 5
/** Beadboard boards across one floor tile's width. */
const BOARDS_ACROSS = 9

/**
 * The inside face of a tall wall, one tile wide: deep green beadboard under a cream cap rail,
 * then cream subway tiles up to a trim. East faces are a touch darker (the light comes from the
 * south-west). Joints are laid out per whole tile, so neighbouring wall tiles join without a seam.
 */
function wallFace(g: Graphics, face: WallFace, at: number, a0: number, a1: number, h: number) {
  const dim = face === 'east' ? 0.06 : 0
  const q = (z0: number, z1: number) => faceQuad(face, at, a0, a1, z0, z1)
  const line = (a: number, z0: number, z1: number) => {
    const p0 = facePoint(face, at, a, z0)
    const p1 = facePoint(face, at, a, z1)
    g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
  }
  const along = (z: number) => {
    const p0 = facePoint(face, at, a0, z)
    const p1 = facePoint(face, at, a1, z)
    g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
  }
  const wainscot = shade(PALETTE.wainscot, dim)
  g.poly(q(0, SKIRTING_TOP)).fill(shade(PALETTE.wainscot, 0.4 + dim))
  g.poly(q(SKIRTING_TOP, WAINSCOT_TOP)).fill(wainscot)
  // Light falls on the upper boards; they darken towards the floor.
  g.poly(q(WAINSCOT_TOP - 12, WAINSCOT_TOP)).fill({ color: 0xffffff, alpha: 0.05 })
  g.poly(q(SKIRTING_TOP, SKIRTING_TOP + 10)).fill({ color: 0x000000, alpha: 0.08 })
  // The cap rail: a lit top edge over a cream moulding.
  g.poly(q(WAINSCOT_TOP, RAIL_TOP)).fill(shade(PALETTE.wallTop, 0.05 + dim))
  g.poly(q(RAIL_TOP - 1.5, RAIL_TOP)).fill(tint(PALETTE.wallTop, 0.5))
  g.poly(q(RAIL_TOP, h - TRIM)).fill(shade(PALETTE.wallTile, dim))
  g.poly(q(h - TRIM, h)).fill(shade(PALETTE.wallTop, 0.08 + dim))
  // Beadboard: a dark groove between each pair of boards, with a lit bead beside it.
  for (let k = 0; k < BOARDS_ACROSS; k++) {
    const a = k / BOARDS_ACROSS
    if (a <= a0 || a >= a1) continue
    line(a, SKIRTING_TOP, WAINSCOT_TOP)
  }
  g.stroke({ width: 1.4, color: shade(PALETTE.wainscot, 0.45), alpha: 0.85 })
  for (let k = 0; k < BOARDS_ACROSS; k++) {
    const a = k / BOARDS_ACROSS + 0.018
    if (a <= a0 || a >= a1) continue
    line(a, SKIRTING_TOP + 1, WAINSCOT_TOP - 1)
  }
  g.stroke({ width: 1, color: tint(PALETTE.wainscot, 0.3), alpha: 0.5 })
  // The skirting's top edge, and the rail's shadow on the boards.
  along(SKIRTING_TOP)
  g.stroke({ width: 1, color: tint(PALETTE.wainscot, 0.25), alpha: 0.6 })
  g.poly(q(WAINSCOT_TOP - 3, WAINSCOT_TOP)).fill({ color: 0x000000, alpha: 0.18 })
  // Subway tiles: rows of bricks, every other row offset by half a brick.
  const grout = shade(PALETTE.wallGrout, dim)
  let row = 0
  for (let z = RAIL_TOP; z < h - TRIM; z += SUBWAY_ROW, row++) {
    along(z)
    const top = Math.min(z + SUBWAY_ROW, h - TRIM)
    const offset = row % 2 === 0 ? 0 : 0.5 / SUBWAY_ACROSS
    for (let k = 0; k <= SUBWAY_ACROSS; k++) {
      const a = k / SUBWAY_ACROSS + offset
      if (a <= a0 || a >= a1) continue
      line(a, z, top)
    }
  }
  g.stroke({ width: 1, color: grout, alpha: 0.9 })
  // A highlight along the top of each tile row (a glazed bevel).
  for (let z = RAIL_TOP + SUBWAY_ROW - 1.5; z < h - TRIM; z += SUBWAY_ROW) along(z)
  g.stroke({ width: 1, color: 0xffffff, alpha: 0.35 })
  // The rail's shadow on the tiles above it.
  along(RAIL_TOP + 1)
  g.stroke({ width: 2, color: EDGE, alpha: 0.18 })
}

/**
 * A tall back wall: thin, standing at the edge of its tile next to the floor (south edge for the
 * north wall, east edge for the west wall), with a pale cap on top. Drawn without an outline so a
 * run of wall tiles reads as one smooth wall.
 */
export function drawBackWall(g: Graphics, run: WallRun): void {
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
export function drawLedge(g: Graphics, h: number): void {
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

export function drawWarehouseDoor(g: Graphics): void {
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
export function drawLowWarehouseDoor(g: Graphics): void {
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

/** Height of the front door's glass leaves, in world pixels. */
const DOOR_LEAF_HEIGHT = DOOR_LEAF.height

/**
 * One sliding glass leaf of the front door, filling its tile along the wall line: a teal frame
 * round clear glass, a pull handle at the edge where the leaves meet, and on the west leaf a
 * plaque saying "OPEN" or "CLOSED". See-through, and faded while open (see `gameView`), so it
 * doesn't hide customers walking past just inside.
 */
export function drawDoorLeaf(g: Graphics, sign: DoorSign | 'plain'): void {
  const v = 0.5
  const h = DOOR_LEAF_HEIGHT
  const frame = PALETTE.teal
  // The leaf's top edge and the glass, framed.
  g.poly(isoRoundedRect(0.02, v - 0.05, 0.98, v + 0.05, h, 0)).fill(tint(frame, 0.2))
  const inset = DOOR_LEAF.glassInset
  const glass = southFace(inset, 1 - inset, v + 0.05, DOOR_LEAF.glassBottom, DOOR_LEAF.glassTop)
  g.poly(glass).fill({ color: 0xcfeef2, alpha: 0.38 })
  g.poly(glass).stroke({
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
  const { plaque } = DOOR_LEAF
  g.poly(southFace(plaque.u0, plaque.u1, v + 0.05, plaque.z0, plaque.z1))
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
