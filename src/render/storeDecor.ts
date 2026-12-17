import { CONFIG, tileAt, type Config, type GameState, type StoreLayout } from '@/src/sim'
import type { ArtKey, DecorFace, DecorKind, DoorSign } from './artKeys'
import type { ObjectPlan } from './scene'

/*
 * Decoration (the Audio spec's "swatch posters, fictional brands, signage and animated doors"),
 * planned from the layout alone so it can be tested without PixiJS: posters and signs hang flat on
 * the inside of the tall back walls (never on the floor, so they can't block anyone or pass for a
 * station), and sliding glass doors close the customer entrance, opening as customers come near.
 * Every brand is made up.
 */

/** Width in tiles of each decoration, along its wall. */
const DECOR_WIDTHS: Readonly<Record<DecorKind, number>> = {
  storeSign: 2,
  swatchPoster: 1,
  brandPoster: 1,
  primerPoster: 1,
  exteriorPoster: 1,
  hangingPlant: 1,
  lamp: 1,
  window: 1,
}

/**
 * Where decorations hang in the starting store (and stay as it grows): `along` is the wall tile's
 * x on the north wall (`face: 'south'`) or y on the west wall (`face: 'east'`). Places over a
 * station's tile are fine (it stands in front); a place that isn't a back wall with floor in
 * front of it is skipped.
 */
export const DECOR_PLACES: readonly { kind: DecorKind; face: DecorFace; along: number }[] = [
  { kind: 'swatchPoster', face: 'south', along: 6 },
  { kind: 'storeSign', face: 'south', along: 10 },
  { kind: 'exteriorPoster', face: 'east', along: 2 },
  { kind: 'brandPoster', face: 'east', along: 6 },
  { kind: 'primerPoster', face: 'east', along: 4 },
  { kind: 'swatchPoster', face: 'east', along: 11 },
  { kind: 'hangingPlant', face: 'south', along: 8 },
  { kind: 'hangingPlant', face: 'east', along: 7 },
  { kind: 'window', face: 'east', along: 10 },
]

/**
 * A window in a back wall (rendering only): the glass inside its frame, in tiles along the wall
 * tile and pixels up, and the half-thickness of its cross bars (tiles across, pixels up). Shared
 * by its art and the sunlight through its four panes.
 */
export const WINDOW = {
  a0: 0.12,
  a1: 0.88,
  z0: 58,
  z1: 128,
  bar: { a: 0.025, z: 2.5 },
} as const

/**
 * Wall lamps hang on every back wall tile `along % LAMP_SPACING === LAMP_PHASE` (high on the wall,
 * above any poster), so a grown store gets lamps along its new walls too; not where the sign or a
 * plant hangs (they reach up into the lamp's place), nor (8.2) over the base station's tanks or a
 * mixer's canisters (`TALL_MACHINES`).
 */
export const LAMP_SPACING = 3
const LAMP_PHASE = 2

/** Decoration timings (rendering only). */
export const DOOR_CONFIG = {
  /** A customer in line with the doorway and within this many tiles of it opens the doors. */
  openReach: 1.6,
  /** Time the doors take to slide fully open or shut, in ms. */
  slideMs: 260,
  /**
   * How much the leaves fade once fully open (0..1), so in the wall they never hide the legs of
   * customers walking past just inside.
   */
  openFade: 0.7,
} as const

/**
 * The front door's glass leaves, shared by their art and the sunlight through them (rendering
 * only): height in world pixels, the glass inside the frame (tiles in from each side, pixels from
 * the bottom and top), and the open/closed plaque on the west leaf (tiles along it, pixels up).
 */
export const DOOR_LEAF = {
  /** Where the glass stands across the entrance tile (fraction of the tile, south of its middle). */
  line: 0.55,
  height: 64,
  glassInset: 0.06,
  glassBottom: 5,
  glassTop: 59,
  plaque: { u0: 0.14, u1: 0.78, z0: 32, z1: 47 },
} as const

/** Thickness (tiles) of a wall decoration's footprint, just inside the wall's face. */
const DECOR_DEPTH = 0.001

/** The sprite key of a wall decoration. */
function decorKey(kind: DecorKind, face: DecorFace): ArtKey {
  return `decor/${kind}/${face}`
}

/**
 * The decorations to draw for `layout`: flat on the inside of the north wall (row 0) or the west
 * wall (column 0), only where every tile they cover is wall with floor in front of it. Their
 * footprints are a sliver on that floor against the wall, so they sort behind anyone there.
 */
