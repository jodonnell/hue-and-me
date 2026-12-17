import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Euler,
  type Material,
} from 'three'
import type { CustomerMood } from '@/src/sim'
import { ART_HEIGHTS } from '../artHeights'
import { CUSTOMER_LOOKS, LOOKS, type CharacterLook } from '../looks'
import { RIG_CONFIG, stepBlend } from '../characterRig'
import { DAB_EDGE, dabEdgeColor } from '../lidDab'
import { PALETTE, mix, shade } from '../palette'
import type { WorldSpot } from '../scene'
import {
  BODY,
  CARRY,
  GAITS,
  HAND_ON_HANDLE,
  atRest,
  cansInHands,
  createActor,
  fromBody,
  glanceAt,
  handOf,
  holdByHandles,
  holdOrReach,
  mixStances,
  newReachPlan,
  planReach,
  reachShare,
  stepGait,
  type ActingInput,
  type Face,
  type Gait,
  type GaitLook,
  type Place,
  type Side,
} from './acting'
import type { Crowd, CrowdLook } from './batching'
import { Builder, type Look } from './builder'
import { CAN_R, dabShape } from './cans'
import {
  DOG_COATS,
  HAIRS,
  HATS,
  PLAIN,
  TOPS,
  type Dress,
  type Hair,
  type Hat,
  type Top,
} from './outfits'
import { MOOD_FACES, MOODS, STROKE, type FacePoint } from './faces'
import { blinking, headLag, stepStretch } from './liveliness'
import { PASSERS, type PasserLook } from './passersBy'
import type { Materials } from './materials'
import { OVER_BEAMS, trueColor } from './paint'
import { rise, turnTowards } from './space'
import {
  DOG,
  COAT_REACH,
  HEAD,
  UMBRELLA,
  buildDogBody,
  buildDogLeg,
  buildDogTail,
  buildHair,
  buildHairUnderHat,
  buildHat,
  buildScarf,
  buildSleeve,
  buildSunglasses,
  buildTop,
  buildOpenUmbrella,
  buildUmbrella,
  onFace,
  OPEN_UMBRELLA,
} from './wear'
import { firstCanHand, UMBRELLA_HAND } from './customerActs'
import { toOwn } from './work'

/*
 * The players and customers in 3D: big-headed people (colours in `looks.ts`, stride in
 * `characterRig.ts`) who turn to face any of the eight ways they walk. Each is a few jointed parts,
 * posed every frame: the walk and the breathing here, over the pose they're in (`acting.ts`).
 */

/** Sizes in tiles across and world pixels up. */
const SIZE = {
  hip: { x: 0.095, z: 27 },
  shoulder: BODY.shoulder,
  neck: 62,
  head: HEAD,
} as const

interface Person {
  shirt: number
  trousers: number
  skin: number
  hair: number
  /** Hair built into the head (the staff's): a customer's is worn over it, as they choose. */
  style: 'short' | 'bun' | 'bald'
  apron: number | null
  stains: readonly number[]
  /**
   * Whether the mouth is part of the head: the staff's always smiles. A customer's comes and goes
   * with their mood, with their brows (`MOOD_FACES`).
   */
  mouth: boolean
  /** Arms without hands (a passer-by's, whose hands are tinted apart from their sleeves). */
  handless?: boolean
}

const staff = (look: CharacterLook): Person => {
  const { apron, skin, hair, bun } = LOOKS[look]
  const stains =
    look === 'teal'
      ? [PALETTE.pigments[2], PALETTE.pigments[0], PALETTE.whitePaint]
      : [PALETTE.pigments[1], PALETTE.pigments[3], PALETTE.whitePaint]
  const style = bun ? 'bun' : 'short'
  return {
    shirt: PALETTE.shirt,
    trousers: PALETTE.trousers,
    skin,
    hair,
    style,
    apron,
    stains,
    mouth: true,
  }
}

const customer = (index: number): Person => ({
  ...CUSTOMER_LOOKS[Math.abs(Math.trunc(index)) % CUSTOMER_LOOKS.length],
  style: 'bald',
  apron: null,
  stains: [],
  mouth: false,
})

type PartName = 'torso' | 'head' | 'lids' | 'leg' | 'arm'
type PartShapes = Record<PartName, BufferGeometry>

/** The body's outline, hem to collar: [radius, height]. `out` swells it, for the apron. */
const bodyOutline = (out: number) =>
  [
    [0, 20],
    [0.15, 20],
    [0.19, 22.5],
    [0.205, 30],
    [0.205, 42],
    [0.185, 53],
    [0.13, 61],
    [0.07, 65],
    [0, 66],
  ].map(([r, z]) => [r > 0 ? r + out : 0, z] as const)

function buildTorso(b: Builder, p: Person): void {
  b.lathe(0, 0, bodyOutline(0), { color: p.shirt })
  if (p.apron === null) {
    // A collar and a row of buttons, so a plain shirt reads as one.
    b.ring(0, 0, 62, 0.1, 0.022, { color: shade(p.shirt, 0.22) })
    for (const z of [32, 41, 50]) {
      const z0 = z > 48 ? 0.185 : 0.205
      b.ball(0, z0, z, 0.013, { color: shade(p.shirt, 0.4) })
    }
    return
  }
  const cloth: Look = { color: p.apron }
  const front = bodyOutline(0.012)
  b.lathe(0, 0, front.slice(1, 5), cloth, { from: -1.25, sweep: 2.5 })
  b.lathe(0, 0, front.slice(4, 6), cloth, { from: -0.75, sweep: 1.5 })
  // The belt round the waist, tied behind, and the straps over the shoulders.
  b.ring(0, 0, 39, 0.212, 0.014, cloth)
  for (const side of [-1, 1]) {
    b.ball(side * 0.045, -0.225, 39, 0.042, cloth, 0.7)
    b.rod([side * 0.1, 0.165, 53], [side * 0.085, 0, 66], 0.016, cloth)
    b.rod([side * 0.085, 0, 66], [-side * 0.1, -0.2, 41], 0.016, cloth)
  }
  b.box(
    { u0: -0.075, u1: 0.075, v0: 0.19, v1: 0.226, z0: 29, h: 8 },
    {
      color: shade(p.apron, 0.2),
    }
  )
  p.stains.forEach((color, i) => {
    const a = [-0.6, 0.55, 0.28][i]
    const z = [44, 27, 47][i]
    b.ball(Math.sin(a) * 0.208, Math.cos(a) * 0.208, z, [0.03, 0.024, 0.016][i], { color })
  })
}

/** Eyelids, shown for a blink: the eyes' shape in skin, with a lash line. */
function buildLids(b: Builder, p: Person): void {
  for (const side of [-1, 1]) {
    const [u, v, z] = onFace(side * 0.3, -0.05, -0.01)
    b.at(new SphereGeometry(0.042, 12, 10).scale(0.95, 1.3, 0.8), u, v, z, { color: p.skin })
    const [lu, lv, lz] = onFace(side * 0.3, -0.08, 0.022)
    b.ball(lu, lv, lz, 0.026, { color: shade(p.skin, 0.65) }, 0.25)
  }
}

