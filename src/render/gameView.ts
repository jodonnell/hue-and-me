import {
  Application,
  ColorMatrixFilter,
  type ColorMatrix,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  type Ticker,
} from 'pixi.js'
import {
  CONFIG,
  createStoreLayout,
  findFocus,
  type Config,
  type GameState,
  type PlayerId,
  type StoreLayout,
  type DayPhase,
} from '@/src/sim'
import { createArtAtlas, type ArtAtlas } from './atlas'
import { CUSTOMER_RIG, PLAYER_RIG } from './characterRig'
import { createCharacterFigure, type CharacterFigure } from './characterViews'
import { type ArtKey, type CharacterLook, type DoorSign } from './artKeys'
import { canInFocus, orderCan, shelfCard } from './shelfCard'
import {
  cameraFromPlan,
  easeCamera,
  planCamera,
  unapplyCamera,
  NO_INSETS,
  type Camera,
  type CameraPlan,
  type CameraTargets,
  type Insets,
  type Rect,
} from './camera'
import { IN_STATION_DEPTH, createDepthSorter, type DepthSorter, type Footprint } from './depth'
import { createEffectViews } from './effectViews'
import { createLighting } from './lightViews'
import { AMBIENCE, easeAmbience, gradeMatrix, type Ambience } from './lighting'
import {
  customerInDoorway,
  doorAlpha,
  doorSign,
  doorWanted,
  entranceDoorways,
  planDecor,
  planLamps,
  slideDoor,
  type Doorway,
} from './storeDecor'
import { moneyFloats } from './deliveryViews'
import { createCustomerBadge, updateCustomerBadge, type CustomerBadge } from './customerBadges'
import {
  interpolateCustomers,
  interpolatePlayers,
  type CustomerView,
  type FrameSource,
  type PlayerView,
} from './interpolate'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from './iso'
import { isoCircleRadii } from './isoShapes'
import { createSupplyViews } from './supplyViews'
import { createSupplyStockViews } from './supplyStockViews'
import { prepareWords } from './words'
import { createMachineGauges } from './machineGauges'
import { mixerIcons } from './machineIcons'
import { PALETTE, mix, shade } from './palette'
import type { PingMarker } from './pingPlacement'
import { apronColor, createPingViews } from './pingViews'
import { createOrderBubbleViews } from './orderBubbleViews'
import { cameraTargets, playArea } from './playArea'
import { createShaker } from './screenShake'
import { highlightedCustomer } from './ticketHighlight'
import { planFloorMarks } from './three/floorMarks'
import { clockHoursBetween } from './wallClock'
import { createStore3d, type Store3d } from './three/store3d'
import type { Weather } from './three/weather'
import { ART_HEIGHTS } from './artHeights'
import {
  customerPose,
  planFloor,
  planObjects,
  planSlabEdges,
  markedFocus,
  planStationFronts,
  planStationMiddles,
  playerFootprint,
  playerPose,
  shelfSlotSpots,
} from './scene'
import { createCanViews, type StationView } from './canViews'
import { TICKET_ARROW_GAP, createFocusViews } from './focusViews'
import { createLabelViews } from './labelViews'
import { createNameLabel } from './pillLabels'

/*
 * The Pixi side of the renderer. `mountGameView` creates one Pixi `Application` inside a host
 * element and, every animation frame, reads the latest frame from its `FrameSource` and updates
 * sprites. Game rules never live here; everything it draws comes from simulation state.
 */

export interface GameViewOptions {
  source: FrameSource
  /** Name shown above each player. Defaults to "Player 1" / "Player 2". */
  playerNames?: Partial<Record<PlayerId, string>>
  /** Apron colour per player. Defaults to teal for p1 and orange for p2. */
  looks?: Partial<Record<PlayerId, CharacterLook>>
  /** The player at this screen, whose focus is highlighted. Default `p1`. */
  localPlayerId?: PlayerId
  /**
   * Whether to drop decorative motion (walk bobbing, the focus highlight's pulse and the bouncing
   * arrow), read every frame so it can change while the game runs. Default: off.
   */
  reducedMotion?: () => boolean
  /**
   * The order number of the ticket this player selected, read every frame: its customer gets a
   * ring and an arrow. Local only. Default: none.
   */
  highlightedOrder?: () => number | null
  /**
   * Whether this player zoomed out (the zoom key), read every frame: once the store is bigger
   * than the screen, the camera shows all of it instead of following them. Default: no.
   */
  zoomedOut?: () => boolean
  /**
   * The pings to mark (both players', fading out), read every frame: each gets a ring and a pin
   * in the store, and an arrow at the edge of the view while it's off screen. Default: none.
   */
  pings?: () => readonly PingMarker[]
  /**
   * Where the HTML HUD is, read every frame (canvas pixels): the bands along the edges the camera
   * keeps the play area out of (`insets`), and boxes it keeps the play area clear of while the
   * whole store is shown (`obstacles`, the corner panels). Return the same object until it
   * changes: the camera works out its place again for a new one (and eases there). Default: none.
   */
  hud?: () => HudSpace
  /**
   * Whether to draw the store in high contrast, read every frame: stronger contrast and color in
   * the store, a black background, and machine state tags black on white. Default: off.
   */
  highContrast?: () => boolean
  /**
   * Whether the view may shake when something goes wrong (see `screenShake.ts`), read every
   * frame; pass false with reduced motion. Default: off.
   */
  screenShake?: () => boolean
  /**
   * Draw the store flat, as PixiJS sprites, instead of in 3D with three.js (also what happens if
   * three.js can't start). Default: in 3D.
   */
  flat?: boolean
  /**
   * The step of `QUALITY_STEPS` (`three/quality.ts`) to draw the 3D store at, read every frame, or
   * `null` to go by how quick the frames are. Default: by the frames.
   */
  quality?: () => number | null
  /** The weather outside the 3D store, every day. Default: each day's own (`weatherOn`). */
  weather?: Weather | null
  /** Lines up people in every pose and face there is in the 3D store. Default: no. */
  poses?: boolean
  config?: Config
}