export function planDecor(layout: StoreLayout): ObjectPlan[] {
  const plans: ObjectPlan[] = []
  for (const place of DECOR_PLACES) {
    const width = DECOR_WIDTHS[place.kind]
    if (!fitsOnBackWall(layout, place.face, place.along, width)) continue
    plans.push({
      id: `decor-${place.face}-${place.along}`,
      key: decorKey(place.kind, place.face),
      footprint: decorFootprint(place.face, place.along, width),
    })
  }
  return plans
}

/** The windows in `layout`: which wall each is on and the tile along it. */
export function planWindows(layout: StoreLayout): { face: DecorFace; along: number }[] {
  return DECOR_PLACES.filter(
    (place) =>
      place.kind === 'window' &&
      fitsOnBackWall(layout, place.face, place.along, DECOR_WIDTHS.window)
  ).map(({ face, along }) => ({ face, along }))
}

/** A wall lamp: its plan, and the wall it hangs on and the tile along it. */
export interface LampPlan extends ObjectPlan {
  face: DecorFace
  along: number
}

/** The wall lamps for `layout` (see `LAMP_SPACING`), on the north wall first, then the west. */
export function planLamps(layout: StoreLayout): LampPlan[] {
  const lamps: LampPlan[] = []
  const runs: [DecorFace, number][] = [
    ['south', layout.width],
    ['east', layout.height],
  ]
  for (const [face, length] of runs) {
    for (let along = LAMP_PHASE; along < length; along += LAMP_SPACING) {
      if (!fitsOnBackWall(layout, face, along, 1) || underTallDecor(face, along)) continue
      if (overTallMachine(layout, face, along)) continue
      lamps.push({
        id: `lamp-${face}-${along}`,
        key: decorKey('lamp', face),
        footprint: decorFootprint(face, along, 1),
        face,
        along,
      })
    }
  }
  return lamps
}

/**
 * Machines whose containers stand tall against the back wall, up where a lamp hangs (8.2: the
 * base station's tanks; the mixer's canisters): a lamp there would hide their levels.
 */
const TALL_MACHINES: ReadonlySet<string> = new Set(['baseStation', 'mixer'])

/** Whether a tall machine (`TALL_MACHINES`) stands against this back wall tile. */
function overTallMachine(layout: StoreLayout, face: DecorFace, along: number): boolean {
  return layout.stations.some((s) =>
    !TALL_MACHINES.has(s.type)
      ? false
      : face === 'south'
        ? s.y === 1 && along >= s.x && along < s.x + s.width
        : s.x === 1 && along >= s.y && along < s.y + s.height
  )
}

/** Decorations that reach up to where a lamp would hang. */
const TALL_DECOR: ReadonlySet<DecorKind> = new Set(['storeSign', 'hangingPlant', 'window'])

/** Whether a tall decoration (`TALL_DECOR`) hangs on this wall tile. */
function underTallDecor(face: DecorFace, along: number): boolean {
  return DECOR_PLACES.some(
    (place) =>
      place.face === face &&
      TALL_DECOR.has(place.kind) &&
      along >= place.along &&
      along < place.along + DECOR_WIDTHS[place.kind]
  )
}

/**
 * Where the wall clock hangs (characters 1.6): first choice on the west wall over the customers'
 * side, between a lamp and the window, where no machine ever stands. (Faces are the way a thing on
 * the wall looks out, as in `DECOR_PLACES`: `east` is on the west wall, `south` on the north wall.)
 */
const CLOCK_PLACE = { face: 'east', along: 9 } as const

/** The wall clock's place: a back wall tile it hangs in the middle of, with its face. */
export interface WallClockPlan {
  face: DecorFace
  along: number
}

/**
 * Where the wall clock hangs in `layout`: on a back wall tile with floor in front, where no
 * decoration or lamp hangs and no station stands against the wall to hide it (`CLOCK_PLACE` if it's
 * free, else the first free tile along the west wall, then the north). `null` if none is free.
 */