function buildHead(b: Builder, p: Person): void {
  const { r, z } = SIZE.head
  const skin: Look = { color: p.skin }
  b.ball(0, 0, z, r, skin, 0.96)
  // The face looks along +z (south).
  for (const side of [-1, 1]) {
    const [eu, ev, ez] = onFace(side * 0.3, -0.05, -0.014)
    b.at(new SphereGeometry(0.036, 12, 10).scale(0.85, 1.3, 0.7), eu, ev, ez, {
      color: PALETTE.ink,
      finish: 'gloss',
    })
    const [gu, gv, gz] = onFace(side * 0.3 + 0.03, 0.02, 0.012)
    b.ball(gu, gv, gz, 0.009, { color: 0xffffff, finish: 'glow' })
    const [cu, cv, cz] = onFace(side * 0.58, -0.3, -0.026)
    b.ball(cu, cv, cz, 0.05, { color: mixCheek(p.skin) }, 0.7)
    const [hu, hv, hz] = [side * r * 0.98, 0.01, z - 2]
    b.ball(hu, hv, hz, 0.05, { color: shade(p.skin, 0.08) })
  }
  if (p.mouth) {
    const [mu, mv, mz] = onFace(0, -0.27, -0.004)
    const smile = new TorusGeometry(0.045, 0.009, 6, 14, Math.PI * 0.8)
    b.at(smile.rotateZ(Math.PI * 1.1).rotateX(0.25), mu, mv, mz, { color: mouthOf(p.skin) })
  }
  // The staff's hair; a customer's is worn over the head (`wear.ts`).
  if (p.style !== 'bald') buildHair(b, p.style, p.hair)
}

/**
 * A mouth's colour: a darker shade of the skin, as lips are, warmed towards a lip red, so it never reads
 * as a moustache (on darker skin a plain shade of it is as dark as the hair).
 */
const mouthOf = (skin: number) => mix(shade(skin, 0.45), LIP, 0.45)
const LIP = 0xa8323c

/** A stroke on the face, sitting a little proud. */
function buildStroke(
  b: Builder,
  points: readonly FacePoint[],
  r: number,
  look: Look,
  mirror = false
): void {
  const k = mirror ? -1 : 1
  for (let i = 1; i < points.length; i++) {
    const [t0, u0] = points[i - 1]
    const [t1, u1] = points[i]
    b.rod(onFace(t0 * k, u0, r * 0.3), onFace(t1 * k, u1, r * 0.3), r, look)
  }
}

/** The same for every look: brows in the badges' ink, and a white mouth, which each is tinted. */
interface MoodShapes {
  brows: BufferGeometry
  mouth: BufferGeometry
}

function buildMoodShapes(mood: CustomerMood): MoodShapes {
  const { mouth, brow } = MOOD_FACES[mood]
  const ink: Look = { color: PALETTE.ink }
  const b = new Builder()
  buildStroke(b, brow, STROKE.brow, ink)
  buildStroke(b, brow, STROKE.brow, ink, true)
  const brows = b.merged()
  buildStroke(b, mouth, STROKE.mouth, { color: 0xffffff })
  return { brows, mouth: b.merged() }
}

/**
 * How many customers of one look, or in one mood, the crowd has room for from the start
 * (`Crowd.reserve`): any more and it grows, which is a hitch. A busy day has fewer than half this in
 * the store, all looks together.
 */
export const CUSTOMER_ROOM = 32

/** The same for cans carried out of the store at once: a few customers just served, with four each. */
export const CARRIED_ROOM = 24

const mixCheek = (skin: number) => {
  const blend = (shift: number, to: number) =>
    Math.round(((skin >> shift) & 0xff) * 0.6 + to * 0.4) << shift
  return blend(16, 0xf0) | blend(8, 0x78) | blend(0, 0x70)
}

/** A leg hanging from its hip at the origin, with a shoe. */
function buildLeg(b: Builder, p: Person): void {
  const down = -SIZE.hip.z
  b.rod([0, 0, -3], [0, 0, down + 8], 0.066, { color: p.trousers })
  b.box(
    { u0: -0.07, u1: 0.07, v0: -0.075, v1: 0.125, z0: down, h: 8, r: 0.05 },
    {
      color: PALETTE.ink,
      finish: 'satin',
    }
  )
}

/** An arm hanging from its shoulder at the origin: a sleeve and a hand. */
function buildArm(b: Builder, p: Person): void {
  const hand = -BODY.armPx
  b.rod([0, 0, 0], [0, 0, hand + 6], 0.06, { color: p.shirt })
  if (!p.handless) b.ball(0, 0, hand, 0.066, { color: p.skin })
}

/**
 * A passer-by (7.4) is built in white, every part tinted with their own colours by the crowd, so the
 * same few figures can be anyone: no brows or mouth (no mood), and their hands apart from their arms.
 */
const PASSER_PERSON: Person = {
  shirt: 0xffffff,
  trousers: 0xffffff,
  skin: 0xffffff,
  hair: 0xffffff,
  style: 'bald',
  apron: null,
  stains: [],
  mouth: false,
  handless: true,
}

/** How high a carried can's handle rises over its rim (world pixels, before `CARRY.scale`). */
const HANDLE_UP = 12
const CAN_H = ART_HEIGHTS.can

/**
 * A sealed can carried by its handle (3.4): the store's can, plainer, its wire handle up over the lid
 * where the hand holds it. The dab of its paint goes on the lid separately, in its own colour.
 */
function buildCarriedCan(b: Builder): void {
  const steel: Look = { color: PALETTE.canLid }
  b.tube({ u: 0, v: 0, r: CAN_R, h: CAN_H }, { color: PALETTE.can })
  b.tube({ u: 0, v: 0, r: CAN_R + 0.003, z0: 7, h: 15, open: true }, { color: PALETTE.teal })
  b.ring(0, 0, 1, CAN_R, 0.009, steel)
  b.ring(0, 0, CAN_H, CAN_R - 0.008, 0.014, steel)
  b.tube({ u: 0, v: 0, r: CAN_R - 0.012, z0: CAN_H - 1, h: 2.5 }, steel)
  // The handle, from either side of the rim up over the middle of the lid.
  const top = CAN_H + HANDLE_UP
  b.rod([-CAN_R - 0.008, 0, CAN_H - 4], [-CAN_R * 0.7, 0, top - 2], 0.007, steel)
  b.rod([-CAN_R * 0.7, 0, top - 2], [0, 0, top], 0.007, steel)
  b.rod([0, 0, top], [CAN_R * 0.7, 0, top - 2], 0.007, steel)
  b.rod([CAN_R * 0.7, 0, top - 2], [CAN_R + 0.008, 0, CAN_H - 4], 0.007, steel)
}

