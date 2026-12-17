import {
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  Texture,
  WebGLRenderer,
  Vector3,
} from 'three'
import {
  PRODUCT_IDS,
  activePours,
  dayRating,
  openTicks,
  type Config,
  type GameState,
  type PlayerId,
  type Customer,
  type ProductId,
  type Station,
  type StoreLayout,
} from '@/src/sim'
import type { CharacterLook, DoorSign } from '../looks'
import type { Camera, ViewSize } from '../camera'
import { lampSwitch, lampsOutTimes } from '../closing'
import { canGroupPlaces, CARRIED_STACK_STEP, SLOT_GROUP_SPREAD } from '../deliveryViews'
import { bounceAt, createEffectTracker, pourStreams, type Bounce } from '../effects'
import type { CustomerView, PlayerView, RenderFrame } from '../interpolate'
import {
  AMBIENCE,
  doorOpenings,
  windowOpenings,
  type Ambience,
  type LightOpening,
} from '../lighting'
import { ART_HEIGHTS, LID_CAN, MIXER_CANISTER_TOP } from '../artHeights'
import type { ScreenPoint } from '../iso'
import type { StationOffset } from '../machineGauges'
import { hammerBlows, hammerRaise } from '../machineIcons'
import type { LidReading, MachineReadings } from '../machineReadings'
import { PALETTE, shade } from '../palette'
import { shelfSlotSpots, slotSpot, type WorldSpot } from '../scene'
import { SMART, storeCondition, type StoreCondition } from '../storeCondition'
import { doorAlpha, entranceDoorways, type Doorway } from '../storeDecor'
import { carriedSupply } from '../supplyLabels'
import { supplyStock } from '../supplyStock'
import {
  BODY,
  CHEER,
  FLINCH,
  POSES,
  REACH,
  WAIT_POSES,
  WORK_POSES,
  goodDayMs,
  moodOfPose,
  type Aim,
  type Gait,
  type PoseName,
} from './acting'
import { createCrowd, createFixtures } from './batching'
import { Builder, removeObject, setShown } from './builder'
import {
  createBuilding,
  createDoorLeaf,
  roundedShape,
  type Building,
  type DoorLeaf,
} from './building'
import { CAN_R, createCanModels, type CanModel } from './cans'
import { createFigures, type DogFigure, type DogInput, type Figure, type Spare } from './characters'
import { createDogWalk, heelOf, tailWag, type DogWalk } from './dogWalk'
import {
  PLAIN,
  RAINWEAR,
  dressOf,
  showcaseDress,
  sunnyDay,
  type Dress,
  type DressDay,
} from './outfits'
import { createGaugeFrame, createGauges } from './gauges'
import { createStationHammer, type StationHammer } from './hammer'
import { createWorkTracker, type Doing } from './doing'
import {
  calmForThunder,
  comingWith,
  createCustomerTracker,
  hopArm,
  paintBearers,
  planOrdering,
} from './customerActs'
import { createGestureTracker, gestureCut, registerAt } from './gestures'
import { idOf, idleGesture, standingIdle, waitingMs, type IdlePose } from './liveliness'
import type { FloorMark } from './floorMarks'
import { createLights } from './lights'
import { createAir } from './finishes'
import { rattle } from './liveliness'
import { createMaterials } from './materials'
import { createPours } from './paint'
import { createPictures } from './pictures'
import { planPoseLineUp, type Poser } from './poseLineUp'
import {
  BURST,
  GLINT,
  createBurstTracker,
  burstDrop,
  burstTwinkle,
  coinAt,
  glintAt,
  lidShut,
  planCoins,
  sincePaidMs,
  type BurstDrop,
  type CoinHop,
  type CoinPlace,
  type Glint,
  type LidPose,
  type PerfectBurst,
} from './payoffs'
import { createPayoffs } from './payoffViews'
import { createPost } from './post'
import { QUALITY_STEPS, createQualityWatch, stretchesCrisply } from './quality'
import { createMirror, createReflections } from './reflections'
import { RISE_PX, TILE_PX, TOWARDS_CAMERA, frustumFor, headingOf, heldOffset, rise } from './space'
import { createStation } from './stations'
import { createDripTracker, dripPlace, dripRun, type DripPlace } from './drips'
import { createDripViews } from './dripViews'
import { mistOn } from './mist'
import { createCarried, createLevels, createStock } from './stock'
import { createSunlight } from './sunlight'
import { createFootprints, type Footprints, type Walker } from './footprints'
import { createPrecipitation, type Precipitation } from './precipitation'
import {
  WEATHER_LOOKS,
  createLightning,
  flinchAt,
  stepWeather,
  weatherOn,
  type Weather,
} from './weather'
import { createColorWall, type ColorWall } from './colorWall'
import { createWallClock, type WallClock } from './wallClock'
import {
  STILL_RAISE,
  newPlan,
  planHammering,
  planPouring,
  planTakingOrder,
  type WorkPlan,
} from './work'
import { createHammer } from './hammer'
import { createFocusGlow } from './focusGlow'
import { createStreet, type Across, type Street } from './street'
import { createGlowSign, type GlowSignView } from './glowSignView'
import { signGlow, type SignMoment } from './glowSign'
import { createPasserViews, type PasserViewsInput } from './passerViews'
import { eveningOf } from './neighbourhood'
import { seasonOn, type Season } from './seasons'
import { createStreetLight, createSurroundings, type Surroundings } from './surroundings'

/*
 * The store in 3D ("2.5D": solid, lit and shadowed, seen from one fixed angle). Draws everything in
 * the world on its own canvas, under the PixiJS one, which keeps the words and arrows over it
 * (`gameView.ts`); `space.ts` keeps the two lined up to the pixel. It only ever reads sim state.
 */

export interface DoorState {
  door: Doorway
  openness: number
  sign: DoorSign
}

export interface Store3dFrame {
  state: GameState
  /**
   * The host's own state the cans are drawn as of (`RenderFrame.hostState`), which the day's pours
   * are counted from: a guest's `state` puts its own pouring among older snapshots. Without it,
   * `state`.
   */
  hostState?: GameState
  /** The labels' camera, with any shake added. */
  camera: Camera
  view: ViewSize
  doors: readonly DoorState[]
  /** Machines shaking, and cans dipping under a mallet (world pixels on screen). */
  offsets: ReadonlyMap<string, StationOffset>
  /** What the machines' gauges say, for the ones built into them (not in high contrast). */
  readings: MachineReadings
  marks: readonly FloorMark[]
  /** The station in the player's focus, glowing round in `focusColor` (`focusGlow.ts`). */
  focusStation: string | null
  focusColor: number
  /** The time on the wall clock (`clockHours`). */
  clockHours: number
  highContrast: boolean
  still: boolean
  nowMs: number
  /**
   * The game's time (ms, by its ticks), which lightning goes by, so both screens see the same flashes.
   * Without it, `nowMs`.
   */
  gameMs?: number
  /**
   * At closing time, how long ago the lights went out (ms, by the game's time), which the lamps go
   * out one by one by (`lampsOutTimes`); `null` (or not given) the rest of the day, when they shine
   * as the ambience says.
   */
  lampsOutMs?: number | null
  /**
   * How far past `state` this frame is drawn, in ticks (0..1), which the payoffs of a payment go by,
   * as its floating amounts do (`moneyFloats`). Without it, 0.
   */
  alpha?: number
}

export interface Store3dOptions {
  config: Config
  looks: Record<PlayerId, CharacterLook>
  /** See `GameViewOptions.quality`. */
  quality?: () => number | null
  /** See `GameViewOptions.weather`. */
  weather?: Weather | null
  /** See `GameViewOptions.season`. */
  season?: Season | null
  /** See `GameViewOptions.poses`. */
  poses?: boolean
  /** See `GameViewOptions.improvements`. */
  improvements?: number | null
}

export interface PoseInput {
  deltaMs: number
  nowMs: number
  still: boolean
  /**
   * What the gauges say (`Store3dFrame.readings`), which a hammering arm swings by: none in high
   * contrast, where nobody is seen hammering.
   */
  readings?: MachineReadings | null
  /**
   * The game's time the customers are drawn at (ms, by its ticks), which their waiting goes by, so
   * both screens show it alike. Without it, `nowMs`.
   */
  customerMs?: number
  /**
   * At the results, how long their light has been up (ms, `resultsLitMs`), which the players' cheer
   * or slump goes by; `null` (or not given) the rest of the day.
   */
  resultsMs?: number | null
}

export interface Store3d {
  readonly canvas: HTMLCanvasElement
  build(layout: StoreLayout): void
  setAmbience(ambience: Ambience): void
  /** Poses the people for this frame: before `draw`, and before anything asks where hands are. */
  posePlayers(
    views: readonly PlayerView[],
    carriers: ReadonlySet<PlayerId>,
    frame: Pick<RenderFrame, 'current' | 'hostState'>,
    at: PoseInput
  ): void
  /** After `posePlayers`: customers look at players bringing their paint. */
  poseCustomers(
    views: readonly CustomerView[],
    frame: Pick<RenderFrame, 'current' | 'hostState'>,
    at: PoseInput
  ): void
  /** Where a thing a player carries stands on screen, from their feet (world pixels). */
  carryOffset(id: PlayerId): ScreenPoint | null
  /**
   * How far a customer's head is over where the usual figure's would be this frame (world pixels):
   * raised by their step, and by their height (`Figure.lift`).
   */
  customerLift(id: string): number
  /** Draws this frame. Returns whether it did: not while the shaders are still being made. */
  draw(frame: Store3dFrame): boolean
  destroy(): void
}