export function planWallClock(layout: StoreLayout): WallClockPlan | null {
  const lamps = planLamps(layout)
  const free = (face: DecorFace, along: number) =>
    fitsOnBackWall(layout, face, along, 1) &&
    !DECOR_PLACES.some(
      (place) =>
        place.face === face &&
        along >= place.along &&
        along < place.along + DECOR_WIDTHS[place.kind]
    ) &&
    !lamps.some((lamp) => lamp.face === face && lamp.along === along) &&
    !layout.stations.some((s) =>
      face === 'south'
        ? s.y === 1 && along >= s.x && along < s.x + s.width
        : s.x === 1 && along >= s.y && along < s.y + s.height
    )
  if (free(CLOCK_PLACE.face, CLOCK_PLACE.along)) return { ...CLOCK_PLACE }
  const runs: [DecorFace, number][] = [
    ['east', layout.height],
    ['south', layout.width],
  ]
  for (const [face, length] of runs) {
    for (let along = 1; along < length; along++) if (free(face, along)) return { face, along }
  }
  return null
}

/** Whether every tile a decoration covers is back wall with floor in front of it. */
function fitsOnBackWall(
  layout: StoreLayout,
  face: DecorFace,
  start: number,
  width: number
): boolean {
  if (start < 1) return false
  for (let i = 0; i < width; i++) {
    const along = start + i
    const [wx, wy, fx, fy] = face === 'south' ? [along, 0, along, 1] : [0, along, 1, along]
    if (tileAt(layout, wx, wy)?.kind !== 'wall' || tileAt(layout, fx, fy)?.kind !== 'floor') {
      return false
    }
  }
  return true
}

/** A decoration's footprint: a sliver on the floor against its wall, so it sorts behind anyone. */
function decorFootprint(face: DecorFace, along: number, width: number) {
  return face === 'south'
    ? { minX: along, minY: 1, maxX: along + width, maxY: 1 + DECOR_DEPTH }
    : { minX: 1, minY: along, maxX: 1 + DECOR_DEPTH, maxY: along + width }
}

/** A doorway: a run of entrance tiles along a row, closed by two sliding leaves. */
export interface Doorway {
  /** First entrance tile's x, and how many tiles wide. */
  x: number
  y: number
  width: number
}

/** The doorways in `layout`: each run of entrance tiles along a row. */
export function entranceDoorways(layout: StoreLayout): Doorway[] {
  const doors: Doorway[] = []
  for (let y = 0; y < layout.height; y++) {
    let start = -1
    for (let x = 0; x <= layout.width; x++) {
      const entrance = x < layout.width && tileAt(layout, x, y)?.kind === 'entrance'
      if (entrance && start < 0) start = x
      if (!entrance && start >= 0) {
        doors.push({ x: start, y, width: x - start })
        start = -1
      }
    }
  }
  return doors
}

/** Whether a doorway should be open: a customer is close to it, coming in or going out. */
export function doorWanted(
  state: Pick<GameState, 'customers'>,
  door: Doorway,
  config: Config = CONFIG
): boolean {
  const reach = DOOR_CONFIG.openReach
  for (const customer of state.customers) {
    const x = customer.x / config.positionScale
    const y = customer.y / config.positionScale
    if (x < door.x - 0.5 || x > door.x + door.width + 0.5) continue
    if (Math.abs(y - (door.y + 0.5)) <= reach) return true
  }
  return false
}

/**
 * Whether a customer is in the doorway itself (on its entrance tiles, or just outside where they
 * appear): the doors are then open at once, never sliding open through them.
 */
export function customerInDoorway(
  state: Pick<GameState, 'customers'>,
  door: Doorway,
  config: Config = CONFIG
): boolean {
  for (const customer of state.customers) {
    const x = customer.x / config.positionScale
    const y = customer.y / config.positionScale
    if (x >= door.x && x <= door.x + door.width && y >= door.y) return true
  }
  return false
}

/** How see-through the leaves are at `openness` (0 shut .. 1 open): 1 shut, fading open. */
export function doorAlpha(openness: number): number {
  return 1 - DOOR_CONFIG.openFade * Math.min(1, Math.max(0, openness))
}

/** What the front door's sign says: open only while the store is open to customers. */
export function doorSign(state: Pick<GameState, 'day'>): DoorSign {
  return state.day.phase === 'open' ? 'open' : 'closed'
}

/**
 * How open (0 shut .. 1 open) the doors are after `deltaMs` more, sliding towards `wanted` over
 * `DOOR_CONFIG.slideMs`; with reduced motion they jump.
 */
export function slideDoor(openness: number, wanted: boolean, deltaMs: number, still: boolean) {
  const target = wanted ? 1 : 0
  if (still) return target
  const step = Math.max(0, deltaMs) / DOOR_CONFIG.slideMs
  return wanted ? Math.min(target, openness + step) : Math.max(target, openness - step)
}