/** With the pose they're in, and what else acting goes by. */
export interface FigureInput extends ActingInput {
  x: number
  y: number
  /** The way to face (`headingOf`). */
  heading: number
  carrying: boolean
  opacity: number
  timeMs: number
  /** A face to wear in place of the pose's own. */
  face?: Face | null
  /** A customer's mood, which their mouth and brows show (happy if not given). */
  mood?: CustomerMood | null
  /**
   * What they've just picked up or put down, where, and how long ago (`gestures.ts`): the hands
   * follow through from there. Not while they walk, hold a tool or nothing may move.
   */
  reach?: { spot: WorldSpot; elapsedMs: number } | null
  /** How they walk (a plain stroll if not given). */
  gait?: Gait | null
  /**
   * The colours of the paint they carry out by the handles (a customer served: 3.4), the first in the
   * hand nearer the camera; none if not given.
   */
  carry?: readonly number[] | null
  /** Something to turn the head to, over the pose (3.6), or none: the head turns back. */
  lookAt?: WorldSpot | null
}

export interface Figure {
  group: Group
  /** Where a carried can or supply goes: its base. */
  hold: Group
  /**
   * Where a tool is held, in the hand (`Stance.holding`), with its handle along x: what goes in it
   * is up to whoever gives it (`hammer.ts`).
   */
  grip: Group
  /** Whether a hand holds a tool now. */
  holding(): boolean
  update(input: FigureInput): void
  /** The way it faces now (turning), and how high it's raised by its step (world pixels). */
  heading(): number
  bob(): number
  /**
   * How far the top of their head is above where the usual figure's would be (world pixels): their
   * step, and their height (`Build`), which a badge over them goes by.
   */
  lift(): number
  /** Where a carried thing's foot is now, in their own space (tiles, from their feet), step and all. */
  held(): Readonly<Place>
  /** How many cans hang from each hand now (`FigureInput.carry`). */
  cansHeld(): Readonly<{ left: number; right: number }>
  destroy(): void
}

/** Where a dog is and what it's doing (`dogWalk.ts`), and how it's drawn this frame. */
export interface DogInput {
  x: number
  y: number
  heading: number
  /** How far it went since the last frame (tiles): its legs trot by it. */
  moved: number
  /** How far it's sat down, 0..1. */
  sit: number
  /** How far its tail is swung to one side (radians, `tailWag`). */
  wag: number
  opacity: number
  deltaMs: number
  still: boolean
}

/** A customer's dog (5.4). */
export interface DogFigure {
  group: Group
  update(input: DogInput): void
  destroy(): void
}

/** Where a passer-by is (7.4), and how they're drawn this frame. */
export interface PasserInput {
  x: number
  y: number
  heading: number
  /** How far they went since the last frame (tiles): their legs step by it. */
  moved: number
  deltaMs: number
}

/**
 * A passer-by (7.4), made with everything they might wear, which `dress` shows or hides and colours:
 * one figure is anyone walking past, so none is made in play.
 */
export interface PasserFigure {
  group: Group
  dress(look: PasserLook): void
  update(input: PasserInput): void
  destroy(): void
}

/** Something drawn while the store loads, then thrown away (`Figures.spares`). */
export interface Spare {
  group: Group
  destroy(): void
}

export interface Figures {
  player(look: CharacterLook): Figure
  /** A customer of look `look`, built and dressed as `dress` says (the usual figure if not given). */
  customer(look: number, dress?: Dress | null): Figure
  /** A dog with a coat of colour `coat`. */
  dog(coat: number): DogFigure
  /** A passer-by, dressed by `PasserFigure.dress`: at most `PASSERS.most` of them. */
  passerBy(): PasserFigure
  /**
   * One customer of each look, between them showing every mood's face and wearing everything there
   * is, all with their eyes shut and carrying paint, a dog, and one more of each fading, for the
   * store to draw too small to see while it loads (and then destroy): everything a customer shows,
   * coming in and going out too, is then made and drawn before play.
   */
  spares(): Spare[]
  destroy(): void
}

/** How many dogs the crowd has room for from the start: about one customer in eleven has one. */
export const DOG_ROOM = 8

/**
 * What a spare customer wears (`Figures.spares`): between them, every piece there is, every hair
 * with a hat and without.
 */
function spareDress(i: number): Dress {
  return {
    build: PLAIN.build,
    outfit: {
      hair: HAIRS[i % HAIRS.length],
      hat: i < HAIRS.length ? HATS[i % HATS.length] : null,
      hatColor: 0xffffff,
      top: TOPS[i % TOPS.length],
      topColor: 0xffffff,
      scarf: 0xffffff,
      umbrella: 0xffffff,
      sunglasses: true,
    },
    dog: null,
  }
}

/** The shapes customers wear and their dogs are made of (`wear.ts`), each made once. */
interface WearShapes {
  hair: Record<Exclude<Hair, 'bald'>, BufferGeometry>
  /** What shows of hair under a hat (`buildHairUnderHat`). */
  underHat: Record<'bob' | 'ponytail', BufferGeometry>
  hat: Record<Hat, BufferGeometry>
  top: Record<Top, BufferGeometry>
  sleeve: BufferGeometry
  scarf: BufferGeometry
  sunglasses: BufferGeometry
  umbrella: BufferGeometry
  dogBody: BufferGeometry
  dogLeg: BufferGeometry
  dogTail: BufferGeometry
}

const shapeOf = (build: (b: Builder) => void): BufferGeometry => {
  const b = new Builder()
  build(b)
  return b.merged()
}

function buildWear(): WearShapes {
  const each = <K extends string>(keys: readonly K[], build: (b: Builder, key: K) => void) =>
    Object.fromEntries(keys.map((key) => [key, shapeOf((b) => build(b, key))])) as Record<
      K,
      BufferGeometry
    >
  return {
    hair: each(
      HAIRS.filter((hair): hair is Exclude<Hair, 'bald'> => hair !== 'bald'),
      buildHair
    ),
    underHat: each(['bob', 'ponytail'] as const, buildHairUnderHat),
    hat: each(HATS, buildHat),
    top: each(TOPS, buildTop),
    sleeve: shapeOf(buildSleeve),
    scarf: shapeOf(buildScarf),
    sunglasses: shapeOf(buildSunglasses),
    umbrella: shapeOf(buildUmbrella),
    dogBody: shapeOf(buildDogBody),
    dogLeg: shapeOf(buildDogLeg),
    dogTail: shapeOf(buildDogTail),
  }
}

/** How far a hanging umbrella is from the hand, away from the body (tiles), and with cans in it. */
const UMBRELLA_OUT = { free: 0.06, byCans: 0.15 } as const
/**
 * The least a hanging umbrella's middle is from the body's (tiles): past the widest coat and the
 * umbrella's own thickness, with room for the body leaning and widening as it squashes.
 */
const UMBRELLA_CLEAR = COAT_REACH + UMBRELLA.r + 0.03
/** Sunglasses cast no shadow: it would darken the face. */
const GLASSES: CrowdLook = { shadow: false }

/**
 * How much bigger a dog is drawn than `DOG`'s sizes, so it reads at play zoom; its stride (tiles), and
 * how far its hips drop and its front rises as it sits (as built).
 */