/** How far the camera stands back, in tiles (it only has to clear the biggest store). */
const CAMERA_DISTANCE = 80
/** High contrast, as a CSS filter on the canvas. */
const CONTRAST_FILTER = 'contrast(1.35) saturate(1.25)'
const CONTRAST_BACKGROUND = 0x000000
/** Its light: the same plain daylight all day, without the lamps' orange or the dark at lights out. */
const CONTRAST_LIGHT: Ambience = { brightness: 1.15, red: 1, green: 1, blue: 1, lamps: 0, sun: 1 }

/** The poses that go by where the work is (`work.ts`): they face it, not the way they walked. */
const WORKING: ReadonlySet<PoseName> = new Set(['hammer', 'pour', 'takeOrder', 'nod'])
/** The customers' that go by an aim too: where to point, and which arm or leg. */
/** No one bringing a customer paint (`paintBearers`). */
const NOBODY: readonly PlayerId[] = []

const AIMED: ReadonlySet<PoseName> = new Set(['order', 'hop', 'stamp'])
/** Which way players cheer or slump at the results (4.5): three quarters on to the camera. */
const TO_CAMERA = headingOf(0, 1)
/** How long before their cheer or slump they turn round to the camera, in ms. */
const TURN_FIRST_MS = 250
/** The line-up's poses shown with an umbrella whatever the outfit. */
const UMBRELLA_POSES: ReadonlySet<PoseName> = new Set(['hop', 'flinch'])
/** The paint carried in the line-up. */
const LINE_UP_PAINT = PALETTE.pigments.slice(0, 4)
/** In the line-up, a reach takes as long as in play, and each that ends goes again after a pause. */
const LINE_UP_REACH_MS = REACH.ms
const LINE_UP_PAUSE_MS = 900

/**
 * Where broad shafts of sunlight come in over the west wall, as if from high windows or between
 * trees: one every few tiles along it, uneven like real ones.
 */
function highLight(layout: StoreLayout): LightOpening[] {
  const shafts: LightOpening[] = []
  for (let a = 2.6, i = 0; a < layout.height + 2; a += 3.1, i++) {
    const width = [1.1, 0.6, 1.4][i % 3]
    shafts.push({ face: 'east', at: 1, a0: a, a1: a + width, z0: 185, z1: 250 + (i % 2) * 40 })
  }
  return shafts
}

/** Drawn, too small to see, when there are no rings: their shader is then ready for the first. */
const NO_RING: FloorMark = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  radius: 0.1,
  scale: 1e-5,
  color: 0,
  alpha: 0,
  fill: 0,
}

/**
 * Which way someone in the line-up faces: three quarters on to the camera, so faces show, and so do
 * arms held out in front. Or the back straight to it.
 */
const lineUpHeading = (poser: Poser) => (poser.away ? headingOf(-1, -1) : headingOf(0, 1))

/** How long a look round or a wipe goes on. */
const idleLength = (pose: IdlePose) => POSES[pose].lengthMs ?? 0

/** A lid station's reading (it has one slot), by a plain loop that makes nothing. */
function lidReading(readings: MachineReadings, stationId: string): LidReading | undefined {
  for (const reading of readings.lids) if (reading.stationId === stationId) return reading
  return undefined
}

/** A customer drawn, what they act by, and where they look. */
interface CustomerEntry {
  figure: Figure
  look: number
  /** What they're drawn wearing, and the day's weather (and high contrast) it's for. */
  dress: Dress
  dressedFor: Readonly<DressDay>
  /** Their dog, and where it's walked (5.4), or `null`. */
  dog: { figure: DogFigure; walk: DogWalk } | null
  plan: WorkPlan
  lookAt: WorldSpot
}

/** Something built for a station, and what it was built from. */
interface Made {
  key: string
  group: Group
}

interface StationEntry {
  station: Readonly<Station>
  root: Group
  home: { x: number; z: number }
  /** What stands on it, and what's in that, which changes with every drop poured. */
  stock: Made | null
  levels: Made | null
  /** A lid station's hammer, and the frame of its gauges, which stands still while it shakes. */
  hammer: StationHammer | null
  gauge: Group | null
}