/** The room the HUD takes up on screen (see `GameViewOptions.hud`). */
export interface HudSpace {
  insets: Insets
  obstacles: readonly Rect[]
}

export interface GameView {
  /** Settles once the store has been drawn, or the view destroyed (or rejects if Pixi can't start, e.g. without WebGL). */
  readonly ready: Promise<void>
  /** Stops drawing and removes the canvas. Safe to call at any time, any number of times. */
  destroy(): void
}

const DEFAULT_NAMES: Record<PlayerId, string> = { p1: 'Player 1', p2: 'Player 2' }
const NO_HUD: HudSpace = { insets: NO_INSETS, obstacles: [] }
const DEFAULT_LOOKS: Record<PlayerId, CharacterLook> = { p1: 'teal', p2: 'orange' }

/** Canvas pixels kept clear around the store when the camera fits it to the window. */
const CAMERA_MARGIN = 24
/** World pixels the high-contrast filter reaches past the building (characters at the walls). */
const FILTER_PADDING = 96
/** The background, in high contrast. */
const HIGH_CONTRAST_BACKGROUND = 0x000000
/** How quickly the following camera catches up with its player, in ms (about two thirds). */
const CAMERA_SMOOTHING_MS = 140
/** The followed point is this far above the player's feet, in world pixels (their middle). */
const CAMERA_FOCUS_LIFT = 50
/** An angry customer's badge rocks this far (radians) at this speed (radians per millisecond). */
const ANGRY_ROCK = 0.18
const ANGRY_ROCK_SPEED = 0.02
/** Canvas pixels between the top of a customer's order bubble and the arrow's tip over it. */
const BUBBLE_ARROW_GAP = 4

export function mountGameView(host: HTMLElement, options: GameViewOptions): GameView {
  const app = new Application()
  let destroyed = false
  let stopScene: (() => void) | null = null
  let onDrawn = () => {}
  const drawn = new Promise<void>((resolve) => (onDrawn = resolve))

  const ready = app
    .init({
      resizeTo: host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      background: PALETTE.background,
      // See-through over the 3D store; `startScene` fills it in when drawing the store flat.
      backgroundAlpha: 0,
      preference: 'webgl',
    })
    .then(
      () => {
        if (destroyed) {
          // Unmounted while Pixi was starting (e.g. React StrictMode's double mount).
          app.destroy(true, { children: true })
          return
        }
        host.appendChild(app.canvas)
        stopScene = startScene(app, host, options, onDrawn)
        return drawn
      },
      (error: unknown) => {
        // Pixi couldn't start (e.g. no WebGL): free whatever it set up before failing.
        try {
          app.destroy(true, { children: true })
        } catch {
          // A half-built app may not destroy cleanly; the original error is what matters.
        }
        throw error
      }
    )

  return {
    ready,
    destroy() {
      if (destroyed) return
      destroyed = true
      onDrawn()
      if (stopScene) {
        stopScene()
        stopScene = null
      }
    },
  }
}

interface PlayerSprites {
  /** The figure's root, at the feet (depth-sorted). */
  body: Container
  figure: CharacterFigure
  label: Container
  /** Where a carried can goes, and whether behind the body (facing away) or in front. */
  carryOffset: { dx: number; dy: number; behind: boolean }
}

interface CustomerSprites {
  body: Container
  figure: CharacterFigure
  badge: CustomerBadge
}

/** A doorway's two sliding leaves and how open they are (0 shut .. 1 open). */
interface DoorView {
  door: Doorway
  west: Sprite
  east: Sprite
  sign: DoorSign
  openness: number
  /** The leaves' depth footprints, moved with them. */
  westFootprint: Footprint
  eastFootprint: Footprint
}

/** The leaves' depth footprint across the doorway's row (behind the wall they slide into). */
const DOOR_LEAF_ROWS = { minY: 0.4, maxY: 0.5 }

/** The 3D store under the labels, or `null` to draw it flat (asked to, or three.js can't start). */
function startStore3d(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  options: GameViewOptions,
  setup: Parameters<typeof createStore3d>[1]
): Store3d | null {
  if (options.flat) return null
  try {
    const store3d = createStore3d(host, setup)
    // The labels' canvas goes over it.
    canvas.style.position = 'absolute'
    canvas.style.inset = '0'
    host.appendChild(canvas)
    return store3d
  } catch (error) {
    console.warn('The 3D store could not start; drawing it flat.', error)
    return null
  }
}