const DOG_SIZE = 1.18
const DOG_STRIDE = 0.24 * DOG_SIZE
const DOG_SIT = { drop: 6, pitch: 0.5, fold: 1.3 } as const

/** How a spare customer stands (`Figures.spares`). */
const SPARE: FigureInput = {
  x: 0,
  y: 0,
  heading: 0,
  pose: 'rest',
  moving: false,
  carrying: false,
  opacity: 1,
  deltaMs: 0,
  timeMs: 0,
  still: true,
}

/** A part of someone, how the crowd draws it, and its see-through copy when they fade. */
interface Part {
  look: CrowdLook
  base: Material
  faded: MeshStandardMaterial | null
}

/** A can hanging from a hand, and the tints of its dab. */
interface CarriedCan {
  group: Group
  dabTint: Color
  edgeTint: Color
}

const SIDES = ['left', 'right'] as const

/**
 * A see-through copy of `material`, which draws the same way (`trueColor`'s change too). Made through
 * `Figures`' own store of them, never thrown away mid-play: three.js frees a shader once nothing uses
 * it, and the next to fade would build it again, holding the game up.
 */
function seeThroughCopy(material: MeshStandardMaterial): MeshStandardMaterial {
  const copy = material.clone()
  copy.onBeforeCompile = material.onBeforeCompile
  copy.customProgramCacheKey = material.customProgramCacheKey
  copy.transparent = true
  return copy
}

/** How a spare dog stands: sat, wagging. */
const SPARE_DOG: DogInput = {
  x: 0,
  y: 0,
  heading: 0,
  moved: 0,
  sit: 1,
  wag: 0.5,
  opacity: 1,
  deltaMs: 0,
  still: true,
}

/** What spare customers carry: a full load. */
const SPARE_PAINT: readonly number[] = PALETTE.pigments.slice(0, CARRY.most)

/**
 * How far a passer-by goes in one stride (a step with each foot, tiles): as far as their legs swing,
 * so their feet don't slide.
 */
const PASSER_STRIDE = 0.78

/** From a hip to the sole of its foot, in tiles. */
const LEG = rise(SIZE.hip.z)

/** How quickly a head turns to someone, and back (two thirds of the way, ms). */
const NOTICE_MS = 200

const toHand = new Vector3()

/** Turned to face ahead first, then raised (`Euler` order). */
const GRIP_ORDER: Euler['order'] = 'YZX'