export function createStore3d(
  host: HTMLElement,
  {
    config,
    looks,
    quality: fixedQuality = () => null,
    weather: fixedWeather = null,
    season: fixedSeason = null,
    poses = false,
    improvements: fixedImprovements = null,
  }: Store3dOptions
): Store3d {
  // (The store is drawn to a picture with a depth of its own first, `post.ts`.)
  const renderer = new WebGLRenderer({
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  // Once a frame, however many times the store is drawn in it.
  renderer.shadowMap.autoUpdate = false
  renderer.setClearColor(PALETTE.background)
  const canvas = renderer.domElement
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  host.appendChild(canvas)

  const scene = new Scene()
  // Worked out once a frame, not each time the store is drawn in it.
  scene.matrixWorldAutoUpdate = false
  const eye = new OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_DISTANCE * 2)
  eye.position
    .set(TOWARDS_CAMERA.x, TOWARDS_CAMERA.y, TOWARDS_CAMERA.z)
    .multiplyScalar(CAMERA_DISTANCE)
  eye.lookAt(0, 0, 0)

  const mirror = createMirror()
  const reflections = createReflections(renderer, mirror)
  const post = createPost(renderer, scene, eye)
  const watch = createQualityWatch()
  const sunlight = createSunlight()
  scene.add(sunlight.group)
  const air = createAir()
  const materials = createMaterials(mirror, air)
  const pictures = createPictures()
  const lights = createLights(scene, renderer)
  const crowd = createCrowd(scene)
  const fixtures = createFixtures(scene, materials)
  const figures = createFigures(materials, crowd)
  const passers = createPasserViews(figures)
  scene.add(passers.group)
  /** Filled in each frame, so nothing is made. */
  const passing: PasserViewsInput = {
    gameMs: 0,
    seed: 0,
    width: 1,
    height: 1,
    season: 'spring',
    weather: 'clear',
    deltaMs: 0,
    shown: false,
  }
  const signAt: SignMoment = { alpha: 0, lampsOutMs: null, lastLampMs: 0, still: false }
  const canModels = createCanModels(materials, config, crowd)
  const pours = createPours(scene)
  const effects = createEffectTracker(config)
  const payoffs = createPayoffs(scene)
  const dripTracker = createDripTracker(config)
  const dripViews = createDripViews(scene)
  /** Filled in for each drip as it's placed. */
  const dripAt: DripPlace = { u: 0, v: 0, alongU: true }
  const burstTracker = createBurstTracker(config)
  /** The perfect mixes' bursts to draw, as last followed. */
  let bursts: readonly PerfectBurst[] = []
  /** The coins of the payments drawn, worked out again only when those change. */
  let coins: {
    events: GameState['moneyEvents'] | null
    layout: StoreLayout | null
    hops: CoinHop[]
  } = { events: null, layout: null, hops: [] }
  /** Filled in for each lid, drop, twinkle and coin as it's placed, so nothing is made each frame. */
  const lidPose: LidPose = { loose: 0, lift: 0 }
  const glint: Glint = { angle: 0, brightness: 0, size: 0 }
  const drop: BurstDrop = { x: 0, y: 0, z: 0, size: 0 }
  const coin: CoinPlace = { x: 0, y: 0, z: 0, size: 0, spin: 0 }
  const works = createWorkTracker(config)
  const gestures = createGestureTracker(config)
  /** The tick each player has stood idle since, as drawn. */
  const idleSince = new Map<PlayerId, number>()
  const gauges = createGauges(scene, config)
  /** Whether the gauges built into the machines show (not in high contrast). */
  let built = true

  let building: Building | null = null
  let clock: WallClock | null = null
  let colorWall: ColorWall | null = null
  const glow = createFocusGlow()
  scene.add(glow.group)
  let spareCan: { model: CanModel; frames: number } | null = null
  let spareCustomers: { figures: Spare[]; frames: number } | null = null
  let surroundings: Surroundings | null = null
  let street: Street | null = null
  let glowSign: GlowSignView | null = null
  const streetLight = createStreetLight()
  let falling: Precipitation | null = null
  let footprints: Footprints | null = null
  const walkers = new Map<string, Walker>()
  let weather = WEATHER_LOOKS.clear
  let windows: LightOpening[] = []
  let doorsKey = ''
  const stations = new Map<string, StationEntry>()
  let doors: { west: DoorLeaf; east: DoorLeaf; door: Doorway }[] = []
  const players = new Map<PlayerId, Figure>()
  const customers = new Map<string, CustomerEntry>()
  const customerActs = createCustomerTracker(config)
  /** The players as last posed, whom customers look at. */
  let playerViews: readonly PlayerView[] = []
  /** Who carries paint each waiting customer would take, worked out once a tick. */
  let bearers: ReadonlyMap<string, readonly PlayerId[]> = new Map()
  let bearersTick: number | null = null
  /** Each customer in the state drawn, by id, filled in each frame. */
  const customerStates = new Map<string, Customer>()
  /** Whether anyone may flinch at thunder this frame: a storm, seen moving, and a calm store. */
  let thunderous = false
  /** Lightning, by the game's time, put out while it's paused. */
  const flashes = createLightning()
  let momentsPlaying = 0
  let posers: {
    poser: Poser
    figure: Figure
    plan: WorkPlan | null
    paint: readonly number[] | null
    /** Whether they carry a folded umbrella, which they don't wave in a hop. */
    umbrella: boolean
    /** A customer's dog. */
    dog: DogFigure | null
  }[] = []
  /** Where the line-up's reaches go from: a little ahead of each, at a counter's height. */
  const lineUpSpot = { x: 0, y: 0, z: ART_HEIGHTS.counter }
  const lineUpRegister = { x: 0, y: 0, width: 1, height: 1, facing: 'north' as const }
  /** Filled in for each figure as it's posed, so nothing is made each frame. */
  const across = { x: 0, y: 0 }
  const dressDay: DressDay = { seed: 0, weather: null, sunny: false }
  const walked = { x: 0, y: 0, facing: 0, moving: false }
  const dogNow: DogInput = {
    x: 0,
    y: 0,
    heading: 0,
    moved: 0,
    sit: 0,
    wag: 0,
    opacity: 1,
    deltaMs: 0,
    still: false,
  }
  const reachNow: { spot: WorldSpot; elapsedMs: number } = { spot: lineUpSpot, elapsedMs: 0 }
  /** What a cheer goes by: its jumps (`Aim.amount`). */
  const goodDay: Aim = {
    side: 'right',
    at: { x: 0, y: 0, z: 0 },
    look: { x: 0, y: 0, z: 1 },
    amount: 0,
    reach: 0,
  }
  /** What each player at work goes by, and who holds each lid station's hammer this frame. */
  const plans = new Map<PlayerId, WorkPlan>()
  const hammerers = new Map<string, Figure>()
  const cans = new Map<string, CanModel>()
  // Every case, cartridge and bag there is, made while the store loads: making one as it's picked up
  // would hold the game up. Each player has a copy of each (sharing its shapes), shown as carried.
  const carriedShapes = new Map(
    PRODUCT_IDS.map((product) => [
      product,
      createCarried(carriedSupply('p1', product, config), materials),
    ])
  )
  const carried = new Map<PlayerId, Map<ProductId, Group>>()
  /** A copy of `product`'s carried shape, in `figure`'s hands, hidden. */
  function carriedCopy(figure: Figure, product: ProductId): Group {
    const copy = carriedShapes.get(product)!.clone()
    copy.traverse((child) => {
      if (child instanceof Mesh) child.userData.sharedGeometry = true
    })
    copy.visible = false
    figure.hold.add(copy)
    return copy
  }
  const rings: { key: string; group: Group; line: MeshBasicMaterial; fill: MeshBasicMaterial }[] =
    []
  /** Whose turn it is to be drawn again, the shadows' or the reflections', or both after a change. */
  let turn = false
  /** Whether the shaders are ready to draw with. */
  let prepared: 'no' | 'soon' | 'yes' = 'no'
  let redraw = true
  let size = { width: 0, height: 0, ratio: 0, crisp: false }
  let contrast = false
  let ambience = AMBIENCE.beforeOpening
  /** When each lamp goes off after lights out (`lampsOutTimes`), and how on each is this frame. */
  let lampTimes: number[] = []
  const lampsOn: number[] = []
  let drawnMs: number | null = null
  let stockInputs: unknown[] = []
  /**
   * The store's condition (9.1) as shown, and what it was last worked out from (a guest's upgrades
   * are new with each snapshot, so that's checked without making anything).
   */
  const condition: StoreCondition = { ...SMART }
  let conditionBuilding: Building | null = null
  let conditionUpgrades: GameState['upgrades'] | null = null
  let conditionContrast = false

  /** The season shown on day `number`, and its weather (`weatherOn`): both screens see the same. */
  const seasonShown = (number: number): Season => fixedSeason ?? seasonOn(number)
  const weatherShown = (seed: number, number: number): Weather =>
    fixedWeather ?? weatherOn(seed, number, seasonShown(number))
  /** What's across the street goes by, filled in each frame. */
  const acrossStreet: Across = {
    season: 'spring',
    evening: 0,
    weather: 'clear',
    outside: new Color(),
    seed: 0,
    day: 1,
  }

  /** Takes a customer's figure and dog out of the store. */
  function removeCustomer(entry: CustomerEntry | undefined): void {
    entry?.figure.destroy()
    entry?.dog?.figure.destroy()
  }

  /**
   * Draws a can too small to see for a few frames, so its shaders are ready before the first real one:
   * making them then would hold the game up. It's kept, hidden, after: its paint holds its shader for
   * when no can is left in the store (at the results), so a rebuild then doesn't make it again.
   */
  function warmCan(): void {
    if (!spareCan) {
      spareCan = { model: canModels.create(), frames: 0 }
      spareCan.model.group.scale.setScalar(1e-5)
      scene.add(spareCan.model.group)
    }
    spareCan.frames = 4
    spareCan.model.group.visible = true
  }

  /**
   * The same for customers: one of each look, between them in every mood's face and with their eyes
   * shut (`Figures.spares`), so all their parts are drawn once before the first walks in.
   */
  function warmCustomers(): void {
    for (const figure of spareCustomers?.figures ?? []) figure.destroy()
    spareCustomers = { figures: figures.spares(), frames: 4 }
    for (const { group } of spareCustomers.figures) {
      group.scale.setScalar(1e-5)
      scene.add(group)
    }
  }

  /**
   * Now and then a look round or a wipe of the hands, for a player who's stood idle
   * (`standingIdle`) for a while, as drawn: by the game's ticks and their id, so it's the same on
   * both screens (a screen that has just joined starts its count late).
   */
  function idlePose(
    view: PlayerView,
    busy: { carrying: boolean; gesturing: boolean; doing: Doing | undefined },
    state: GameState
  ): PoseName | null {
    const player = state.players.find((p) => p.id === view.id)
    const idle =
      player !== undefined &&
      standingIdle({ ...busy, moving: view.moving, atPanel: player.mixerLock !== null })
    if (!idle) {
      idleSince.delete(view.id)
      return null
    }
    let since = idleSince.get(view.id)
    // (A new game starts its ticks again.)
    if (since === undefined || since > state.tick) idleSince.set(view.id, (since = state.tick))
    const idleMs = ((state.tick - since) * 1000) / config.tickRate
    return idleGesture(idOf(view.id), idleMs, idleLength)?.pose ?? null
  }

  /** Puts everyone who shows a pose (`&poses`) in their places, a hammer in the hammerers' hands. */
  function lineUp(layout: StoreLayout): void {
    for (const { figure, dog } of posers) {
      figure.destroy()
      dog?.destroy()
    }
    posers = planPoseLineUp(layout).map((poser) => {
      // Customers wear, between them, everything there is (`showcaseDress`), and some have a dog.
      const shown = poser.who === 'customer' ? showcaseDress(poser.index) : PLAIN
      // A customer's hop and flinch move the hands most, so they show with an umbrella too.
      const dress: Dress =
        poser.who === 'customer' && UMBRELLA_POSES.has(poser.pose) && !shown.outfit.umbrella
          ? {
              ...shown,
              outfit: { ...shown.outfit, umbrella: RAINWEAR[poser.index % RAINWEAR.length] },
            }
          : shown
      const figure =
        poser.who === 'staff' ? figures.player(looks.p1) : figures.customer(poser.index, dress)
      scene.add(figure.group)
      const dog = dress.dog ? figures.dog(dress.dog.coat) : null
      if (dog) scene.add(dog.group)
      const working = WORKING.has(poser.pose) || AIMED.has(poser.pose)
      if (poser.pose === 'hammer') figure.grip.add(createHammer(materials))
      if (poser.reach === 'pickUp') carriedCopy(figure, 'emptyCans').visible = true
      const paint = poser.cans > 0 ? LINE_UP_PAINT.slice(0, poser.cans) : null
      const umbrella = dress.outfit.umbrella !== null
      return { poser, figure, plan: working ? newPlan() : null, paint, umbrella, dog }
    })
  }

  /**
   * What someone in the line-up works at: a bench, a mixer or a register (with a customer across it)
   * as if just south of them.
   */
  function lineUpAim(
    poser: Poser,
    plan: WorkPlan,
    { nowMs, still }: PoseInput,
    umbrella: boolean
  ): Aim {
    const ahead = { x: poser.x, y: poser.y + 0.85 }
    if (poser.pose === 'order') {
      // At a register a little ahead, with nobody behind it.
      lineUpRegister.x = poser.x - 0.4
      lineUpRegister.y = poser.y + 0.9
      planOrdering(poser, lineUpRegister, null, plan)
      return plan.aim
    }
    if (poser.pose === 'hop' || poser.pose === 'stamp') {
      plan.heading = lineUpHeading(poser)
      plan.aim.side = poser.pose === 'hop' ? hopArm(plan.heading, poser.cans, umbrella) : 'right'
      return plan.aim
    }
    if (poser.pose === 'takeOrder' || poser.pose === 'nod') {
      lineUpRegister.x = poser.x - 0.5
      lineUpRegister.y = poser.y + 0.45
      across.x = poser.x + 0.1
      across.y = poser.y + 1.9
      planTakingOrder(poser, lineUpRegister, across, plan)
      return plan.aim
    }
    if (poser.pose === 'hammer') {
      // Blow after blow, as at a lid station.
      const ticks = (nowMs / 1000) * config.tickRate
      const raise = still ? STILL_RAISE : hammerRaise(ticks, hammerBlows(ticks, config))
      planHammering(poser, { x: ahead.x - LID_CAN.u, y: ahead.y - LID_CAN.v }, raise, plan)
      return plan.aim
    }
    const flow = still ? 1 : 0.5 - 0.5 * Math.cos((nowMs / 3000) * Math.PI * 2)
    planPouring(
      poser,
      {
        stationId: '',
        from: { x: poser.x + 0.3, y: poser.y + 1.05, z: MIXER_CANISTER_TOP },
        to: { x: poser.x - 0.05, y: poser.y + 0.7, z: ART_HEIGHTS.mixer + ART_HEIGHTS.can },
        ingredient: 'white',
        color: 0xffffff,
        flow,
      },
      plan
    )
    return plan.aim
  }

  /**
   * What a rebuild replaced, freed once the store has been drawn again with its replacements, shadows
   * and reflections too (they take turns): the shaders they share are then held by the new ones,
   * so freeing the old lets go of none still wanted, and none is made again.
   */
  const retiring: (() => void)[] = []
  let retireIn = 0
  const retire = (free: () => void) => {
    retiring.push(free)
    retireIn = 3
  }
  function freeRetired(): void {
    if (retiring.length === 0 || --retireIn > 0) return
    for (const free of retiring.splice(0)) free()
  }

  function build(layout: StoreLayout): void {
    redraw = true
    if (poses) lineUp(layout)
    // What's replaced leaves the store now, but is freed only once its replacement has been drawn
    // (`retire`), so the shaders they share are kept rather than made again.
    if (building) {
      const old = building
      old.group.removeFromParent()
      retire(() => {
        removeObject(old.group)
        old.destroy()
      })
    }
    building = createBuilding(layout, materials)
    scene.add(building.group)
    // Its pictures are sent to the graphics card now, those of the looks not shown yet too (9.1), so
    // showing one between days sends nothing.
    building.group.traverse((child) => {
      if (
        child instanceof Mesh &&
        'map' in child.material &&
        child.material.map instanceof Texture
      ) {
        renderer.initTexture(child.material.map)
      }
    })
    if (clock) {
      const old = clock
      old.group.removeFromParent()
      retire(() => old.destroy())
    }
    clock = createWallClock(layout, materials)
    if (clock) scene.add(clock.group)
    if (colorWall) {
      const old = colorWall
      old.group.removeFromParent()
      retire(() => old.destroy())
    }
    // The wall of colours (9.2), with a place for every colour, so a sale adds a dab and makes
    // nothing.
    colorWall = createColorWall(layout, config)
    if (colorWall) scene.add(colorWall.group)
    if (surroundings) {
      const old = surroundings
      old.mesh.removeFromParent()
      retire(() => old.destroy())
    }
    surroundings = createSurroundings(layout, mirror, streetLight)
    scene.add(surroundings.mesh)
    if (street) {
      const old = street
      old.group.removeFromParent()
      retire(() => old.destroy())
    }
    street = createStreet(layout, materials, streetLight)
    scene.add(street.group)
    if (glowSign) {
      const old = glowSign
      old.group.removeFromParent()
      retire(() => old.destroy())
    }
    glowSign = createGlowSign(layout, materials)
    if (glowSign) scene.add(glowSign.group)
    passers.warm(layout.width, layout.height)
    if (falling) {
      const old = falling
      old.group.removeFromParent()
      retire(() => old.destroy())
    }
    falling = createPrecipitation(layout)
    scene.add(falling.group)
    if (footprints) {
      const old = footprints
      old.mesh.removeFromParent()
      retire(() => old.destroy())
    }
    footprints = createFootprints(entranceDoorways(layout))
    scene.add(footprints.mesh)
    windows = windowOpenings(layout)
    doorsKey = ''
    for (const entry of stations.values()) {
      removeObject(entry.root)
      if (entry.gauge) removeObject(entry.gauge)
    }
    stations.clear()
    for (const station of layout.stations) {
      const root = createStation(station, materials, pictures)
      scene.add(root)
      const hammer = station.type === 'lidStation' ? createStationHammer(station, materials) : null
      if (hammer) root.add(hammer.group)
      const gauge = createGaugeFrame(station, materials)
      if (gauge) {
        scene.add(gauge)
        setShown(gauge, built)
      }
      stations.set(station.id, {
        station,
        root,
        home: { x: station.x, z: station.y },
        stock: null,
        levels: null,
        hammer,
        gauge,
      })
    }
    const solid = [...stations.values()].flatMap(({ root, gauge }) =>
      gauge ? [root, gauge] : [root]
    )
    fixtures.build(solid)
    gauges.build(layout)
    // Rings where cans go on the shelves.
    const spots = new Builder()
    for (const spot of shelfSlotSpots(layout)) {
      spots.ring(spot.x, spot.y, spot.z + 0.7, 0.15, 0.008, { color: shade(PALETTE.wood, 0.45) })
    }
    building.group.add(spots.build(materials))
    for (const { west, east } of doors) {
      west.group.removeFromParent()
      east.group.removeFromParent()
      retire(() => {
        west.destroy()
        east.destroy()
      })
    }
    doors = entranceDoorways(layout).map((door) => {
      const west = createDoorLeaf(door.y, true)
      const east = createDoorLeaf(door.y, false)
      scene.add(west.group, east.group)
      return { door, west, east }
    })
    stockInputs = []
    lights.build(layout, building, retire)
    lampTimes = lampsOutTimes(layout)
    lampsOn.length = lampTimes.length
    signAt.lastLampMs = lampTimes.reduce((last, at) => Math.max(last, at), 0)
    pours.warm()
    payoffs.warm()
    dripViews.fit(layout.stations.filter((s) => s.type === 'mixer').length)
    dripViews.warm()
    warmCan()
    warmCustomers()
  }

  /**
   * Shows the store worn or put right (9.1) by the upgrades and expansions bought, which change only
   * between days. High contrast shows it all put right: the wear only adds mood.
   */
  function updateCondition(state: GameState): void {
    if (!building) return
    const same =
      conditionBuilding === building &&
      conditionUpgrades === state.upgrades &&
      conditionContrast === contrast
    if (same) return
    conditionBuilding = building
    conditionUpgrades = state.upgrades
    conditionContrast = contrast
    if (contrast) Object.assign(condition, SMART)
    else storeCondition(state, config, condition, fixedImprovements ?? undefined)
    if (building.setCondition(condition)) redraw = true
  }

  function updateStock(state: GameState): void {
    const held = state.players.map((p) => p.carrying ?? '').join()
    const inputs = [state.layout, state.front, state.stock, state.unlocks, state.upgrades, held]
    if (inputs.every((x, i) => x === stockInputs[i])) return
    stockInputs = inputs
    for (const stock of supplyStock(state, config)) {
      const entry = stations.get(stock.stationId)
      if (!entry) continue
      const remade = (old: Made | null, key: string, create: () => Group): Made => {
        if (old?.key === key) return old
        if (old) removeObject(old.group)
        const group = create()
        entry.root.add(group)
        return { key, group }
      }
      entry.stock = remade(entry.stock, stock.solidKey, () =>
        createStock(stock, materials, pictures)
      )
      entry.levels = remade(entry.levels, stock.key, () => createLevels(stock, materials))
    }
  }

  /** A move on screen (world pixels) as one sideways and up in the store. */
  function nudge(group: Group, home: { x: number; z: number }, offset?: StationOffset): void {
    const along = (offset?.dx ?? 0) / TILE_PX / Math.SQRT2
    group.position.set(home.x + along, rise(-(offset?.dy ?? 0)), home.z - along)
  }

  let pouredMs: number | null = null
  const bounce: Bounce = { dy: 0, scaleX: 1, scaleY: 1 }
  function updateCans({ state, offsets, still, highContrast, nowMs }: Store3dFrame): void {
    const shine = !highContrast
    const places = canGroupPlaces(state.cans)
    const layoutStations = new Map(state.layout.stations.map((s) => [s.id, s]))
    const live = new Set<string>()
    for (const can of state.cans) {
      live.add(can.id)
      let model = cans.get(can.id)
      if (!model) {
        model = canModels.create()
        cans.set(can.id, model)
      }
      model.update(can)
      const { group } = model
      group.scale.setScalar(1)
      const { index, count } = places.get(can.id) ?? { index: 0, count: 1 }
      const { location } = can
      if (location.kind === 'player') {
        const hold = players.get(location.playerId)?.hold
        group.visible = hold !== undefined
        if (hold && group.parent !== hold) hold.add(group)
        // A bundle is carried as a stack, each can on the lid of the one below.
        group.position.set(0, rise(index * CARRIED_STACK_STEP * 1.28), 0)
        continue
      }
      const station = layoutStations.get(location.stationId)
      group.visible = station !== undefined
      if (!station) continue
      if (group.parent !== scene) scene.add(group)
      const spot = slotSpot(station, location.slot)
      const offset = offsets.get(location.stationId)
      const spread =
        (((index - (count - 1) / 2) * SLOT_GROUP_SPREAD + (offset?.dx ?? 0)) / TILE_PX) *
        Math.SQRT1_2
      group.position.set(spot.x + spread, rise(spot.z - (offset?.dy ?? 0)), spot.y - spread)
    }
    for (const { event, startMs } of effects.update(state, nowMs)) {
      if (event.canId === undefined) continue
      const model = cans.get(event.canId)
      if (!model) continue
      if (event.kind === 'shut') {
        shutLid(model, nowMs - startMs, still, shine)
        continue
      }
      if (event.kind !== 'bounce' || still) continue
      const { group } = model
      bounceAt(nowMs - startMs, bounce)
      group.position.y += rise(-bounce.dy)
      group.scale.set(bounce.scaleX, bounce.scaleY, bounce.scaleX)
    }
    const deltaMs = Math.max(0, nowMs - (pouredMs ?? nowMs))
    pouredMs = nowMs
    // High contrast leaves out what only adds mood, so the paint stays plain to see.
    const moment = { nowMs, deltaMs, still: still || highContrast }
    const streams = pourStreams(state, config)
    const pouring = new Map(activePours(state).map((p) => [p.canId, p.stationId]))
    for (const [id, model] of cans) {
      const stream = streams.find((s) => s.stationId === pouring.get(id))
      model.animate(stream ?? null, moment)
    }
    pours.update(
      streams,
      (stationId) => {
        const can = state.cans.find(
          ({ location }) => location.kind === 'slot' && location.stationId === stationId
        )
        const station = layoutStations.get(stationId)
        const model = can && cans.get(can.id)
        if (!can || !model || !station || can.location.kind !== 'slot') return undefined
        return slotSpot(station, can.location.slot).z + model.level()
      },
      moment
    )
    for (const [id, model] of cans) {
      if (live.has(id)) continue
      model.destroy()
      cans.delete(id)
    }
  }

  /** The lids hammered shut this frame, whose glints are drawn once the scene's matrices are worked out. */
  const shutting: { model: CanModel | null; elapsedMs: number }[] = Array.from(
    { length: 8 },
    () => ({ model: null, elapsedMs: 0 })
  )
  let shut = 0
  const rim = new Vector3()

  /**
   * A lid hammered shut `elapsedMs` ago (4.1): it drops flush (at once with reduced motion), and a
   * glint runs round the rim (`drawGlints`), but for high contrast, where it would only add mood.
   */
  function shutLid(model: CanModel, elapsedMs: number, still: boolean, shine: boolean): void {
    if (!still) model.shut(lidShut(elapsedMs, lidPose))
    if (!shine || shut >= shutting.length) return
    const entry = shutting[shut++]
    entry.model = model
    entry.elapsedMs = elapsedMs
  }

  /**
   * The glints of this frame's lids, wherever the can is now: where it was shut, or already in the
   * hands of whoever picked it up. After the scene's matrices are worked out.
   */
  function drawGlints(still: boolean): void {
    const r = CAN_R - 0.01
    for (let i = 0; i < shut; i++) {
      const entry = shutting[i]
      const { group } = entry.model!
      entry.model = null
      rim.set(0, rise(ART_HEIGHTS.can + 2.5), 0).applyMatrix4(group.matrixWorld)
      for (let j = 0; j < GLINT.trail; j++) {
        glintAt(entry.elapsedMs, j, still, glint)
        const x = rim.x + Math.cos(glint.angle) * r
        const y = rim.z + Math.sin(glint.angle) * r
        payoffs.star(x, y, rim.y * RISE_PX, glint.size, glint.brightness)
      }
    }
    shut = 0
  }

  /**
   * The payoffs of payments, by the game's ticks so both screens show them alike and with the
   * floating amounts: a burst of drops for a perfect mix (4.2) and coins hopping to the register
   * (4.3). Neither in high contrast, where they'd only add mood: the amounts say it.
   */
  function updatePayments({ state, still, highContrast, alpha = 0 }: Store3dFrame): void {
    if (highContrast) return
    for (const burst of bursts) {
      const since = sincePaidMs(state, burst.tick, alpha, config)
      if (since < 0 || since >= BURST.ms) continue
      for (let i = 0; i < BURST.drops; i++) {
        burstDrop(burst, i, since, still, drop)
        payoffs.drop(drop.x, drop.y, drop.z, drop.size, burst.colors[i % burst.colors.length])
      }
      for (let k = 0; k < BURST.twinkles; k++) {
        burstTwinkle(burst, k, since, still, drop, glint)
        payoffs.star(drop.x, drop.y, drop.z, glint.size, glint.brightness)
      }
    }
    if (coins.events !== state.moneyEvents || coins.layout !== state.layout) {
      coins = {
        events: state.moneyEvents,
        layout: state.layout,
        hops: planCoins(state.moneyEvents, state.layout, config),
      }
    }
    for (const hop of coins.hops) {
      coinAt(hop, sincePaidMs(state, hop.tick, alpha, config), still, coin)
      payoffs.coin(coin.x, coin.y, coin.z, coin.size, coin.spin)
    }
  }

  /**
   * The paint dried down the mixers today (6.1), on each mixer wherever it stands now. Kept in high
   * contrast, where it only adds mood, but not shown.
   */
  function updateDrips({ state, hostState, still, highContrast, alpha = 0 }: Store3dFrame): void {
    dripViews.begin()
    const all = dripTracker.update(hostState ?? state)
    if (!highContrast) {
      for (const [id, list] of all) {
        const entry = stations.get(id)
        if (!entry || entry.station.type !== 'mixer') continue
        const { station, root } = entry
        for (const drip of list) {
          if (!dripPlace(station.width, station.height, drip, dripAt)) continue
          const run = dripRun(state.tick - drip.tick + alpha, still, config)
          dripViews.drip(root.position.x, root.position.z, dripAt, drip, run)
        }
      }
    }
    dripViews.end()
  }

  function updateCarried(state: GameState): void {
    for (const [id, theirs] of carried) {
      const product = state.players.find((p) => p.id === id)?.carrying ?? null
      for (const [kind, group] of theirs) group.visible = kind === product
    }
  }

  /** Puts this frame's rings on the floor, reusing last frame's shapes where they fit. */
  function updateRings(wanted: readonly FloorMark[]): void {
    const marks = wanted.length > 0 ? wanted : [NO_RING]
    marks.forEach((mark, i) => {
      const { width: w, height: h, radius } = mark
      const key = `${w}/${h}/${radius}`
      let ring = rings[i]
      if (!ring) {
        const options = { transparent: true, depthWrite: false, toneMapped: false }
        ring = {
          key: '',
          group: new Group(),
          line: new MeshBasicMaterial(options),
          fill: new MeshBasicMaterial(options),
        }
        scene.add(ring.group)
        rings[i] = ring
      }
      if (ring.key !== key) {
        ring.key = key
        for (const child of [...ring.group.children]) removeObject(child)
        const corners = [-w / 2, -h / 2, w / 2, h / 2] as const
        ring.group.add(
          new Mesh(roundedShape(...corners, radius), ring.fill),
          new Mesh(roundedShape(...corners, radius, 0.06), ring.line)
        )
      }
      ring.group.visible = true
      // Each a hair over the one before, all over the floor's own paint.
      ring.group.position.set(mark.x, rise(1.5 + i * 0.1), mark.y)
      ring.group.scale.setScalar(mark.scale)
      ring.line.color.setHex(mark.color)
      ring.fill.color.setHex(mark.color)
      ring.line.opacity = mark.alpha
      ring.fill.opacity = mark.alpha * mark.fill
    })
    for (const ring of rings.slice(marks.length)) ring.group.visible = false
  }

  /** Leaves lean away from whoever walks past: the briskest few. */
  const strides = new Map<string, Vector3>()
  function stir(deltaMs: number): void {
    const fade = Math.exp(-deltaMs / 220)
    for (const id of strides.keys()) if (!walkers.has(id)) strides.delete(id)
    for (const { id, x, y } of walkers.values()) {
      const last = strides.get(id)
      if (!last) {
        strides.set(id, new Vector3(x, y, 0))
        continue
      }
      const far = Math.hypot(x - last.x, y - last.y)
      // (A jump, on a new day, isn't a stride.)
      const brisk = far > 0.5 ? 0 : Math.min(1, (far / Math.max(1, deltaMs)) * 400)
      last.set(x, y, deltaMs > 0 ? Math.max(brisk, last.z * fade) : 0)
    }
    const briskest = [...strides.values()].sort((a, b) => b.z - a.z)
    air.uWalkers.value.forEach((place, i) => {
      if (briskest[i]) place.copy(briskest[i])
      else place.z = 0
    })
  }

  /** The shaking machines' moves, and what they pass on to whatever stands beside them. */
  function rattled({ state, offsets }: Store3dFrame): ReadonlyMap<string, StationOffset> {
    const shaking = state.layout.stations.filter((s) => offsets.get(s.id)?.moveStation)
    if (shaking.length === 0) return offsets
    const all = new Map(offsets)
    for (const station of state.layout.stations) {
      if (all.has(station.id)) continue
      let [dx, dy] = [0, 0]
      for (const shaker of shaking) {
        const share = rattle(shaker, station)
        const by = offsets.get(shaker.id)
        if (!by || share === 0) continue
        // (Back when it goes forth, so it looks knocked rather than joined on.)
        dx -= by.dx * share
        dy += by.dy * share
      }
      if (dx !== 0 || dy !== 0) all.set(station.id, { dx, dy, moveStation: true })
    }
    return all
  }

  /**
   * The sun's place in the day, and its light through the windows and the (sliding) doors.
   */
  function updateSun(frame: Store3dFrame): void {
    const { state, doors: open, nowMs, still, camera } = frame
    const { phase, ticksLeft } = state.day
    const progress =
      phase === 'beforeOpening'
        ? 0
        : phase === 'open' && ticksLeft !== null
          ? 1 - Math.min(1, ticksLeft / openTicks(config))
          : 1
    // (The first picture shows the light as it is, not coming up.)
    const deltaMs = drawnMs === null ? 0 : nowMs - drawnMs
    const snap = still || contrast || drawnMs === null
    drawnMs = nowMs
    const { seed, number } = state.day
    const sky = contrast ? 'clear' : weatherShown(seed, number)
    weather = stepWeather(weather, WEATHER_LOOKS[sky], deltaMs, snap)
    const flash = still ? 0 : weather.storm * flashes.step(frame.gameMs ?? nowMs, deltaMs)
    const closing = frame.lampsOutMs ?? null
    if (closing !== null) {
      for (let i = 0; i < lampTimes.length; i++) {
        lampsOn[i] = lampSwitch(lampTimes[i], closing, still)
      }
    }
    if (contrast) lights.follow(CONTRAST_LIGHT, 0, weather, 0, deltaMs, snap)
    else
      lights.follow(
        ambience,
        progress,
        weather,
        flash,
        deltaMs,
        snap,
        closing === null ? null : lampsOn
      )
    const { sun, strength } = lights.sunlight()
    sunlight.setSun(sun, strength)
    const key = open.map((d) => d.openness.toFixed(2)).join()
    if (key !== doorsKey) {
      doorsKey = key
      sunlight.setOpenings(
        [...windows, ...open.flatMap((d) => doorOpenings(d.door, d.openness))],
        highLight(state.layout)
      )
    }
    sunlight.update(nowMs, still, TILE_PX * camera.scale * size.ratio)
    // The glass mists up on wet and cold days (6.2): none in high contrast, which shows a clear day.
    const mist = mistOn(weather, progress)
    building?.setOutside(lights.outside(), weather.rain, mist, still ? 0 : nowMs)
    for (const { west, east } of doors) {
      west.mist(mist)
      east.mist(mist)
    }
    footprints?.update([...walkers.values()], weather.rain, nowMs, still)
    surroundings?.setLight(lights.spill())
    surroundings?.setWeather(weather, nowMs, still)
    acrossStreet.season = seasonShown(number)
    building?.setSeason(acrossStreet.season)
    acrossStreet.evening = eveningOf(state.day, config)
    acrossStreet.weather = sky
    acrossStreet.outside = lights.outside()
    acrossStreet.seed = seed
    acrossStreet.day = number
    street?.update(lights.dark(), nowMs, still, acrossStreet)
    // The store's sign lights at dusk (7.5): unlit in high contrast, where it would only add mood.
    signAt.alpha = frame.alpha ?? 0
    signAt.lampsOutMs = closing
    signAt.still = still
    const lit = contrast || !glowSign ? 0 : signGlow(state.day, config, signAt)
    glowSign?.update(lit, lights.outside())
    const letters = glowSign?.letters
    streetLight.uSign.value.set(letters?.x0 ?? 0, letters?.x1 ?? 0, glowSign?.spot.y ?? 0, lit)
    // Passers-by (7.4), by the game's time: none with reduced motion, as no cars go by, nor in high
    // contrast, which hides the street.
    passing.gameMs = frame.gameMs ?? nowMs
    passing.seed = seed
    passing.width = state.layout.width
    passing.height = state.layout.height
    passing.season = acrossStreet.season
    passing.weather = sky
    passing.deltaMs = deltaMs
    passing.shown = !still && !contrast
    const walking = passers.update(passing)
    // `vite dev` only: lets browser scripts see who's out and how the sign is lit.
    if (import.meta.env.DEV) {
      canvas.dataset.passers = String(walking)
      canvas.dataset.sign = lit.toFixed(2)
    }
    // Fireflies only come out on the warm half of the year's nights.
    const warm = acrossStreet.season === 'spring' || acrossStreet.season === 'summer'
    falling?.update(weather, lights.spill(), contrast || !warm ? 0 : lights.night(), nowMs, still)
    air.uSnow.value = weather.white
    // Reduced motion and high contrast keep leaves and screens still.
    const calm = still || contrast
    air.uWind.value = calm ? 0 : weather.wind
    air.uTime.value = calm ? 0 : nowMs % 10_000_000
    air.uSweep.value = calm ? 0 : 1
    stir(calm ? 0 : deltaMs)
  }

  function fit(view: ViewSize, camera: Camera, step: number): void {
    const screen = window.devicePixelRatio || 1
    const ratio = Math.min(QUALITY_STEPS[step].ratio, screen)
    const crisp = stretchesCrisply(step, screen)
    const resized = view.width !== size.width || view.height !== size.height
    if (resized || ratio !== size.ratio || crisp !== size.crisp) {
      size = { ...view, ratio, crisp }
      redraw = true
      // Drawn much smaller than the screen, it's stretched here, crisply; otherwise by the browser.
      renderer.setPixelRatio(crisp ? screen : ratio)
      renderer.setSize(view.width, view.height)
      const width = Math.max(1, Math.floor(view.width * ratio))
      const height = Math.max(1, Math.floor(view.height * ratio))
      post.setSize(width, height, crisp)
      reflections.setSize(width, height)
    }
    Object.assign(eye, frustumFor(camera, view))
    eye.updateProjectionMatrix()
  }

  return {
    canvas,
    build,
    setAmbience(next) {
      ambience = next
    },
    posePlayers(views, carriers, { current, hostState }, at) {
      playerViews = views
      const { seed, number } = current.day
      const stormy = WEATHER_LOOKS[weatherShown(seed, number)].storm > 0
      thunderous =
        stormy &&
        !contrast &&
        !at.still &&
        !flashes.quiet() &&
        calmForThunder(current.customers.length, momentsPlaying)
      const gameMs = at.customerMs ?? at.nowMs
      const work = works.update(current, hostState)
      const playing = gestures.update(current, at.nowMs)
      hammerers.clear()
      let streams: ReturnType<typeof pourStreams> | null = null
      for (const figure of players.values()) figure.group.visible = false
      for (const view of views) {
        walkers.set(view.id, { id: view.id, x: view.x, y: view.y })
        let figure = players.get(view.id)
        if (!figure) {
          figure = figures.player(looks[view.id])
          scene.add(figure.group)
          players.set(view.id, figure)
          const made = figure
          carried.set(
            view.id,
            new Map([...carriedShapes.keys()].map((p) => [p, carriedCopy(made, p)]))
          )
        }
        figure.group.visible = true
        let plan = plans.get(view.id)
        if (!plan) plans.set(view.id, (plan = newPlan()))
        const doing = work.get(view.id)
        let pose: PoseName = 'rest'
        if (doing?.doing === 'hammering' && doing.stationId !== null && at.readings) {
          const reading = lidReading(at.readings, doing.stationId)
          const station = stations.get(doing.stationId)?.station
          // Raised and ready, with reduced motion: the bulbs count the blows.
          const raise = at.still
            ? STILL_RAISE
            : reading
              ? hammerRaise(reading.ticks, reading.blows)
              : 0
          if (reading && station && planHammering(view, station, raise, plan)) {
            pose = WORK_POSES.hammering
            hammerers.set(station.id, figure)
          }
        } else if (doing?.doing === 'pouring') {
          streams ??= pourStreams(current, config)
          const stream = streams.find((s) => s.stationId === doing.stationId)
          if (stream) {
            planPouring(view, stream, plan)
            pose = WORK_POSES.pouring
          }
        } else if (doing?.doing === 'takingOrder' && doing.stationId !== null) {
          const register = stations.get(doing.stationId)?.station
          const customer = current.customers.find(
            (c) => c.phase === 'ordering' && c.ordering?.playerId === view.id
          )
          const scale = config.positionScale
          if (register) {
            across.x = (customer?.x ?? 0) / scale
            across.y = (customer?.y ?? 0) / scale
            planTakingOrder(view, register, customer ? across : null, plan)
            pose = WORK_POSES.takingOrder
          }
        }
        // The nod as the order's revealed: never with reduced motion.
        const gesture = playing.get(view.id)?.gesture
        const register = gesture?.stationId ? stations.get(gesture.stationId)?.station : null
        if (gesture?.kind === 'nod' && pose === 'rest' && register && !at.still) {
          planTakingOrder(view, register, gesture.spot, plan)
          pose = 'nod'
        }
        // Over for good once they walk off, take up a tool or the nod gives way to other work: never
        // taken up again from where they then stand.
        const cut =
          gesture !== undefined &&
          gestureCut(gesture.kind, { moving: view.moving, still: at.still, pose })
        if (cut) {
          gestures.end(view.id)
          if (pose === 'nod') pose = 'rest'
        }
        const reaching =
          gesture && gesture.kind !== 'nod' && !cut ? playing.get(view.id) : undefined
        if (reaching) {
          reachNow.spot = reaching.gesture.spot
          reachNow.elapsedMs = at.nowMs - reaching.startMs
        }
        const carrying = carriers.has(view.id)
        let atMs: number | undefined
        // Behind the results, a cheer for a medal or a slump without (not in high contrast, where
        // only what says something shows; still with reduced motion).
        const results = at.resultsMs ?? null
        if (pose === 'rest' && results !== null && !contrast && !carrying) {
          const medal = dayRating(current.day.stats, config)
          pose = medal ? 'cheer' : 'slump'
          goodDay.amount = medal ? CHEER.jumps[medal] : 0
          atMs = goodDayMs(idOf(view.id), results)
          idleSince.delete(view.id)
        } else if (pose === 'rest' && !contrast && !at.still) {
          const gesturing = playing.has(view.id)
          pose = idlePose(view, { carrying, gesturing, doing: doing?.doing }, current) ?? pose
          // At thunder, someone standing about with nothing in hand flinches.
          const flinch =
            thunderous && !gesturing && !carrying && !view.moving
              ? flinchAt(idOf(view.id), gameMs, FLINCH.ms)
              : null
          if (flinch !== null) {
            pose = 'flinch'
            atMs = flinch
          }
        } else {
          idleSince.delete(view.id)
        }
        // They turn to the camera as it starts.
        const facing =
          (pose === 'cheer' || pose === 'slump') &&
          !view.moving &&
          atMs !== undefined &&
          atMs > -TURN_FIRST_MS
            ? TO_CAMERA
            : headingOf(view.facingX, view.facingY)
        figure.update({
          x: view.x,
          y: view.y,
          heading: WORKING.has(pose) ? plan.heading : facing,
          moving: view.moving,
          pose,
          aim: WORKING.has(pose) ? plan.aim : pose === 'cheer' ? goodDay : null,
          atMs,
          carrying,
          opacity: 1,
          deltaMs: at.deltaMs,
          timeMs: at.nowMs,
          still: at.still,
          reach: reaching ? reachNow : null,
        })
      }
      for (const id of plans.keys()) if (!players.has(id)) plans.delete(id)
      for (const id of idleSince.keys()) if (!views.some((v) => v.id === id)) idleSince.delete(id)
      for (const { poser, figure, plan, paint, umbrella, dog } of posers) {
        const aim = plan ? lineUpAim(poser, plan, at, umbrella) : null
        // The ones that end by themselves, and the reaches, over and over with a pause between.
        const { loopMs, lengthMs } = POSES[poser.pose]
        const length = loopMs ?? lengthMs ?? (poser.reach ? LINE_UP_REACH_MS : null)
        const atMs = length === null ? undefined : at.nowMs % (length + LINE_UP_PAUSE_MS)
        lineUpSpot.x = poser.x + 0.3
        lineUpSpot.y = poser.y + 0.75
        reachNow.spot = lineUpSpot
        reachNow.elapsedMs = atMs ?? 0
        figure.update({
          x: poser.x,
          y: poser.y,
          heading: plan ? plan.heading : lineUpHeading(poser),
          moving: poser.walk !== null,
          gait: poser.walk,
          carry: paint,
          pose: poser.pose,
          aim,
          atMs,
          face: poser.face,
          mood: poser.walk === 'stomp' ? 'angry' : moodOfPose(poser.pose),
          carrying: poser.reach === 'pickUp',
          opacity: 1,
          deltaMs: at.deltaMs,
          timeMs: at.nowMs,
          still: at.still,
          reach: poser.reach && atMs !== undefined ? reachNow : null,
        })
        if (dog) {
          // Beside them, as in play: sat, or trotting on the spot beside the ones walking, wagging at
          // a hop.
          const heading = lineUpHeading(poser)
          heelOf(poser.x, poser.y, heading, dogNow)
          dogNow.heading = heading
          const trotting = poser.walk !== null && !at.still
          dogNow.moved = trotting ? (at.deltaMs * 2.5) / 1000 : 0
          dogNow.sit = poser.walk === null ? 1 : 0
          dogNow.wag = tailWag(at.nowMs, poser.pose === 'hop', trotting, at.still)
          dogNow.opacity = 1
          dogNow.deltaMs = at.deltaMs
          dogNow.still = at.still
          dog.update(dogNow)
        }
      }
    },
    poseCustomers(views, { current, hostState }, at) {
      // Moments and handed paint follow the host's own states, as hammering does: a guest's are
      // pieced together.
      const { moments, paint, leaving } = customerActs.update(hostState ?? current, at.nowMs)
      bursts = burstTracker.update(hostState ?? current)
      momentsPlaying = moments.size
      customerStates.clear()
      for (const customer of current.customers) customerStates.set(customer.id, customer)
      if (current.tick !== bearersTick) {
        bearersTick = current.tick
        bearers = paintBearers(current, config)
      }
      const gameMs = at.customerMs ?? at.nowMs
      // Dressed for the weather shown (5.2): none in high contrast, which shows a plain clear day.
      const { seed, number } = current.day
      dressDay.seed = seed
      dressDay.weather = contrast ? null : weatherShown(seed, number)
      dressDay.sunny = sunnyDay(seed, number)
      const live = new Set<string>()
      for (const view of views) {
        live.add(view.id)
        walkers.set(view.id, { id: view.id, x: view.x, y: view.y })
        let entry = customers.get(view.id)
        if (
          !entry ||
          entry.look !== view.look ||
          entry.dressedFor.seed !== dressDay.seed ||
          entry.dressedFor.weather !== dressDay.weather ||
          entry.dressedFor.sunny !== dressDay.sunny
        ) {
          removeCustomer(entry)
          // (Made of shapes made while loading: only the parts are new.)
          const dress = dressOf(view.id, view.look, dressDay)
          const dog = dress.dog && !contrast ? figures.dog(dress.dog.coat) : null
          entry = {
            figure: figures.customer(view.look, dress),
            look: view.look,
            dress,
            dressedFor: { ...dressDay },
            dog: dog && { figure: dog, walk: createDogWalk() },
            plan: newPlan(),
            lookAt: { x: 0, y: 0, z: BODY.headZ },
          }
          scene.add(entry.figure.group)
          if (dog) scene.add(dog.group)
          customers.set(view.id, entry)
        }
        const customer = customerStates.get(view.id)
        const { plan } = entry
        // Standing, they wait as their mood has them, each in their own time. In high contrast it's
        // held at the moment reduced motion shows, which still says the mood.
        let pose: PoseName = WAIT_POSES[view.mood]
        let atMs: number | undefined = contrast
          ? POSES[pose].stillMs
          : waitingMs(idOf(view.id), gameMs)
        let heading = headingOf(view.facingX, view.facingY)
        let aim: Aim | null = null
        let gait: Gait = 'stroll'
        let carry: readonly number[] | null = null
        // Leaving: served, off with a bounce and their paint; or heavily, having given up. (As the
        // hop and the paint, by the host's states: a guest's newest may have them off a moment sooner.)
        const exit = leaving.get(view.id)
        if (exit) {
          pose = 'rest'
          atMs = undefined
          gait = exit === 'happy' ? 'bouncy' : 'stomp'
          carry = exit === 'happy' ? (paint.get(view.id) ?? null) : null
        }
        const moment = moments.get(view.id)
        if (moment && at.still) customerActs.end(view.id)
        else if (moment) {
          pose = moment.kind
          atMs = at.nowMs - moment.startMs
          plan.aim.side =
            moment.kind === 'hop'
              ? hopArm(heading, carry?.length ?? 0, entry.dress.outfit.umbrella !== null)
              : 'right'
          aim = plan.aim
        } else if (customer?.phase === 'ordering' && customer.ordering) {
          // Ordering: at the register the player taking it stands at.
          const { playerId } = customer.ordering
          const taker = playerViews.find((p) => p.id === playerId)
          const player = current.players.find((p) => p.id === playerId)
          const register = player ? registerAt(current, player, config) : null
          if (register) {
            planOrdering(view, register, taker ?? null, plan)
            pose = 'order'
            atMs = undefined
            heading = plan.heading
            aim = plan.aim
          }
        } else if (
          thunderous &&
          !view.moving &&
          view.opacity === 1 &&
          (customer?.phase === 'queueing' || customer?.phase === 'waiting')
        ) {
          const flinch = flinchAt(idOf(view.id), gameMs, FLINCH.ms)
          if (flinch !== null) {
            pose = 'flinch'
            atMs = flinch
          }
        }
        // Heads turn to a player bringing their paint.
        let lookAt: WorldSpot | null = null
        for (const id of bearers.get(view.id) ?? NOBODY) {
          const player = playerViews.find((p) => p.id === id)
          if (!player || !comingWith(view, player)) continue
          entry.lookAt.x = player.x
          entry.lookAt.y = player.y
          lookAt = entry.lookAt
          break
        }
        entry.figure.update({
          x: view.x,
          y: view.y,
          heading,
          moving: view.moving,
          pose,
          aim,
          atMs,
          mood: view.mood,
          gait,
          carry,
          lookAt,
          carrying: false,
          opacity: view.opacity,
          deltaMs: at.deltaMs,
          timeMs: at.nowMs,
          still: at.still,
        })
        if (entry.dog && entry.dress.dog) {
          // It trots after them and sits at their heel, and wags as they're served and go.
          walked.x = view.x
          walked.y = view.y
          walked.facing = headingOf(view.facingX, view.facingY)
          walked.moving = view.moving
          const place = entry.dog.walk.step(walked, at.deltaMs, at.still)
          const happy = exit === 'happy' || moment?.kind === 'hop'
          Object.assign(dogNow, place)
          dogNow.wag = tailWag(at.nowMs, happy, place.moved > 0, at.still)
          dogNow.opacity = view.opacity
          dogNow.deltaMs = at.deltaMs
          dogNow.still = at.still
          entry.dog.figure.update(dogNow)
        }
      }
      for (const [id, entry] of customers) {
        if (live.has(id)) continue
        removeCustomer(entry)
        customers.delete(id)
        walkers.delete(id)
      }
    },
    carryOffset(id) {
      const figure = players.get(id)
      if (!figure) return null
      return heldOffset(figure.heading(), figure.held())
    },
    customerLift: (id) => customers.get(id)?.figure.lift() ?? 0,
    draw(frame) {
      if (prepared === 'soon') return false
      const { state } = frame
      const offsets = rattled(frame)
      const { phase } = state.day
      const resting = phase === 'beforeOpening' || phase === 'results'
      const step = fixedQuality() ?? watch.frame(frame.nowMs, resting, window.devicePixelRatio)
      // `vite dev` only: lets browser scripts (`scripts/perf-store.mjs`) see the quality in use.
      if (import.meta.env.DEV) canvas.dataset.quality = String(step)
      const level = QUALITY_STEPS[step]
      fit(frame.view, frame.camera, step)
      if (frame.highContrast !== contrast) {
        contrast = frame.highContrast
        canvas.style.filter = contrast ? CONTRAST_FILTER : ''
        renderer.setClearColor(contrast ? CONTRAST_BACKGROUND : PALETTE.background)
      }
      updateStock(state)
      updateCondition(state)
      // High contrast keeps the flat gauges over the store (`machineGauges.ts`), and only them.
      const withGauges = !contrast
      if (withGauges !== built) {
        built = withGauges
        gauges.show(built)
        for (const { gauge } of stations.values()) if (gauge) setShown(gauge, built)
      }
      const sinceDrawn = drawnMs === null ? 0 : Math.max(0, frame.nowMs - drawnMs)
      if (built) gauges.update(frame.readings, state.upgrades, frame.nowMs, frame.still)
      for (const [id, entry] of stations) {
        const offset = offsets.get(id)
        nudge(entry.root, entry.home, offset?.moveStation ? offset : undefined)
        const reading = built ? lidReading(frame.readings, id) : undefined
        const hammerer = hammerers.get(id)
        const hand = hammerer?.holding() ? hammerer.grip : null
        entry.hammer?.update(reading, sinceDrawn, frame.still, hand)
      }
      clock?.update(frame.clockHours, sinceDrawn, frame.still)
      // The wall of colours: as the host has it, in high contrast too (it's the store's own record).
      colorWall?.update(state.colorsSold, frame.nowMs, frame.still)
      updateDrips(frame)
      payoffs.begin()
      updateCans({ ...frame, offsets })
      updatePayments(frame)
      if (spareCan && spareCan.frames > 0 && --spareCan.frames === 0) {
        spareCan.model.group.visible = false
      }
      if (spareCustomers && spareCustomers.frames-- === 0) {
        for (const figure of spareCustomers.figures) figure.destroy()
        spareCustomers = null
      }
      updateCarried(state)
      updateRings(frame.marks)
      frame.doors.forEach(({ door, openness, sign }, i) => {
        const view = doors[i]
        if (!view) return
        const middle = door.x + door.width / 2
        const alpha = doorAlpha(openness)
        view.west.set(middle - 1 - openness, alpha, sign)
        view.east.set(middle + openness, alpha, sign)
      })
      updateSun(frame)
      // High contrast is for seeing clearly: no glow, beams or reflections.
      const mirrored = level.reflections && !contrast
      sunlight.group.visible = !contrast
      if (surroundings) surroundings.mesh.visible = !contrast
      if (street) street.group.visible = !contrast
      if (footprints && contrast) footprints.mesh.visible = false
      if (mirrored !== mirror.uMirrorOn.value > 0) redraw = true
      mirror.uMirrorOn.value = mirrored ? 1 : 0
      // High contrast keeps the ring on the floor instead (`planFloorMarks`).
      const focused = contrast ? undefined : stations.get(frame.focusStation ?? '')
      glow.update(
        focused?.station ?? null,
        focused?.root ?? null,
        frame.focusColor,
        frame.nowMs,
        frame.still
      )
      scene.updateMatrixWorld()
      drawGlints(frame.still)
      payoffs.end()
      crowd.update()
      fixtures.update()
      if (prepared === 'no') {
        prepared = 'soon'
        void post.prepare().then(() => {
          prepared = 'yes'
        })
        return false
      }
      // The shadows and the reflections each need the whole store drawn again, so they take turns: one
      // frame old, neither can be told apart from fresh. (Both at once after any change of view.)
      const fresh = redraw
      redraw = false
      turn = !turn
      renderer.shadowMap.needsUpdate = turn || fresh || !mirrored
      if (mirrored && building && surroundings && falling) {
        const { floor } = building
        const unseen = [floor, surroundings.mesh, sunlight.group, falling.group, glow.group]
        if (!turn || fresh) reflections.render(scene, eye, unseen)
        reflections.fit(eye)
      }
      post.setEffects(level.shade && !contrast, level.glow && !contrast)
      post.render()
      freeRetired()
      return true
    },
    destroy() {
      for (const free of retiring.splice(0)) free()
      for (const model of cans.values()) model.destroy()
      spareCan?.model.destroy()
      for (const figure of spareCustomers?.figures ?? []) figure.destroy()
      for (const shape of carriedShapes.values()) removeObject(shape)
      for (const figure of players.values()) figure.destroy()
      for (const entry of customers.values()) removeCustomer(entry)
      for (const { figure, dog } of posers) {
        figure.destroy()
        dog?.destroy()
      }
      for (const entry of stations.values()) {
        removeObject(entry.root)
        if (entry.gauge) removeObject(entry.gauge)
      }
      gauges.destroy()
      clock?.destroy()
      colorWall?.destroy()
      glow.destroy()
      for (const { west, east } of doors) {
        west.destroy()
        east.destroy()
      }
      for (const { group, line, fill } of rings) {
        removeObject(group)
        line.dispose()
        fill.dispose()
      }
      if (building) {
        removeObject(building.group)
        building.destroy()
      }
      surroundings?.destroy()
      falling?.destroy()
      street?.destroy()
      glowSign?.destroy()
      passers.destroy()
      footprints?.destroy()
      sunlight.destroy()
      reflections.destroy()
      post.destroy()
      pours.destroy()
      payoffs.destroy()
      dripViews.destroy()
      canModels.destroy()
      figures.destroy()
      crowd.destroy()
      fixtures.destroy()
      lights.destroy()
      pictures.destroy()
      materials.destroy()
      renderer.dispose()
      // Let the browser have the graphics context back at once (it allows only a few).
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