/** Starts drawing, calling `onDrawn` after every frame with the store in it. Returns how to stop. */
function startScene(
  app: Application,
  host: HTMLElement,
  options: GameViewOptions,
  onDrawn: () => void
): () => void {
  const config = options.config ?? CONFIG
  const names = { ...DEFAULT_NAMES, ...options.playerNames }
  const looks = { ...DEFAULT_LOOKS, ...options.looks }
  prepareWords(app.renderer)
  const reducedMotion = options.reducedMotion ?? (() => false)
  let still = false

  const store3d = startStore3d(host, app.canvas, options, {
    config,
    looks,
    quality: options.quality,
    weather: options.weather,
    poses: options.poses,
  })
  // See-through over the 3D store (which has its own background): clear to nothing, black too, since
  // the browser adds a see-through canvas's colour to what's under it.
  // (The alpha goes last: setting a colour makes it solid again.)
  if (store3d) app.renderer.background.color = 0x000000
  app.renderer.background.alpha = store3d ? 0 : 1
  const atlas = createArtAtlas(app.renderer, store3d !== null)

  // The world container is the camera: it is scaled and moved to fit the store in the canvas.
  const world = new Container()
  // The store under its labels (one container, so high contrast filters it in one pass).
  const storeLayer = new Container()
  const floorLayer = new Container()
  const focusFloorLayer = new Container()
  const objectLayer = new Container({ sortableChildren: true })
  const labelLayer = new Container({ sortableChildren: true })
  // Faked lighting: sunlight and wall shadow on the floor, lamp glows over the store, and a
  // vignette and leaves over the whole view (under the speech bubbles).
  const lighting = createLighting(app.renderer)
  // The wall lamps hang over their own glow (high on the back walls, in front of nothing).
  const lampLayer = new Container()
  storeLayer.addChild(
    floorLayer,
    lighting.floor,
    focusFloorLayer,
    objectLayer,
    lighting.lights,
    lampLayer,
    lighting.bulbs
  )
  // In 3D the flat store isn't drawn, but its sprites still say where things are on screen, which
  // is what the labels over them go by.
  storeLayer.renderable = store3d === null
  world.addChild(storeLayer, labelLayer)
  const localId = options.localPlayerId ?? 'p1'
  // Over the store, outside the camera: the customers' order bubbles; over them the arrows and
  // ping pins (in world pixels: moved with the camera like `world`), so a bubble stacked above a
  // customer never hides what points at them; then the arrows to pings off screen.
  const bubbleLayer = new Container()
  const markLayer = new Container()
  const screenLayer = new Container()
  app.stage.addChild(world, lighting.ambient, bubbleLayer, markLayer, screenLayer)
  const bubbles = createOrderBubbleViews(bubbleLayer, config)
  // Each customer's bubble this frame: its top middle on screen (their badge hides meanwhile).
  let bubbleTops = new Map<string, { x: number; y: number }>()
  const pingMarkers = options.pings ?? (() => [])
  const pings = createPingViews({
    floorLayer: focusFloorLayer,
    labelLayer: markLayer,
    screenLayer,
    names,
    looks,
    config,
  })

  let layout: StoreLayout | null = null
  let statics: { sprite: Sprite; footprint: Footprint }[] = []
  let stationSprites = new Map<string, StationView>()
  let depthSorter: DepthSorter = createDepthSorter([])
  const players = new Map<PlayerId, PlayerSprites>()
  const customers = new Map<string, CustomerSprites>()
  const cans = createCanViews(objectLayer, setFrame)
  // The spots on the shelves where cans go, one Graphics per shelf (rebuilt with the layout).
  // One per tier of a tall shelf (its upper marks go over its upper board).
  let shelfMarks: { stationId: string; tier: number; marks: Graphics }[] = []
  // The shelf card, mixer icons and money floats.
  const labels = createLabelViews(labelLayer)
  // Lid station progress and blows, the shaker's clock and shaking.
  const gauges = createMachineGauges(labelLayer, config)
  const supplies = createSupplyViews(labelLayer, objectLayer, config)
  // 6.5: the cans, tubs, canisters and cases standing on the supplies, following their stock.
  const stockViews = createSupplyStockViews(objectLayer, config)
  // Sparks, checkmarks, bouncing cans and paint pouring.
  const effects = createEffectViews(labelLayer, config, { pours: store3d === null })
  // The front door's sliding glass leaves.
  let doors: DoorView[] = []

  // The local player's focus, the selected ticket's customer and paint, and the tutorial's
  // targets.
  const marks = createFocusViews({
    floorLayer: focusFloorLayer,
    markLayer,
    localId,
    scene: {
      station: (id) => stationSprites.get(id),
      customer: (id) => customers.get(id),
      markPoint,
      highlightStock: (id, filter) => stockViews.highlight(id, filter),
      still: () => still,
      builtGauges: () => store3d !== null && !contrastOn,
    },
  })
  const highlightedOrder = options.highlightedOrder ?? (() => null)
  let lastState: GameState | null = null
  let viewW = -1
  let viewH = -1
  let camera: Camera | null = null
  const zoomedOut = options.zoomedOut ?? (() => false)
  const hudSpace = options.hud ?? (() => NO_HUD)
  // The starting store's size: the camera shows the store at the scale that fits it, however
  // big the expansions make it.
  const homeLayout = createStoreLayout(config.store)
  const home = { ...cameraTargets(homeLayout), area: playArea(homeLayout).polygon }
  // The camera's targets for the current layout (worked out with it).
  let targets: typeof home | null = null
  // The camera's plan (`planCamera`) and what it was worked out for: the targets, the view's
  // size and the HUD; worked out again only when one of them changes.
  let plan: { for: [typeof home, number, number, HudSpace]; plan: CameraPlan } | null = null
  // High contrast: a stronger, more colorful store under the labels, on black.
  const highContrast = options.highContrast ?? (() => false)
  const contrastFilter = new ColorMatrixFilter()
  contrastFilter.contrast(0.35, false)
  contrastFilter.saturate(0.25, true)
  // Normally a warm grade over the store: whites turn cream and the colours richer, as if lit by
  // the warm lamps (high contrast turns it off).
  // The grade follows the time of day (`AMBIENCE`): morning, open, dusk, the lights out.
  const warmFilter = new ColorMatrixFilter()
  let ambience: Ambience = { ...AMBIENCE.beforeOpening }
  let gradeKey = ''
  function updateAmbience(phase: DayPhase, deltaMs: number): void {
    ambience = easeAmbience(ambience, AMBIENCE[phase], deltaMs, still)
    const matrix = gradeMatrix(ambience)
    const key = matrix.map((n) => n.toFixed(3)).join(',')
    if (key !== gradeKey) {
      gradeKey = key
      warmFilter.matrix = matrix as ColorMatrix
      warmFilter.saturate(0.12, true)
    }
    lighting.setAmbience(ambience)
    store3d?.setAmbience(ambience)
    // The lamps' bulbs go dark with their glow (at lights out).
    lampLayer.tint = mix(0x4a4d5e, 0xffffff, Math.min(1, ambience.lamps))
  }
  updateAmbience('beforeOpening', 0)
  storeLayer.filters = [warmFilter]
  let contrastOn = false
  const shakeOn = options.screenShake ?? (() => false)
  const shaker = createShaker()

  function buildLayout(next: StoreLayout): void {
    layout = next
    store3d?.build(next)
    for (const child of floorLayer.removeChildren()) child.destroy()
    for (const { sprite } of statics) sprite.destroy()
    for (const { front, middle } of stationSprites.values()) {
      front?.destroy()
      middle?.destroy()
    }
    floorLayer.addChild(drawSlabEdges(next))
    for (const plan of planFloor(next)) {
      const p = worldToScreen(plan.x, plan.y)
      floorLayer.addChild(placeSprite(atlas, plan.key, p.x, p.y))
    }
    // Walls, stations, and the posters and signs on the back walls.
    const plans = [...planObjects(next), ...planDecor(next)]
    lighting.build(next)
    for (const child of lampLayer.removeChildren()) child.destroy()
    for (const lamp of planLamps(next)) {
      const p = worldToScreen(lamp.footprint.minX, lamp.footprint.minY)
      lampLayer.addChild(placeSprite(atlas, lamp.key, p.x, p.y))
    }
    statics = plans.map((plan) => {
      const p = worldToScreen(plan.footprint.minX, plan.footprint.minY)
      const sprite = placeSprite(atlas, plan.key, p.x, p.y)
      objectLayer.addChild(sprite)
      return { sprite, footprint: plan.footprint }
    })
    stationSprites = new Map()
    const fronts = new Map(planStationFronts(next).map((f) => [f.stationId, f.key]))
    const middles = new Map(planStationMiddles(next).map((f) => [f.stationId, f.key]))
    for (const station of next.stations) {
      const index = plans.findIndex((plan) => plan.id === `station-${station.id}`)
      if (index < 0) continue
      const sprite = statics[index].sprite
      const frontKey = fronts.get(station.id)
      const front = frontKey ? placeSprite(atlas, frontKey, sprite.x, sprite.y) : null
      if (front) objectLayer.addChild(front)
      const middleKey = middles.get(station.id)
      const middle = middleKey ? placeSprite(atlas, middleKey, sprite.x, sprite.y) : null
      if (middle) objectLayer.addChild(middle)
      stationSprites.set(station.id, {
        station,
        sprite,
        front,
        middle,
        base: { x: sprite.x, y: sprite.y },
      })
    }
    for (const { marks } of shelfMarks) marks.destroy()
    shelfMarks = []
    const { rx, ry } = isoCircleRadii(0.16)
    for (const { stationId, tier, spot } of shelfSlotSpots(next)) {
      let entry = shelfMarks.find((m) => m.stationId === stationId && m.tier === tier)
      if (!entry) {
        entry = { stationId, tier, marks: new Graphics() }
        objectLayer.addChild(entry.marks)
        shelfMarks.push(entry)
      }
      const p = worldToScreen(spot.x, spot.y, spot.z)
      entry.marks
        .ellipse(p.x, p.y, rx, ry)
        .stroke({ width: 2, color: shade(PALETTE.wood, 0.3), alpha: 0.8 })
    }
    for (const view of doors) {
      view.west.destroy()
      view.east.destroy()
    }
    doors = entranceDoorways(next).map((door) => {
      const west = placeSprite(atlas, 'door/front/closed', 0, 0)
      const east = placeSprite(atlas, 'door/front/plain', 0, 0)
      objectLayer.addChild(west, east)
      const row = { minY: door.y + DOOR_LEAF_ROWS.minY, maxY: door.y + DOOR_LEAF_ROWS.maxY }
      return {
        door,
        west,
        east,
        sign: 'closed' as DoorSign,
        openness: 0,
        westFootprint: { minX: 0, maxX: 0, ...row },
        eastFootprint: { minX: 0, maxX: 0, ...row },
      }
    })
    marks.resetFocus() // redraw the focus highlight against the new layout
    // Walls and stations never move, so their relations are worked out once per layout.
    depthSorter = createDepthSorter(statics.map((st) => st.footprint))
    targets = { ...cameraTargets(next), area: playArea(next).polygon }
    // The filter's area (in world pixels): the building with room around it, so it isn't
    // measured every frame.
    const { x, y, width, height } = targets.bounds
    storeLayer.filterArea = new Rectangle(
      x - FILTER_PADDING,
      y - FILTER_PADDING,
      width + 2 * FILTER_PADDING,
      height + 2 * FILTER_PADDING
    )
    viewW = -1 // refit the camera to the new size
  }

  /** Switches high contrast on or off (see `GameViewOptions.highContrast`). */
  function updateContrast(on: boolean): void {
    if (on === contrastOn) return
    contrastOn = on
    storeLayer.filters = on ? [contrastFilter] : [warmFilter]
    lighting.setEnabled(!on)
    if (!store3d) {
      app.renderer.background.color = on ? HIGH_CONTRAST_BACKGROUND : PALETTE.background
    }
  }

  /**
   * Moves the camera (the Store spec): fitting the whole store, or once the store has grown
   * bigger than that, following the local player (`focus`, in tiles) at the starting store's
   * scale, easing after them (snapping with reduced motion, a new layout or a new window size).
   */
  function updateCamera(
    next: StoreLayout,
    focus: { x: number; y: number } | null,
    deltaMs: number,
    nowMs: number
  ): void {
    const { width, height } = app.screen
    const hud = hudSpace()
    // A new window size snaps the camera to its new place; a new HUD (the UI scale, the info
    // panel opening or folding) eases it there.
    const resized = width !== viewW || height !== viewH
    viewW = width
    viewH = height
    const map = targets ?? { ...cameraTargets(next), area: playArea(next).polygon }
    const aim: CameraTargets = {
      map: map.bounds,
      mapPlay: map.play,
      mapArea: map.area,
      home: home.bounds,
      homePlay: home.play,
      homeArea: home.area,
      view: { width, height },
      margin: CAMERA_MARGIN,
      insets: hud.insets,
      obstacles: hud.obstacles,
    }
    const key: [typeof home, number, number, HudSpace] = [map, width, height, hud]
    if (!plan || plan.for.some((part, i) => part !== key[i])) {
      plan = { for: key, plan: planCamera(aim) }
    }
    const point = focus ? worldToScreen(focus.x, focus.y, CAMERA_FOCUS_LIFT) : null
    const target = cameraFromPlan(plan.plan, aim, point, zoomedOut()).camera
    camera = easeCamera(camera, target, deltaMs, {
      snap: still || resized,
      smoothingMs: CAMERA_SMOOTHING_MS,
    })
    // A shake moves the view for a moment, not the camera (pings' edge arrows ignore it).
    const shake = lastState ? shaker.update(lastState, nowMs, shakeOn() && !still) : { x: 0, y: 0 }
    world.scale.set(camera.scale)
    world.position.set(camera.offsetX + shake.x, camera.offsetY + shake.y)
    markLayer.scale.copyFrom(world.scale)
    markLayer.position.copyFrom(world.position)
  }

  function playerSprites(id: PlayerId): PlayerSprites {
    let entry = players.get(id)
    if (!entry) {
      const figure = createCharacterFigure(objectLayer, atlas, PLAYER_RIG)
      const label = createNameLabel(names[id], looks[id])
      labelLayer.addChild(label)
      entry = { body: figure.root, figure, label, carryOffset: figure.carryOffset() }
      players.set(id, entry)
    }
    return entry
  }

  function updatePlayer(view: PlayerView, carrying: boolean, ticker: Ticker): void {
    const entry = playerSprites(view.id)
    const pose = playerPose(looks[view.id], view.facingX, view.facingY)
    const p = worldToScreen(view.x, view.y)
    entry.figure.update({
      x: p.x,
      y: p.y,
      figure: pose.key,
      view: pose.view,
      flip: pose.flip,
      carry: carrying ? (pose.view === 'front' ? 'front' : 'back') : 'none',
      moving: view.moving,
      deltaMs: ticker.deltaMS,
      timeMs: ticker.lastTime,
      still,
    })
    // In 3D things are held out in front, whichever of the eight ways they face.
    entry.carryOffset = store3d?.carryOffset(view.id) ?? entry.figure.carryOffset()
    const bob = entry.figure.bob()
    entry.label.position.set(p.x, p.y - ART_HEIGHTS.nameLabel - bob)
    // Nearer players' labels overlap further ones'.
    entry.label.zIndex = p.y
  }

  /** Draws each customer (body, mood badge, order tag) and removes those who are gone. */
  function updateCustomers(list: readonly CustomerView[], ticker: Ticker): Container[] {
    const seen = new Set<string>()
    const bodies: Container[] = []
    for (const view of list) {
      seen.add(view.id)
      let entry = customers.get(view.id)
      if (!entry) {
        const figure = createCharacterFigure(objectLayer, atlas, CUSTOMER_RIG)
        const badge = createCustomerBadge()
        labelLayer.addChild(badge.root)
        entry = { body: figure.root, figure, badge }
        customers.set(view.id, entry)
      }
      const pose = customerPose(view.look, view.facingX, view.facingY)
      const p = worldToScreen(view.x, view.y)
      entry.figure.update({
        x: p.x,
        y: p.y,
        figure: pose.key,
        view: pose.view,
        flip: pose.flip,
        carry: 'none',
        moving: view.moving,
        deltaMs: ticker.deltaMS,
        timeMs: ticker.lastTime,
        still,
      })
      const bob = entry.figure.bob()
      entry.body.alpha = view.opacity
      entry.badge.root.alpha = view.opacity
      updateCustomerBadge(entry.badge, view.mood, view.patience, view.orderNumber)
      entry.badge.root.position.set(p.x, p.y - ART_HEIGHTS.customerBadge - bob)
      entry.badge.root.rotation =
        view.mood === 'angry' && !still
          ? Math.sin(ticker.lastTime * ANGRY_ROCK_SPEED) * ANGRY_ROCK
          : 0
      entry.badge.root.zIndex = p.y
      bodies.push(entry.body)
    }
    for (const [id, entry] of customers) {
      if (seen.has(id)) continue
      entry.figure.destroy()
      entry.badge.root.destroy({ children: true })
      customers.delete(id)
    }
    return bodies
  }

  /**
   * Slides a doorway's leaves open while customers come and go (jumping with reduced motion, and
   * already open for anyone in the doorway), each one tile wide, into the wall on its side,
   * fading as they open so they don't hide customers just inside; turns the sign to open or
   * closed.
   */
  function updateDoor(view: DoorView, state: GameState, deltaMs: number): void {
    const { door } = view
    view.openness = customerInDoorway(state, door, config)
      ? 1
      : slideDoor(view.openness, doorWanted(state, door, config), deltaMs, still)
    const alpha = doorAlpha(view.openness)
    view.west.alpha = alpha
    view.east.alpha = alpha
    const sign = doorSign(state)
    if (sign !== view.sign) {
      view.sign = sign
      setFrame(view.west, `door/front/${sign}`)
    }
    const middle = door.x + door.width / 2
    const westU = middle - 1 - view.openness
    const eastU = middle + view.openness
    // As `worldToScreen(u, door.y)`, without allocating each frame.
    view.west.position.set(
      ((westU - door.y) * TILE_WIDTH) / 2,
      ((westU + door.y) * TILE_HEIGHT) / 2
    )
    view.east.position.set(
      ((eastU - door.y) * TILE_WIDTH) / 2,
      ((eastU + door.y) * TILE_HEIGHT) / 2
    )
    view.westFootprint.minX = westU
    view.westFootprint.maxX = westU + 1
    view.eastFootprint.minX = eastU
    view.eastFootprint.maxX = eastU + 1
  }

  /**
   * Where an arrow pointing at a customer goes (its tip, in world pixels): over their order
   * bubble while it shows (6.6), else over their badge.
   */
  function markPoint(id: string, entry: CustomerSprites): { x: number; y: number } {
    return (
      bubbleTopWorld(id) ?? {
        x: entry.badge.root.x,
        y: entry.badge.root.y - TICKET_ARROW_GAP,
      }
    )
  }

  /** Just over a customer's order bubble, in world pixels, or `null` without one. */
  function bubbleTopWorld(id: string): { x: number; y: number } | null {
    const top = bubbleTops.get(id)
    if (!top || !camera) return null
    const p = unapplyCamera(camera, top)
    return { x: p.x, y: p.y - BUBBLE_ARROW_GAP / camera.scale }
  }

  function update(ticker: Ticker): void {
    still = reducedMotion()
    updateContrast(highContrast())
    const frame = options.source.getFrame()
    lastState = frame.current
    if (frame.current.layout !== layout) buildLayout(frame.current.layout)

    const views = interpolatePlayers(frame, config)
    const self = views.find((v) => v.id === localId)
    updateCamera(
      frame.current.layout,
      self ? { x: self.x, y: self.y } : null,
      ticker.deltaMS,
      ticker.lastTime
    )
    lighting.update(app.screen.width, app.screen.height, ticker.lastTime, still)
    updateAmbience(frame.current.day.phase, ticker.deltaMS)
    const halfSize = config.playerHalfSize / config.positionScale
    const carriers = new Set<PlayerId>()
    for (const can of frame.current.cans) {
      if (can.location.kind === 'player') carriers.add(can.location.playerId)
    }
    for (const p of frame.current.players) if (p.carrying !== null) carriers.add(p.id)
    // In 3D the gauges are built into the machines, but for high contrast's (and the shaker's seconds).
    // (Read before the people are posed: a hammering arm swings by them.)
    const built = store3d !== null && !contrastOn
    const offsets = gauges.update(frame.current, ticker.lastTime, ticker.deltaMS, still, built)
    const { previous, current } = frame
    /** The tick the customers and orders are drawn at. */
    const ordersTick =
      frame.ordersTick ?? previous.tick + (current.tick - previous.tick) * frame.alpha
    const pose = {
      deltaMs: ticker.deltaMS,
      nowMs: ticker.lastTime,
      still,
      readings: built ? gauges.readings : null,
      customerMs: (ordersTick * 1000) / config.tickRate,
    }
    store3d?.posePlayers(views, carriers, frame, pose)
    for (const view of views) updatePlayer(view, carriers.has(view.id), ticker)
    for (const [id, entry] of players) {
      const visible = views.some((v) => v.id === id)
      entry.body.visible = visible
      // The "You" / partner name tags over the players are hidden (playtest: distracting).
      entry.label.visible = false
    }

    // Depth: every solid object and player, sorted back to front by footprint.
    const movers: Footprint[] = []
    const moverSprites: Container[] = []
    for (const view of views) {
      moverSprites.push(playerSprites(view.id).body)
      movers.push(playerFootprint(view.x, view.y, halfSize))
    }
    const customerViews = interpolateCustomers(frame, config)
    const customerBodies = updateCustomers(customerViews, ticker)
    store3d?.poseCustomers(customerViews, frame, pose)
    customerViews.forEach((view, index) => {
      moverSprites.push(customerBodies[index])
      movers.push(playerFootprint(view.x, view.y, halfSize))
    })
    for (const view of doors) {
      updateDoor(view, frame.current, ticker.deltaMS)
      moverSprites.push(view.west, view.east)
      movers.push(view.westFootprint, view.eastFootprint)
    }
    lighting.updateSun(doors)
    const hud = hudSpace()
    bubbleTops = bubbles.update({
      state: current,
      now: ordersTick,
      customers: customerViews,
      camera,
      view: { width: app.screen.width, height: app.screen.height },
      insets: hud.insets,
      obstacles: hud.obstacles,
      self: () => {
        const sprites = self ? players.get(localId) : undefined
        if (!sprites?.body.visible) return null
        const { x, y, width, height } = sprites.body.getBounds()
        return { x, y, width, height }
      },
      holder: self ? localId : null,
      time: ticker.lastTime,
      still,
      highContrast: contrastOn,
    })
    for (const [id, entry] of customers) entry.badge.root.visible = !bubbleTops.has(id)
    pings.update({
      markers: pingMarkers(),
      state: frame.current,
      customers: customerViews,
      camera,
      view: { width: app.screen.width, height: app.screen.height },
      time: ticker.lastTime,
      still,
      customerTop: bubbleTopWorld,
    })
    const ticket = highlightedCustomer(customerViews, highlightedOrder())
    marks.updateTicket(ticket, ticker.lastTime)
    // (In 3D nothing that's sorted is seen.)
    if (!store3d) {
      depthSorter.order(movers).forEach((index, rank) => {
        const sprite =
          index < statics.length ? statics[index].sprite : moverSprites[index - statics.length]
        sprite.zIndex = rank
      })
    }
    for (const entry of players.values()) entry.figure.syncDepth()
    for (const entry of customers.values()) entry.figure.syncDepth()

    for (const { station, sprite, front, middle, base } of stationSprites.values()) {
      const offset = offsets.get(station.id)
      const moved = offset?.moveStation ? offset : undefined
      sprite.position.set(base.x + (moved?.dx ?? 0), base.y + (moved?.dy ?? 0))
      if (front) {
        // Over the station's cans, under whatever is in front of the station.
        front.position.copyFrom(sprite.position)
        front.zIndex = sprite.zIndex + IN_STATION_DEPTH.front
      }
      if (middle) {
        // A tall shelf's upper board: over its lower cans, under its upper ones.
        middle.position.copyFrom(sprite.position)
        middle.zIndex = sprite.zIndex + IN_STATION_DEPTH.middle
      }
    }
    // The shelf spots sit on the shelf, under its cans.
    for (const { stationId, tier, marks } of shelfMarks) {
      marks.zIndex =
        (stationSprites.get(stationId)?.sprite.zIndex ?? 0) +
        (tier > 0 ? IN_STATION_DEPTH.upperMarks : IN_STATION_DEPTH.marks)
    }
    cans.update(frame.current.cans, offsets, {
      player: (id) => players.get(id),
      station: (id) => stationSprites.get(id),
    })
    // (In 3D it would be drawn anew with every drop poured, unseen: no label goes by it.)
    if (!store3d) {
      stockViews.update(frame.current, (id) => {
        const sprite = stationSprites.get(id)?.sprite
        return sprite ? { x: sprite.x, y: sprite.y, zIndex: sprite.zIndex } : undefined
      })
    }
    supplies.update(
      frame.current,
      (id) => {
        const entry = players.get(id)
        if (!entry?.body.visible) return undefined
        return {
          x: entry.body.x + entry.carryOffset.dx,
          y: entry.body.y + entry.carryOffset.dy,
          zIndex: entry.body.zIndex,
          behind: entry.carryOffset.behind,
        }
      },
      contrastOn
    )
    effects.update(frame.current, ticker.lastTime, still, contrastOn, (id) => cans.sprite(id))
    const focus =
      frame.focus !== undefined ? frame.focus : findFocus(frame.current, localId, config)
    const shown = shelfCard(frame.current, focus, config)
    labels.updateShelfCard(shown, (id) => cans.sprite(id))
    // The can in focus has the focus arrow (and on a shelf the card) there already.
    const wanted = orderCan(frame.current, highlightedOrder(), config)
    const pointAt = wanted && !canInFocus(wanted, focus) ? cans.sprite(wanted.id) : undefined
    marks.updateCanArrow(pointAt, ticker.lastTime)
    labels.updateMixerIcons(mixerIcons(frame.current, config), (id) => stationSprites.get(id))
    labels.updateMoneyFloats(moneyFloats(frame.current, frame.alpha, config), still)
    // 6.1: only where Interact would do something; a spot that only says why not gets no mark
    // (the HUD still shows the reason).
    const marked = markedFocus(focus)
    marks.updateFocus(marked, ticker.deltaMS)
    marks.updateTutorial(frame.current, marked, ticker.lastTime)
    const drawn = store3d?.draw({
      state: frame.current,
      camera: { scale: world.scale.x, offsetX: world.x, offsetY: world.y },
      view: { width: app.screen.width, height: app.screen.height },
      doors,
      offsets,
      readings: gauges.readings,
      marks: planFloorMarks({
        state: frame.current,
        customers: customerViews,
        focus: marked,
        ticket,
        pings: pingMarkers(),
        pingColor: (from) => apronColor(looks[from]),
        localId,
        stationRing: contrastOn,
        nowMs: ticker.lastTime,
        still,
        config,
      }),
      focusStation: marked?.stationId ?? null,
      focusColor: marked?.action === 'confirmDispose' ? PALETTE.focusWarning : PALETTE.focus,
      clockHours: clockHoursBetween(previous.day, current.day, frame.alpha, config),
      highContrast: contrastOn,
      still,
      nowMs: ticker.lastTime,
      gameMs: pose.customerMs,
    })
    if (drawn !== false) onDrawn()
  }

  function setFrame(sprite: Sprite, key: ArtKey): void {
    const frame = atlas.frame(key)
    sprite.texture = frame.texture
    sprite.anchor.set(frame.anchor.x, frame.anchor.y)
  }

  app.ticker.add(update)
  return () => {
    app.ticker.remove(update)
    gauges.destroy()
    supplies.destroy()
    stockViews.destroy()
    effects.destroy()
    pings.destroy()
    bubbles.destroy()
    labels.destroy()
    cans.destroy()
    shelfMarks = []
    lighting.destroy()
    store3d?.destroy()
    app.destroy(true, { children: true })
    marks.destroy()
    contrastFilter.destroy()
    warmFilter.destroy()
    atlas.destroy()
  }
}