export function createFigures(materials: Materials, crowd: Crowd): Figures {
  const shapes = new Map<string, PartShapes>()
  // Every customer's every mood, made while the store loads, and swapped as moods change.
  const moodFaces = Object.fromEntries(
    MOODS.map((mood) => [mood, buildMoodShapes(mood)])
  ) as Record<CustomerMood, MoodShapes>
  /** How many people there have been, so each blinks in their own time. */
  let made = 0
  // One matte skin for everyone: solid people share it, fading ones get a see-through copy.
  const solid = materials.get('matte') as MeshStandardMaterial
  /** How faces go in the crowd: no shadow, and each mouth tinted. */
  const BROWS: CrowdLook = { shadow: false }
  const mouthLook = (tint: Color): CrowdLook => ({ shadow: false, tint })
  // Every mood's face drawn by the crowd from the start, with room for a full store.
  for (const { brows, mouth } of Object.values(moodFaces)) {
    crowd.reserve(new Mesh(brows, solid), BROWS, CUSTOMER_ROOM)
    crowd.reserve(new Mesh(mouth, solid), mouthLook(new Color()), CUSTOMER_ROOM)
  }
  // The paint customers carry out, made now too: a can, and the dab on its lid in its true colour, as
  // the store's are (`cans.ts`).
  const canShape = (() => {
    const b = new Builder()
    buildCarriedCan(b)
    return b.merged()
  })()
  const dabShapes = { dab: dabShape(0, 0.013), edge: dabShape(DAB_EDGE, 0.011) }
  const dabPaint = trueColor(new MeshStandardMaterial({ roughness: 0.75, transparent: true }))
  const dabLook = (tint: Color): CrowdLook => ({ shadow: false, tint })
  /** See-through copies no one is using now, by what they're copies of (`seeThroughCopy`). */
  const unused = new Map<Material, MeshStandardMaterial[]>()
  const fadedOf = (base: MeshStandardMaterial) => unused.get(base)?.pop() ?? seeThroughCopy(base)
  const done = (base: Material, copy: MeshStandardMaterial | null) => {
    if (!copy) return
    let free = unused.get(base)
    if (!free) unused.set(base, (free = []))
    free.push(copy)
  }
  crowd.reserve(new Mesh(canShape, solid), {}, CARRIED_ROOM)
  for (const shape of Object.values(dabShapes)) {
    crowd.reserve(new Mesh(shape, dabPaint), dabLook(new Color()), CARRIED_ROOM)
  }
  // What customers wear, and their dogs: each tinted with its own colours, so however many colours
  // there are, it's one group to draw, made now with room for a full store of it, and for the
  // passers-by outside (7.4).
  const wear = buildWear()
  const room = (shape: BufferGeometry, count: number, look: CrowdLook = { tint: new Color() }) =>
    crowd.reserve(new Mesh(shape, solid), look, count)
  for (const shape of [
    ...Object.values(wear.hair),
    ...Object.values(wear.underHat),
    ...Object.values(wear.hat),
    ...Object.values(wear.top),
    wear.scarf,
  ]) {
    room(shape, CUSTOMER_ROOM + PASSERS.most)
  }
  room(wear.umbrella, CUSTOMER_ROOM)
  room(wear.sleeve, (CUSTOMER_ROOM + PASSERS.most) * 2)
  room(wear.sunglasses, CUSTOMER_ROOM + PASSERS.most, GLASSES)
  room(wear.dogBody, DOG_ROOM)
  room(wear.dogTail, DOG_ROOM)
  room(wear.dogLeg, DOG_ROOM * 4)
  // A passer-by's own parts, all in white for the crowd to tint (`PASSER_PERSON`): no shadows, as
  // they're past where the sun's are drawn.
  const passerParts = shapesFor('passer', PASSER_PERSON)
  const passerHand = shapeOf((b) => b.ball(0, 0, -BODY.armPx, 0.066, { color: 0xffffff }))
  // One for each hand: it's held in the one further from the camera, so its stick never crosses the face.
  const openUmbrellas = {
    left: shapeOf((b) => buildOpenUmbrella(b, 1)),
    right: shapeOf((b) => buildOpenUmbrella(b, -1)),
  }
  const unshaded = (): CrowdLook => ({ tint: new Color(), shadow: false })
  room(passerParts.torso, PASSERS.most, unshaded())
  room(passerParts.head, PASSERS.most, unshaded())
  room(passerParts.leg, PASSERS.most * 2, unshaded())
  room(passerParts.arm, PASSERS.most * 2, unshaded())
  room(passerHand, PASSERS.most * 2, unshaded())
  for (const shape of Object.values(openUmbrellas)) room(shape, PASSERS.most, unshaded())

  /**
   * Someone's parts, drawn by the crowd while solid, and each by itself through a see-through copy
   * while they fade (the crowd can't draw those, `batching.ts`).
   */
  function partSet() {
    const meshes = new Map<Mesh, Part>()
    /** One see-through copy of the skin for every part without a tint of its own. */
    let faded: MeshStandardMaterial | null = null
    let drawnAlone = false
    return {
      mesh(geometry: BufferGeometry, look: CrowdLook = {}, base: Material = solid): Mesh {
        const made = new Mesh(geometry, base)
        made.castShadow = look.shadow ?? true
        made.receiveShadow = true
        meshes.set(made, { look, base, faded: null })
        crowd.add(made, look)
        return made
      },
      setOpacity(opacity: number): void {
        const seeThrough = opacity < 1
        if (seeThrough !== drawnAlone) {
          drawnAlone = seeThrough
          for (const [m, { look }] of meshes) {
            if (seeThrough) crowd.remove(m)
            else crowd.add(m, look)
          }
        }
        for (const [m, part] of meshes) {
          const { look, base } = part
          m.castShadow = opacity > 0.5 && (look.shadow ?? true)
          if (!seeThrough) {
            m.material = base
            continue
          }
          // Drawn alone, a tint isn't applied: a part with one (a mouth, a dab, a hat) has its own
          // copy with the colour in it.
          let alone: MeshStandardMaterial
          if (look.tint || base !== solid) {
            part.faded ??= fadedOf(base as MeshStandardMaterial)
            alone = part.faded
            if (look.tint) alone.color.copy(look.tint)
          } else alone = faded ??= fadedOf(solid)
          alone.opacity = opacity
          m.material = alone
        }
      },
      destroy(): void {
        for (const m of meshes.keys()) crowd.remove(m)
        done(solid, faded)
        for (const { base, faded: copy } of meshes.values()) done(base, copy)
      },
    }
  }

  function shapesFor(key: string, person: Person): PartShapes {
    let found = shapes.get(key)
    if (!found) {
      const part = (build: (b: Builder, p: Person) => void) => {
        const b = new Builder()
        build(b, person)
        // One mesh per part: the finishes matter little at this size.
        return b.merged()
      }
      found = {
        torso: part(buildTorso),
        head: part(buildHead),
        lids: part(buildLids),
        leg: part(buildLeg),
        arm: part(buildArm),
      }
      shapes.set(key, found)
    }
    return found
  }

  function create(key: string, person: Person, dress: Dress | null = null): Figure {
    const parts = shapesFor(key, person)
    const drawn = partSet()
    const mesh = drawn.mesh
    const build = dress?.build ?? PLAIN.build
    const worn = dress?.outfit ?? null
    const group = new Group()
    // Taller or shorter, wider or narrower (5.1): all of them, so every pose still fits.
    group.scale.set(build.wide, build.tall, build.wide)
    const body = new Group()
    const torso = mesh(parts.torso)
    const head = new Group()
    const face = mesh(parts.head)
    // (Named for the tests that measure what's near the face and body.)
    face.name = 'face'
    body.name = 'body'
    // The head turns about the neck.
    head.position.y = rise(SIZE.neck)
    const lids = mesh(parts.lids, { shadow: false })
    face.position.y = lids.position.y = -rise(SIZE.neck)
    head.add(face, lids)
    // A customer's face comes and goes with their mood.
    const lips = new Color(mouthOf(person.skin))
    const features = person.mouth
      ? null
      : {
          brows: mesh(moodFaces.happy.brows, BROWS),
          mouth: mesh(moodFaces.happy.mouth, mouthLook(lips)),
        }
    if (features) {
      for (const part of [features.brows, features.mouth]) {
        part.position.y = -rise(SIZE.neck)
        head.add(part)
      }
    }
    // What they wear on their head and body, over their look (5.2, 5.3).
    const onHead = (geometry: BufferGeometry, look: CrowdLook) => {
      const part = mesh(geometry, look)
      part.position.y = -rise(SIZE.neck)
      head.add(part)
    }
    // Under a hat, only what shows below it.
    const hair = worn?.hair ?? 'bald'
    const hairTint: CrowdLook = { tint: new Color(person.hair) }
    if (worn?.hat) {
      if (hair === 'bob' || hair === 'ponytail') onHead(wear.underHat[hair], hairTint)
    } else if (hair !== 'bald') onHead(wear.hair[hair], hairTint)
    if (worn?.hat) onHead(wear.hat[worn.hat], { tint: new Color(worn.hatColor) })
    if (worn?.sunglasses) onHead(wear.sunglasses, GLASSES)
    const topTint = new Color(worn?.topColor ?? 0xffffff)
    if (worn?.top) torso.add(mesh(wear.top[worn.top], { tint: topTint }))
    if (worn && worn.scarf !== null) torso.add(mesh(wear.scarf, { tint: new Color(worn.scarf) }))
    const legs = [1, -1].map((side) => {
      const leg = mesh(parts.leg)
      leg.position.set(side * SIZE.hip.x, rise(SIZE.hip.z), 0)
      return leg
    })
    const sleeved = worn?.top === 'jacket' || worn?.top === 'raincoat'
    const arms = [1, -1].map((side) => {
      const arm = mesh(parts.arm)
      arm.position.set(side * SIZE.shoulder.x, rise(SIZE.shoulder.z), 0)
      if (sleeved) arm.add(mesh(wear.sleeve, { tint: topTint }))
      return arm
    })
    const hold = new Group()
    const grip = new Group()
    // Where each hand is, kept upright, for cans carried by their handles: a customer's only. On the
    // body only while it holds some, so the crowd's figures don't carry empty hands' cans about.
    const hands = { left: new Group(), right: new Group() }
    hands.left.rotation.order = hands.right.rotation.order = 'ZYX'
    body.add(torso, head, ...arms, hold, grip)
    group.add(...legs, body)
    /** Each hand's cans, front one first, and how many hang there now. */
    const cansFor = (side: Side) =>
      Array.from({ length: CARRY.perHand }, () => carriedCan(hands[side]))
    const handCans = person.mouth ? null : { left: cansFor('left'), right: cansFor('right') }
    const inHands = { left: 0, right: 0 }
    // A folded umbrella hangs from a hand, upright, whatever the arm does.
    const umbrella =
      worn && worn.umbrella !== null
        ? mesh(wear.umbrella, { tint: new Color(worn.umbrella) })
        : null
    if (umbrella) umbrella.name = 'umbrella'
    if (umbrella) hands[UMBRELLA_HAND].add(umbrella)

    /** A can that hangs from a hand, hidden till it's carried. */
    function carriedCan(hand: Group): CarriedCan {
      const can = new Group()
      can.name = 'can'
      can.scale.setScalar(CARRY.scale)
      can.visible = false
      const dabTint = new Color(1, 1, 1)
      const edgeTint = new Color(1, 1, 1)
      const dab = mesh(dabShapes.dab, dabLook(dabTint), dabPaint)
      const edge = mesh(dabShapes.edge, dabLook(edgeTint), dabPaint)
      dab.renderOrder = edge.renderOrder = OVER_BEAMS
      dab.position.y = edge.position.y = rise(CAN_H)
      dab.scale.set(CARRY.dab, 1, CARRY.dab)
      edge.scale.set(CARRY.dab, 1, CARRY.dab)
      can.add(mesh(canShape), dab, edge)
      hand.add(can)
      return { group: can, dabTint, edgeTint }
    }

    let heading: number | null = null
    const who = made++
    const actor = createActor()
    let lag = 0
    let walk = 0
    /** How far through their strides they are (strides). */
    let phase = 0
    const gait: GaitLook = { ...GAITS.stroll }
    /** How far the head is turned to `FigureInput.lookAt`, 0..1, and where that was last. */
    let noticed = 0
    const looking = { x: 0, y: 0, z: 1 }
    let sinceChange = Infinity
    let carried = false
    let bob = 0
    const hand = { x: 0, y: 0, z: 0 }
    let holding = false
    /** The pose with the hands' holding and reaching on it. */
    const stance = atRest()
    const plan = newReachPlan()
    const spot = { x: 0, y: 0, z: 0 }
    const holdAt = { x: 0, y: 0, z: 0 }
    const held = { x: 0, y: 0, z: 0 }

    return {
      group,
      hold,
      grip,
      holding: () => holding,
      update(input) {
        const { still, deltaMs } = input
        const c = RIG_CONFIG
        const before = heading ?? input.heading
        heading = turnTowards(before, input.heading, deltaMs, still)
        lag = headLag(lag, heading - before, deltaMs, still)
        const posed = actor.act(input)
        mixStances(stance, posed, posed, 1)
        const face = input.face ?? stance.face
        lids.visible = face === 'eyesShut' || (!still && blinking(who, input.timeMs))
        // (Swapped at once, as the badge's face is.)
        if (features) {
          const shapes = moodFaces[input.mood ?? 'happy']
          features.brows.geometry = shapes.brows
          features.mouth.geometry = shapes.mouth
        }
        sinceChange = input.carrying === carried ? sinceChange + deltaMs : 0
        carried = input.carrying
        // How they walk eases from one way to another, and the steps stop in a hop or a stamp.
        const g = stepGait(gait, GAITS[input.gait ?? 'stroll'], deltaMs, still)
        walk = still ? 0 : stepBlend(walk, input.moving, deltaMs)
        const step = walk * stance.stride
        if (input.moving && !still) phase += (deltaMs / (c.strideMs * g.strideMs)) * stance.stride
        else if (walk === 0) phase = 0
        const angle = phase * Math.PI * 2
        const swing = Math.sin(angle)
        const breath = still ? 0 : Math.sin((input.timeMs / c.breathMs) * Math.PI * 2) * (1 - walk)
        const pop =
          !still && sinceChange < c.popMs ? Math.sin((sinceChange / c.popMs) * Math.PI) : 0
        bob = Math.abs(Math.cos(angle)) * c.bob * g.bob * step
        // Leaning in and the head up or down go with the walk, and show without its motion too.
        const bearing = still ? (input.moving ? 1 : 0) : walk

        // The hands hold what's carried, or follow through from where it was just picked up or put
        // down. Walking wins at once.
        const { reach } = input
        const share =
          reach && !input.moving && !still && posed.holding === null
            ? reachShare(reach.elapsedMs)
            : 0
        stance.lean += c.lean * walk + g.lean * bearing
        stance.headNod += g.nod * bearing
        // Looking at someone, over the pose: it comes and goes gently, at once with reduced motion.
        const { lookAt } = input
        if (lookAt) toOwn(input, heading, lookAt, looking)
        const wanted = lookAt ? 1 : 0
        noticed = still ? wanted : wanted + (noticed - wanted) * Math.exp(-deltaMs / NOTICE_MS)
        if (noticed < 0.001) noticed = 0
        glanceAt(stance, looking, noticed * noticed * (3 - 2 * noticed))
        if (reach && share > 0) {
          toOwn(input, heading, reach.spot, spot)
          planReach(spot, stance.lean, plan)
        }
        holdOrReach(stance, share > 0 ? plan : null, share, carried, holdAt)
        hold.position.set(holdAt.x, holdAt.y, holdAt.z)
        fromBody(holdAt, stance.lean, held)
        held.y += rise(bob)
        // Paint carried out by the handles: the first can in the hand nearer the camera, or in the
        // umbrella's.
        const near = firstCanHand(heading, umbrella !== null)
        cansInHands(handCans ? (input.carry?.length ?? 0) : 0, near, inHands)
        holdByHandles(stance, inHands)

        group.position.set(input.x, stance.rise, input.y)
        group.rotation.y = heading
        body.position.set(stance.shift, rise(bob), 0)
        body.rotation.set(stance.lean, 0, stance.roll)
        const tall =
          (1 + breath * c.breath - pop * c.popSquash) * stepStretch(angle, step * g.heavy) -
          stance.squash
        torso.scale.set(1 + (1 - tall) * 0.6, tall, 1 + (1 - tall) * 0.6)
        head.position.y = rise(SIZE.neck) * tall
        // The head, and the hair on it, comes round a moment after the body.
        head.rotation.x = stance.headNod
        head.rotation.y = lag + stance.headTurn
        head.rotation.z = Math.sin(angle - 0.5) * c.headTilt * step + stance.headTilt
        // The hips move over with the weight, and the legs lean so the feet stay where they stand.
        const splay = -Math.asin(Math.max(-1, Math.min(1, stance.shift / LEG)))
        for (let i = 0; i < 2; i++) {
          const leg = legs[i]
          const side = i === 0 ? 1 : -1
          const own = i === 0 ? stance.legs.left : stance.legs.right
          leg.rotation.set(-side * swing * 0.6 * g.legSwing * step - own.forward, 0, splay)
          leg.position.set(
            side * SIZE.hip.x + stance.shift,
            rise(SIZE.hip.z) +
              rise(Math.max(0, side * Math.cos(angle)) * c.footLift * g.footLift * step) +
              own.lift,
            0
          )
        }
        for (let i = 0; i < 2; i++) {
          const arm = arms[i]
          const side = i === 0 ? 1 : -1
          const { forward, out, stretch } = i === 0 ? stance.left : stance.right
          // (Carrying, both hands hold it whatever the pose: no swing. Cans by the handle swing less.)
          const cans = i === 0 ? inHands.left : inHands.right
          const swung = carried ? 0 : side * swing * 0.55 * g.armSwing * step
          arm.rotation.set(swung * (cans > 0 ? CARRY.swing : 1) - forward, 0, side * out)
          arm.scale.y = stretch
        }
        const colors = input.carry
        for (let i = 0; i < 2; i++) {
          const side = SIDES[i]
          const arm = arms[i]
          const hand = hands[side]
          const count = inHands[side]
          const brolly = umbrella !== null && side === UMBRELLA_HAND
          if (count === 0 && !brolly) {
            hand.removeFromParent()
            continue
          }
          if (!hand.parent) body.add(hand)
          // At the hand, upright whatever the arm and body do.
          toHand.set(0, -rise(BODY.armPx) * arm.scale.y, 0).applyEuler(arm.rotation)
          hand.position.copy(arm.position).add(toHand)
          hand.rotation.set(-stance.lean, 0, -stance.roll)
          if (umbrella && brolly) {
            // Away from the body, so it never hangs through them or their coat, whatever the hand
            // does (in a flinch it's up before them), and further out past cans in the same hand.
            const x = hand.position.x
            const z = hand.position.z + UMBRELLA.ahead
            const across = Math.hypot(x, z)
            const ux = across > 0.01 ? x / across : side === 'left' ? 1 : -1
            const uz = across > 0.01 ? z / across : 0
            const out = count > 0 ? UMBRELLA_OUT.byCans : UMBRELLA_OUT.free
            const push = Math.max(across + out, UMBRELLA_CLEAR) - across
            umbrella.position.set(ux * push, 0, uz * push)
          }
          if (!handCans) continue
          // The first hand's cans are the first colours (an umbrella's hand may hold none).
          const order = side === near ? 0 : inHands[near]
          for (let j = 0; j < CARRY.perHand; j++) {
            const can = handCans[side][j]
            const shown = j < count
            can.group.visible = shown
            if (!shown || !colors) continue
            const color = colors[order + j]
            can.dabTint.setHex(color)
            can.edgeTint.setHex(dabEdgeColor(color))
            // A pair: the second outwards and behind the first (their left is +x, ahead +z).
            const k = count > 1 ? (j === 0 ? -0.5 : 0.5) * CARRY.apart * CARRY.scale : 0
            const outwards = side === 'left' ? k : -k
            can.group.position.set(outwards, -rise(CAN_H + HANDLE_UP) * CARRY.scale, -k * 0.6)
          }
        }
        // A tool in the hand, held near the end of its handle, which points ahead, raised by the pose.
        holding = stance.holding !== null && !carried
        if (stance.holding !== null) {
          handOf(stance[stance.holding], stance.holding, hand)
          const pitch = stance.toolPitch
          grip.position.set(
            hand.x,
            hand.y + Math.sin(pitch) * HAND_ON_HANDLE,
            hand.z + Math.cos(pitch) * HAND_ON_HANDLE
          )
          grip.rotation.set(0, -Math.PI / 2, pitch, GRIP_ORDER)
        }
        drawn.setOpacity(input.opacity)
      },
      heading: () => heading ?? 0,
      bob: () => bob,
      lift: () => bob * build.tall + (build.tall - 1) * ART_HEIGHTS.customerBadge,
      held: () => held,
      cansHeld: () => inHands,
      destroy() {
        drawn.destroy()
        group.removeFromParent()
      },
    }
  }

  function createDog(coat: number): DogFigure {
    const drawn = partSet()
    const look: CrowdLook = { tint: new Color(coat) }
    const group = new Group()
    group.scale.setScalar(DOG_SIZE)
    const body = new Group()
    body.add(drawn.mesh(wear.dogBody, look))
    const tail = drawn.mesh(wear.dogTail, look)
    tail.position.set(0, rise(3), -0.05)
    body.add(tail)
    // Front legs on the body, at its shoulders; back legs at the hips, which stay low as it sits.
    const legs = [1, -1, 1, -1].map((side, i) => {
      const leg = drawn.mesh(wear.dogLeg, look)
      leg.position.set(side * DOG.apart, 0, i < 2 ? DOG.length : 0)
      ;(i < 2 ? body : group).add(leg)
      return leg
    })
    group.add(body)
    let phase = 0
    let trot = 0
    return {
      group,
      update(input) {
        const { deltaMs, still } = input
        const speed = deltaMs > 0 ? (input.moved * 1000) / deltaMs : 0
        const want = still ? 0 : Math.min(1, speed / 1.2)
        trot = still ? 0 : trot + (want - trot) * Math.min(1, deltaMs / 80)
        phase += (input.moved / DOG_STRIDE) * Math.PI * 2
        const swing = still ? 0 : Math.sin(phase) * 0.6 * trot
        const { sit } = input
        const hips = DOG.hipZ - sit * DOG_SIT.drop + Math.abs(Math.cos(phase)) * trot
        const pitch = sit * DOG_SIT.pitch
        group.position.set(input.x, 0, input.y)
        group.rotation.y = input.heading
        body.position.y = rise(hips)
        body.rotation.x = -pitch
        // The front legs stay upright, reaching the floor from the raised shoulders.
        const shoulders = hips + (Math.sin(pitch) * DOG.length) / rise(1)
        for (let i = 0; i < 4; i++) {
          const leg = legs[i]
          // (Diagonal pairs step together.)
          const step = i === 0 || i === 3 ? swing : -swing
          if (i < 2) {
            leg.rotation.x = pitch + step
            leg.scale.y = shoulders / DOG.hipZ
          } else {
            leg.position.y = rise(hips)
            leg.rotation.x = -sit * DOG_SIT.fold + step
          }
        }
        tail.rotation.z = input.wag
        drawn.setOpacity(input.opacity)
      },
      destroy() {
        drawn.destroy()
        group.removeFromParent()
      },
    }
  }

  /** A passer-by (7.4): every piece they might wear made now, each shown and coloured by `dress`. */
  function createPasser(): PasserFigure {
    const drawn = partSet()
    const tints = {
      skin: new Color(),
      hair: new Color(),
      shirt: new Color(),
      trousers: new Color(),
      hat: new Color(),
      top: new Color(),
      scarf: new Color(),
      umbrella: new Color(),
    }
    const look = (tint: Color): CrowdLook => ({ tint, shadow: false })
    const mesh = (geometry: BufferGeometry, tint: Color) => drawn.mesh(geometry, look(tint))
    const group = new Group()
    const body = new Group()
    const torso = mesh(passerParts.torso, tints.shirt)
    const head = new Group()
    head.position.y = rise(SIZE.neck)
    const onHead = (geometry: BufferGeometry, tint: Color) => {
      const part = mesh(geometry, tint)
      part.position.y = -rise(SIZE.neck)
      part.visible = false
      head.add(part)
      return part
    }
    const face = onHead(passerParts.head, tints.skin)
    face.visible = true
    const hairs = new Map<Hair, Mesh>()
    for (const [hair, shape] of Object.entries(wear.hair)) {
      hairs.set(hair as Hair, onHead(shape, tints.hair))
    }
    const underHat = {
      bob: onHead(wear.underHat.bob, tints.hair),
      ponytail: onHead(wear.underHat.ponytail, tints.hair),
    }
    const hats = new Map<Hat, Mesh>(HATS.map((hat) => [hat, onHead(wear.hat[hat], tints.hat)]))
    const sunglasses = drawn.mesh(wear.sunglasses, GLASSES)
    sunglasses.position.y = -rise(SIZE.neck)
    head.add(sunglasses)
    const tops = new Map<Top, Mesh>(
      TOPS.map((top) => {
        const part = mesh(wear.top[top], tints.top)
        torso.add(part)
        return [top, part]
      })
    )
    const scarf = mesh(wear.scarf, tints.scarf)
    torso.add(scarf)
    const legs = [1, -1].map((side) => {
      const leg = mesh(passerParts.leg, tints.trousers)
      leg.position.set(side * SIZE.hip.x, rise(SIZE.hip.z), 0)
      return leg
    })
    const sleeves: Mesh[] = []
    const arms = [1, -1].map((side) => {
      const arm = mesh(passerParts.arm, tints.shirt)
      arm.position.set(side * SIZE.shoulder.x, rise(SIZE.shoulder.z), 0)
      arm.add(mesh(passerHand, tints.skin))
      const sleeve = mesh(wear.sleeve, tints.top)
      sleeves.push(sleeve)
      arm.add(sleeve)
      return arm
    })
    // Held up over the head, in either hand.
    const umbrellas = [
      mesh(openUmbrellas.left, tints.umbrella),
      mesh(openUmbrellas.right, tints.umbrella),
    ]
    body.add(torso, head, ...arms, ...umbrellas)
    group.add(...legs, body)
    let walk = 0
    /** How far through their strides they are (strides). */
    let phase = 0
    let up = false
    return {
      group,
      dress(l) {
        group.scale.set(l.build.wide, l.build.tall, l.build.wide)
        tints.skin.setHex(l.skin)
        tints.hair.setHex(l.hairColor)
        tints.shirt.setHex(l.shirt)
        tints.trousers.setHex(l.trousers)
        tints.hat.setHex(l.hatColor)
        tints.top.setHex(l.topColor)
        tints.scarf.setHex(l.scarf ?? 0xffffff)
        tints.umbrella.setHex(l.umbrella ?? 0xffffff)
        // Under a hat, only what shows below it (as a customer's).
        for (const [hair, part] of hairs) part.visible = l.hat === null && l.hair === hair
        underHat.bob.visible = l.hat !== null && l.hair === 'bob'
        underHat.ponytail.visible = l.hat !== null && l.hair === 'ponytail'
        for (const [hat, part] of hats) part.visible = l.hat === hat
        sunglasses.visible = l.sunglasses
        for (const [top, part] of tops) part.visible = l.top === top
        const sleeved = l.top === 'jacket' || l.top === 'raincoat'
        for (const sleeve of sleeves) sleeve.visible = sleeved
        scarf.visible = l.scarf !== null
        up = l.umbrella !== null
      },
      update({ x, y, heading, moved, deltaMs }) {
        const c = RIG_CONFIG
        const g = GAITS.amble
        // Their feet keep to the ground: a stride for every `PASSER_STRIDE` walked.
        walk = stepBlend(walk, moved > 0, deltaMs)
        phase += moved / PASSER_STRIDE
        const angle = phase * Math.PI * 2
        const swing = Math.sin(angle)
        const bob = Math.abs(Math.cos(angle)) * c.bob * g.bob * walk
        group.position.set(x, 0, y)
        group.rotation.y = heading
        body.position.set(0, rise(bob), 0)
        body.rotation.set(c.lean * walk, 0, 0)
        const tall = stepStretch(angle, walk * g.heavy)
        torso.scale.set(1 + (1 - tall) * 0.6, tall, 1 + (1 - tall) * 0.6)
        head.position.y = rise(SIZE.neck) * tall
        head.rotation.z = Math.sin(angle - 0.5) * c.headTilt * walk
        // The umbrella's in the hand further from the camera (their left going east): the camera
        // looks from the south.
        const far = Math.sin(heading) > 0 ? 1 : -1
        umbrellas[0].visible = up && far > 0
        umbrellas[1].visible = up && far < 0
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? 1 : -1
          const leg = legs[i]
          leg.rotation.x = -side * swing * 0.6 * g.legSwing * walk
          leg.position.y =
            rise(SIZE.hip.z) +
            rise(Math.max(0, side * Math.cos(angle)) * c.footLift * g.footLift * walk)
          // The umbrella's arm holds it up, still; the other swings.
          const held = up && side === far
          arms[i].rotation.x = held ? -OPEN_UMBRELLA.raise : side * swing * 0.55 * g.armSwing * walk
        }
      },
      destroy() {
        drawn.destroy()
        group.removeFromParent()
      },
    }
  }

  // Everyone who may come in, made while the store loads, with room to draw a full store of each look
  // (two arms and two legs each): building a customer as they walk in would hold the game up.
  CUSTOMER_LOOKS.forEach((_, look) => {
    const parts = shapesFor(`customer/${look}`, customer(look))
    const room = (part: PartName, look: CrowdLook, each = 1) =>
      crowd.reserve(new Mesh(parts[part], solid), look, CUSTOMER_ROOM * each)
    room('torso', {})
    room('head', {})
    room('lids', { shadow: false })
    room('leg', {}, 2)
    room('arm', {}, 2)
  })

  return {
    player: (look) => create(`player/${look}`, staff(look)),
    customer: (look, dress) => create(`customer/${look}`, customer(look), dress),
    dog: createDog,
    passerBy: createPasser,
    spares() {
      const dogs = [1, 0.75].map((opacity) => {
        const dog = createDog(DOG_COATS[0])
        dog.update({ ...SPARE_DOG, opacity })
        return dog
      })
      return Array.from({ length: HAIRS.length * 2 }, (_, i): Spare => {
        const look = i % CUSTOMER_LOOKS.length
        const spare = create(`customer/${look}`, customer(look), spareDress(i))
        // (Each carrying paint out, so the carried cans' groups are drawn too.)
        spare.update({
          ...SPARE,
          face: 'eyesShut',
          mood: MOODS[i % MOODS.length],
          carry: SPARE_PAINT,
        })
        return spare
      }).concat(
        // Going out with their paint, so a fading customer's see-through parts are drawn too.
        (() => {
          const fading = create(`customer/0`, customer(0), spareDress(0))
          fading.update({ ...SPARE, opacity: 0.75, carry: SPARE_PAINT })
          return fading
        })(),
        dogs
      )
    },
    destroy() {
      for (const set of shapes.values()) for (const g of Object.values(set)) g.dispose()
      shapes.clear()
      for (const { brows, mouth } of Object.values(moodFaces)) {
        brows.dispose()
        mouth.dispose()
      }
      for (const shape of [
        ...Object.values(wear.hair),
        ...Object.values(wear.underHat),
        ...Object.values(wear.hat),
        ...Object.values(wear.top),
        wear.sleeve,
        wear.scarf,
        wear.sunglasses,
        wear.umbrella,
        wear.dogBody,
        wear.dogLeg,
        wear.dogTail,
      ]) {
        shape.dispose()
      }
      passerHand.dispose()
      openUmbrellas.left.dispose()
      openUmbrellas.right.dispose()
      canShape.dispose()
      dabShapes.dab.dispose()
      dabShapes.edge.dispose()
      dabPaint.dispose()
      for (const copies of unused.values()) for (const copy of copies) copy.dispose()
      unused.clear()
    },
  }
}