/** Depth of the floor slab's edge below the floor, in world pixels. */
const SLAB_DEPTH = 18

/** The sides of the building's floor slab (`planSlabEdges`), under the floor tiles. */
function drawSlabEdges(layout: StoreLayout): Graphics {
  const g = new Graphics()
  for (const edge of planSlabEdges(layout)) {
    const { x, y } = edge
    const [a, b] =
      edge.face === 'south'
        ? [
            { x, y: y + 1 },
            { x: x + 1, y: y + 1 },
          ]
        : [
            { x: x + 1, y },
            { x: x + 1, y: y + 1 },
          ]
    const corners = [
      worldToScreen(a.x, a.y),
      worldToScreen(b.x, b.y),
      worldToScreen(b.x, b.y, -SLAB_DEPTH),
      worldToScreen(a.x, a.y, -SLAB_DEPTH),
    ]
    const color = edge.face === 'south' ? PALETTE.slab : shade(PALETTE.slab, 0.18)
    g.poly(corners.flatMap((c) => [c.x, c.y])).fill(color)
    g.moveTo(corners[0].x, corners[0].y)
      .lineTo(corners[1].x, corners[1].y)
      .stroke({ width: 2, color: PALETTE.ledgeTop, alpha: 0.8 })
  }
  return g
}

function placeSprite(atlas: ArtAtlas, key: ArtKey, x: number, y: number): Sprite {
  const frame = atlas.frame(key)
  const sprite = new Sprite({ texture: frame.texture, anchor: frame.anchor })
  sprite.position.set(x, y)
  return sprite
}
