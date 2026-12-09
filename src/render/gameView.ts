import {
  Application,
  ColorMatrixFilter,
  type ColorMatrix,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  type Ticker,
} from 'pixi.js'
import {
  CONFIG,
  createStoreLayout,
  findFocus,
  tutorialTargets,
  type Can,
  type Config,
  type Focus,
  type GameState,
  type PlayerId,
  type Station,
  type StoreLayout,
  type DayPhase,
} from '@/src/sim'
import { createPlaceholderAtlas, type ArtAtlas } from './atlas'
import { canKey, type ArtKey, type CharacterLook, type DoorSign } from './artKeys'
import { canTags, shelfCard, type CanTag, type ShelfCard } from './canTags'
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
import {
  IN_STATION_DEPTH,
  createDepthSorter,
  slotCanDepth,
  type DepthSorter,
  type Footprint,
} from './depth'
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
import { canGroupPlaces, groupOffset, moneyFloats, type MoneyFloatView } from './deliveryViews'
import { createCustomerBadge, updateCustomerBadge, type CustomerBadge } from './customerBadges'
import {
  interpolateCustomers,
  interpolatePlayers,
  type CustomerView,
  type FrameSource,
  type PlayerView,
} from './interpolate'
import { TILE_HEIGHT, TILE_WIDTH, worldToScreen } from './iso'
import { isoCircleRadii, isoRoundedRect } from './isoShapes'
import { createSupplyViews } from './supplyViews'
import { createSupplyStockViews } from './supplyStockViews'
import { createMachineGauges, type StationOffset } from './machineGauges'
import { mixerIcons, type MixerIcon } from './machineIcons'
import { PALETTE, mix, shade } from './palette'
import type { PingMarker } from './pingPlacement'
import { createPingViews } from './pingViews'
import { createOrderBubbleViews } from './orderBubbleViews'
import { cameraTargets, playArea } from './playArea'
import { createShaker } from './screenShake'
import { TICKET_RING_HALF, highlightedCustomer } from './ticketHighlight'
import { ART_HEIGHTS } from './artHeights'
import {
  FOCUS_MARKER_LIFT,
  carriedCanOffset,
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
  slotTier,
  slotSpot,
} from './scene'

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
  config?: Config
}

/** The room the HUD takes up on screen (see `GameViewOptions.hud`). */
export interface HudSpace {
  insets: Insets
  obstacles: readonly Rect[]
}

export interface GameView {
  /** Settles once the canvas is up (or rejects if Pixi can't start, e.g. without WebGL). */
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
/** Walk cycle: bob height in world pixels and speed in radians per millisecond. */
const BOB_HEIGHT = 5
const BOB_SPEED = 0.018
/** Focus highlight: pulse speed (radians per millisecond) and marker bob height (world pixels). */
const FOCUS_PULSE_SPEED = 0.006
const FOCUS_MARKER_BOB = 6
/** An angry customer's badge rocks this far (radians) at this speed (radians per millisecond). */
const ANGRY_ROCK = 0.18
const ANGRY_ROCK_SPEED = 0.02
/** Height above a mixer's can spot of the bottom of its icon, clear of the focus arrow. */
const MIXER_ICON_LIFT = FOCUS_MARKER_LIFT + 44
/** From the bottom of a customer's badge to the tip of the selected-ticket arrow above it. */
const TICKET_ARROW_GAP = 46
/** Canvas pixels between the top of a customer's order bubble and the arrow's tip over it. */
const BUBBLE_ARROW_GAP = 4
/** Gap between the top of a can and the bottom of its code tag, in world pixels. */
const CAN_TAG_GAP = 3
/** How much higher a raised tag sits (every other slot on a crowded shelf), in world pixels. */
const CAN_TAG_ROW = 30
/** Height above a can's top of the bottom of the card naming a shelved can in focus. */
const SHELF_CARD_LIFT = 64
/** Floating payment amounts: how far they rise (world pixels) and the gap between stacked ones. */
const MONEY_RISE = 60
const MONEY_STACK_GAP = 30
/** Half the size of the focus ring drawn around a customer, in tiles. */
const CUSTOMER_FOCUS_HALF = 0.42

export function mountGameView(host: HTMLElement, options: GameViewOptions): GameView {
  const app = new Application()
  let destroyed = false
  let stopScene: (() => void) | null = null

  const ready = app
    .init({
      resizeTo: host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      background: PALETTE.background,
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
        stopScene = startScene(app, options)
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
      if (stopScene) {
        stopScene()
        stopScene = null
      }
    },
  }
}

interface PlayerSprites {
  body: Sprite
  label: Container
  key: ArtKey | null
  walkTime: number
  /** Where a carried can goes, and whether behind the body (facing away) or in front. */
  carryOffset: { dx: number; dy: number; behind: boolean }
}

interface CustomerSprites {
  body: Sprite
  badge: CustomerBadge
  key: ArtKey | null
  walkTime: number
}

interface CanSprite {
  sprite: Sprite
  key: ArtKey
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

function startScene(app: Application, options: GameViewOptions): () => void {
  const config = options.config ?? CONFIG
  const names = { ...DEFAULT_NAMES, ...options.playerNames }
  const looks = { ...DEFAULT_LOOKS, ...options.looks }
  const atlas = createPlaceholderAtlas(app.renderer)
  const reducedMotion = options.reducedMotion ?? (() => false)
  let still = false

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
    lampLayer
  )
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
  let stationSprites = new Map<
    string,
    {
      station: Station
      sprite: Sprite
      /** Drawn over the station's cans (a storage shelf's top board and front posts), if any. */
      front: Sprite | null
      /** A tall shelf's upper board (between its lower and upper cans), if it has one. */
      middle: Sprite | null
      base: { x: number; y: number }
    }
  >()
  let depthSorter: DepthSorter = createDepthSorter([])
  const players = new Map<PlayerId, PlayerSprites>()
  const customers = new Map<string, CustomerSprites>()
  const cans = new Map<string, CanSprite>()
  const icons = new Map<string, { key: string; label: Container }>()
  const tags = new Map<string, { key: string; label: Container }>()
  // The spots on the shelves where cans go, one Graphics per shelf (rebuilt with the layout).
  // One per tier of a tall shelf (its upper marks go over its upper board).
  let shelfMarks: { stationId: string; tier: number; marks: Graphics }[] = []
  // The card naming the shelved can in the local player's focus.
  let card: { key: string; label: Container } | null = null
  const floats = new Map<number, Text>()
  // Lid station progress and blows, the shaker's clock and shaking.
  const gauges = createMachineGauges(labelLayer, config)
  const supplies = createSupplyViews(labelLayer, config)
  // 6.5: the cans, tubs, canisters and cases standing on the supplies, following their stock.
  const stockViews = createSupplyStockViews(objectLayer, config)
  // Sparks, checkmarks, bouncing cans and paint pouring.
  const effects = createEffectViews(labelLayer, config)
  // The front door's sliding glass leaves.
  let doors: DoorView[] = []

  // The local player's focus: an outline on the floor around the station, a brighter station and
  // a marker bobbing above the slot. Redrawn only when the focus changes.
  const focusOutline = new Graphics()
  focusFloorLayer.addChild(focusOutline)
  const focusMarker = new Graphics()
  focusMarker.zIndex = Number.MAX_SAFE_INTEGER
  markLayer.addChild(focusMarker)
  const focusFilter = new ColorMatrixFilter()
  focusFilter.brightness(1.18, false)
  // The selected ticket's customer: a ring on the floor and an arrow over their badge.
  const ticketRing = new Graphics()
    .poly(
      isoRoundedRect(
        -TICKET_RING_HALF,
        -TICKET_RING_HALF,
        TICKET_RING_HALF,
        TICKET_RING_HALF,
        0,
        TICKET_RING_HALF
      )
    )
    .fill({ color: PALETTE.ticketHighlight, alpha: 0.25 })
    .stroke({ width: 6, color: PALETTE.ticketHighlight })
  ticketRing.visible = false
  focusFloorLayer.addChild(ticketRing)
  const ticketArrow = new Graphics()
  drawFocusMarker(ticketArrow, PALETTE.ticketHighlight)
  ticketArrow.visible = false
  ticketArrow.zIndex = Number.MAX_SAFE_INTEGER - 1
  markLayer.addChild(ticketArrow)
  // The selected ticket's paint kept on the shelf: an arrow over its tag.
  const shelfArrow = new Graphics()
  drawFocusMarker(shelfArrow, PALETTE.ticketHighlight)
  shelfArrow.visible = false
  shelfArrow.zIndex = Number.MAX_SAFE_INTEGER - 1
  markLayer.addChild(shelfArrow)
  const highlightedOrder = options.highlightedOrder ?? (() => null)
  // The tutorial (5.5): what its current step is about gets a ring and an arrow in its own colour.
  const tutorialMarks: { ring: Graphics; arrow: Graphics }[] = []
  let tutorialKey = ''
  let focusKey = ''
  let lastState: GameState | null = null
  let focusSprite: Sprite | null = null
  let focusFront: Sprite | null = null
  let focusTime = 0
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
    focusKey = '' // redraw the focus highlight against the new layout
    focusSprite = null
    focusFront = null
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
    app.renderer.background.color = on ? HIGH_CONTRAST_BACKGROUND : PALETTE.background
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
      const body = new Sprite()
      objectLayer.addChild(body)
      const label = createNameLabel(names[id], looks[id])
      labelLayer.addChild(label)
      entry = {
        body,
        label,
        key: null,
        walkTime: 0,
        carryOffset: carriedCanOffset('front', false),
      }
      players.set(id, entry)
    }
    return entry
  }

  function updatePlayer(view: PlayerView, deltaMs: number): void {
    const entry = playerSprites(view.id)
    const pose = playerPose(looks[view.id], view.facingX, view.facingY)
    if (pose.key !== entry.key) {
      const frame = atlas.frame(pose.key)
      entry.body.texture = frame.texture
      entry.body.anchor.set(frame.anchor.x, frame.anchor.y)
      entry.key = pose.key
    }
    entry.walkTime = view.moving && !still ? entry.walkTime + deltaMs : 0
    const bob = Math.abs(Math.sin(entry.walkTime * BOB_SPEED)) * BOB_HEIGHT
    const p = worldToScreen(view.x, view.y)
    entry.body.position.set(p.x, p.y - bob)
    entry.body.scale.x = pose.flip ? -1 : 1
    entry.carryOffset = carriedCanOffset(pose.view, pose.flip)
    entry.label.position.set(p.x, p.y - ART_HEIGHTS.nameLabel - bob)
    // Nearer players' labels overlap further ones'.
    entry.label.zIndex = p.y
  }

  /** Draws each customer (body, mood badge, order tag) and removes those who are gone. */
  function updateCustomers(list: readonly CustomerView[], ticker: Ticker): Sprite[] {
    const seen = new Set<string>()
    const bodies: Sprite[] = []
    for (const view of list) {
      seen.add(view.id)
      let entry = customers.get(view.id)
      if (!entry) {
        const body = new Sprite()
        objectLayer.addChild(body)
        const badge = createCustomerBadge()
        labelLayer.addChild(badge.root)
        entry = { body, badge, key: null, walkTime: 0 }
        customers.set(view.id, entry)
      }
      const pose = customerPose(view.look, view.facingX, view.facingY)
      if (pose.key !== entry.key) {
        setFrame(entry.body, pose.key)
        entry.key = pose.key
      }
      entry.walkTime = view.moving && !still ? entry.walkTime + ticker.deltaMS : 0
      const bob = Math.abs(Math.sin(entry.walkTime * BOB_SPEED)) * BOB_HEIGHT
      const p = worldToScreen(view.x, view.y)
      entry.body.position.set(p.x, p.y - bob)
      entry.body.scale.x = pose.flip ? -1 : 1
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
      entry.body.destroy()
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

  /** Moves the ring and arrow to the selected ticket's customer, or hides them. */
  function updateTicketHighlight(view: CustomerView | null, ticker: Ticker): void {
    ticketRing.visible = view !== null
    ticketArrow.visible = view !== null
    if (!view) return
    const floor = worldToScreen(view.x, view.y)
    ticketRing.position.set(floor.x, floor.y)
    ticketRing.alpha = view.opacity
    ticketArrow.alpha = view.opacity
    // Above the mood badge or order bubble, bouncing gently unless motion is reduced.
    const entry = customers.get(view.id)
    const mark = entry
      ? markPoint(view.id, entry)
      : { x: floor.x, y: floor.y - ART_HEIGHTS.customerBadge - TICKET_ARROW_GAP }
    const pulse = still ? 0 : (Math.sin(ticker.lastTime * FOCUS_PULSE_SPEED) + 1) / 2
    ticketArrow.position.set(mark.x, mark.y - pulse * FOCUS_MARKER_BOB)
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
    for (const view of views) updatePlayer(view, ticker.deltaMS)
    for (const [id, entry] of players) {
      const visible = views.some((v) => v.id === id)
      entry.body.visible = visible
      // The "You" / partner name tags over the players are hidden (playtest: distracting).
      entry.label.visible = false
    }

    // Depth: every solid object and player, sorted back to front by footprint.
    const movers: Footprint[] = []
    const moverSprites: Sprite[] = []
    for (const view of views) {
      moverSprites.push(playerSprites(view.id).body)
      movers.push(playerFootprint(view.x, view.y, halfSize))
    }
    const customerViews = interpolateCustomers(frame, config)
    const customerBodies = updateCustomers(customerViews, ticker)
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
    const { previous, current } = frame
    bubbleTops = bubbles.update({
      state: current,
      now: frame.ordersTick ?? previous.tick + (current.tick - previous.tick) * frame.alpha,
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
    updateTicketHighlight(highlightedCustomer(customerViews, highlightedOrder()), ticker)
    depthSorter.order(movers).forEach((index, rank) => {
      const sprite =
        index < statics.length ? statics[index].sprite : moverSprites[index - statics.length]
      sprite.zIndex = rank
    })

    const offsets = gauges.update(frame.current, ticker.lastTime, ticker.deltaMS, still)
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
    updateCans(frame.current.cans, offsets)
    stockViews.update(frame.current, (id) => {
      const sprite = stationSprites.get(id)?.sprite
      return sprite ? { x: sprite.x, y: sprite.y, zIndex: sprite.zIndex } : undefined
    })
    supplies.update(
      frame.current,
      (id) => {
        const entry = players.get(id)
        if (!entry?.body.visible) return undefined
        return {
          x: entry.body.x + entry.carryOffset.dx,
          y: entry.body.y + entry.carryOffset.dy,
        }
      },
      contrastOn
    )
    effects.update(frame.current, ticker.lastTime, still, contrastOn, (id) => cans.get(id)?.sprite)
    const focus =
      frame.focus !== undefined ? frame.focus : findFocus(frame.current, localId, config)
    const shown = shelfCard(frame.current, focus, config)
    const tagList = canTags(frame.current, config)
    updateCanTags(tagList, shown?.canId ?? null)
    updateShelfCard(shown)
    updateShelfArrow(tagList, highlightedOrder(), ticker)
    updateMixerIcons(mixerIcons(frame.current, config))
    updateMoneyFloats(moneyFloats(frame.current, frame.alpha, config))
    // 6.1: only where Interact would do something; a spot that only says why not gets no mark
    // (the HUD still shows the reason).
    const marked = markedFocus(focus)
    updateFocus(marked, ticker.deltaMS)
    updateTutorialMarks(frame.current, marked, ticker)
  }

  /** The `index`th tutorial mark (made the first time it's needed). */
  function tutorialMark(index: number) {
    let mark = tutorialMarks[index]
    if (!mark) {
      const ring = new Graphics()
      focusFloorLayer.addChild(ring)
      const arrow = new Graphics()
      drawFocusMarker(arrow, PALETTE.tutorial)
      arrow.zIndex = Number.MAX_SAFE_INTEGER - 2
      markLayer.addChild(arrow)
      mark = { ring, arrow }
      tutorialMarks[index] = mark
    }
    return mark
  }

  /**
   * The tutorial's targets for this player (`tutorialTargets`): a ring round each station or
   * under each customer, and an arrow over it (none over a station the focus arrow is already
   * on). Customers walk, so their marks follow them every frame.
   */
  function updateTutorialMarks(state: GameState, focus: Focus | null, ticker: Ticker): void {
    const targets = tutorialTargets(state, localId)
    const stationsShown = targets.stations.flatMap((id) => {
      const entry = stationSprites.get(id)
      return entry ? [entry.station] : []
    })
    const people = targets.customers.flatMap((id) => {
      const entry = customers.get(id)
      return entry ? [{ id, entry }] : []
    })
    const key = [...stationsShown.map((st) => st.id), ...people.map((p) => p.id)].join('|')
    if (key !== tutorialKey) {
      tutorialKey = key
      stationsShown.forEach((station, index) => {
        const { ring, arrow } = tutorialMark(index)
        const pad = 0.14
        ring
          .clear()
          .poly(
            isoRoundedRect(
              station.x - pad,
              station.y - pad,
              station.x + station.width + pad,
              station.y + station.height + pad,
              0,
              0.2
            )
          )
          .fill({ color: PALETTE.tutorial, alpha: 0.18 })
          .stroke({ width: 5, color: PALETTE.tutorial, join: 'round' })
        ring.position.set(0, 0)
        const spot = slotSpot(station, null)
        const p = worldToScreen(spot.x, spot.y, spot.z + FOCUS_MARKER_LIFT)
        arrow.position.set(p.x, p.y)
      })
      people.forEach((_, i) => {
        const h = CUSTOMER_FOCUS_HALF + 0.08
        tutorialMark(stationsShown.length + i)
          .ring.clear()
          .poly(isoRoundedRect(-h, -h, h, h, 0, h))
          .fill({ color: PALETTE.tutorial, alpha: 0.18 })
          .stroke({ width: 5, color: PALETTE.tutorial, join: 'round' })
      })
    }
    const shown = stationsShown.length + people.length
    tutorialMarks.forEach((mark, index) => {
      mark.ring.visible = index < shown
      mark.arrow.visible = index < shown
    })
    stationsShown.forEach((station, index) => {
      // The focus arrow already points at it.
      if (focus?.stationId === station.id) tutorialMarks[index].arrow.visible = false
    })
    const floor = worldToScreen(0, 0)
    people.forEach(({ id, entry }, i) => {
      const mark = tutorialMarks[stationsShown.length + i]
      const feet = entry.body.position
      mark.ring.position.set(feet.x - floor.x, feet.y - floor.y)
      const point = markPoint(id, entry)
      mark.arrow.position.set(point.x, point.y)
    })
    const pulse = still ? 1 : (Math.sin(ticker.lastTime * FOCUS_PULSE_SPEED) + 1) / 2
    for (const mark of tutorialMarks.slice(0, shown)) {
      mark.ring.alpha = 0.6 + 0.4 * pulse
      mark.arrow.pivot.y = still ? 0 : pulse * FOCUS_MARKER_BOB
    }
  }

  /** Where a can's tag (or card) stands: just above the can, raised a row if asked. */
  function tagPosition(sprite: Sprite, raised: boolean): { x: number; y: number } {
    return {
      x: sprite.x,
      y: sprite.y - ART_HEIGHTS.can - CAN_TAG_GAP - (raised ? CAN_TAG_ROW : 0),
    }
  }

  /**
   * The card over the shelved can in the local player's focus (code and name, sheen, and the
   * order it's kept for), standing in for its tag; rebuilt when what it says changes.
   */
  function updateShelfCard(view: ShelfCard | null): void {
    const sprite = view ? cans.get(view.canId)?.sprite : undefined
    if (!view || !sprite) {
      card?.label.destroy({ children: true })
      card = null
      return
    }
    const key = `${view.canId}/${view.title}/${view.detail}/${view.forOrder}/${view.swatch}`
    if (!card || card.key !== key) {
      card?.label.destroy({ children: true })
      card = { key, label: createShelfCard(view) }
      card.label.zIndex = Number.MAX_SAFE_INTEGER - 3
      labelLayer.addChild(card.label)
    }
    card.label.visible = sprite.visible
    // Above the focus marker, which points at the can.
    card.label.position.set(sprite.x, sprite.y - ART_HEIGHTS.can - SHELF_CARD_LIFT)
  }

  /** An arrow over the tag of the selected ticket's paint kept on the shelf, if any. */
  function updateShelfArrow(list: readonly CanTag[], order: number | null, ticker: Ticker): void {
    const tag = order === null ? undefined : list.find((t) => t.forOrder === order)
    const entry = tag ? tags.get(tag.canId) : undefined
    shelfArrow.visible = entry !== undefined && entry.label.visible
    if (!entry || !shelfArrow.visible) return
    const pulse = still ? 0 : (Math.sin(ticker.lastTime * FOCUS_PULSE_SPEED) + 1) / 2
    const top = entry.label.getLocalBounds().minY
    shelfArrow.position.set(entry.label.x, entry.label.y + top - 4 - pulse * FOCUS_MARKER_BOB)
  }

  /**
   * The floating "+$26" over a customer who just paid: it rises and fades out (with reduced
   * motion it stays put and only fades). Amounts paid together stack up.
   */
  function updateMoneyFloats(list: readonly MoneyFloatView[]): void {
    const seen = new Set<number>()
    for (const view of list) {
      seen.add(view.id)
      let text = floats.get(view.id)
      if (!text) {
        text = new Text({
          text: view.text,
          resolution: 2,
          style: {
            fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            fontSize: 30,
            fontWeight: '800',
            fill: view.kind === 'sale' ? PALETTE.money : PALETTE.tip,
            stroke: { color: PALETTE.cream, width: 6 },
          },
        })
        text.anchor.set(0.5, 1)
        labelLayer.addChild(text)
        floats.set(view.id, text)
      }
      const p = worldToScreen(view.x, view.y)
      const rise = still ? 0 : view.progress * MONEY_RISE
      text.position.set(
        p.x,
        p.y - ART_HEIGHTS.customerBadge - 44 - view.stack * MONEY_STACK_GAP - rise
      )
      text.alpha = 1 - Math.max(0, view.progress - 0.6) / 0.4
      text.zIndex = Number.MAX_SAFE_INTEGER - 2
    }
    for (const [id, text] of floats) {
      if (seen.has(id)) continue
      text.destroy()
      floats.delete(id)
    }
  }

  /**
   * One sprite per can, drawn right after whatever holds it: depth ranks are whole numbers, so
   * +-0.25 (in hands) and +0.5 (in a slot) slot cans in without disturbing anything else.
   */
  function updateCans(list: readonly Can[], offsets: ReadonlyMap<string, StationOffset>): void {
    const seen = new Set<string>()
    const places = canGroupPlaces(list)
    for (const can of list) {
      const place = places.get(can.id) ?? { index: 0, count: 1 }
      seen.add(can.id)
      const key = canKey(can)
      let entry = cans.get(can.id)
      if (!entry) {
        entry = { sprite: new Sprite(), key }
        objectLayer.addChild(entry.sprite)
        cans.set(can.id, entry)
        setFrame(entry.sprite, key)
      } else if (entry.key !== key) {
        entry.key = key
        setFrame(entry.sprite, key)
      }
      const { sprite } = entry
      sprite.scale.set(1) // a bounce (see effectViews) squashes it for a moment
      const loc = can.location
      if (loc.kind === 'player') {
        const holder = players.get(loc.playerId)
        sprite.visible = holder?.body.visible ?? false
        if (!holder) continue
        const hold = holder.carryOffset
        const stack = groupOffset(place, true)
        sprite.position.set(holder.body.x + hold.dx + stack.dx, holder.body.y + hold.dy + stack.dy)
        sprite.zIndex = holder.body.zIndex + (hold.behind ? -0.25 : 0.25) + place.index * 0.001
      } else {
        const holder = stationSprites.get(loc.stationId)
        sprite.visible = holder !== undefined
        if (!holder) continue
        const spot = slotSpot(holder.station, loc.slot)
        const p = worldToScreen(spot.x, spot.y, spot.z)
        const offset = offsets.get(loc.stationId)
        const spread = groupOffset(place, false)
        sprite.position.set(p.x + (offset?.dx ?? 0) + spread.dx, p.y + (offset?.dy ?? 0))
        sprite.zIndex = slotCanDepth(
          holder.sprite.zIndex,
          loc.slot,
          place.index,
          slotTier(holder.station, loc.slot)
        )
      }
    }
    for (const [id, entry] of cans) {
      if (seen.has(id)) continue
      entry.sprite.destroy()
      cans.delete(id)
    }
  }

  /**
   * The code tag just above each can of mixed paint, following its can (and hidden with it):
   * rebuilt when what it says changes.
   */
  function updateCanTags(list: readonly CanTag[], hidden: string | null): void {
    const seen = new Set<string>()
    for (const tag of list) {
      const can = cans.get(tag.canId)
      if (!can) continue
      seen.add(tag.canId)
      const key = `${tag.text}/${tag.swatch}/${tag.forOrder}`
      let entry = tags.get(tag.canId)
      if (!entry || entry.key !== key) {
        entry?.label.destroy({ children: true })
        entry = { key, label: createCanTag(tag) }
        labelLayer.addChild(entry.label)
        tags.set(tag.canId, entry)
      }
      const { sprite } = can
      // The shelf card stands in for the tag of the can in focus.
      entry.label.visible = sprite.visible && tag.canId !== hidden
      const p = tagPosition(sprite, tag.raised)
      entry.label.position.set(p.x, p.y)
      // Stored paint an order wants is drawn over its neighbours' tags.
      entry.label.zIndex = tag.forOrder === null ? sprite.y : sprite.y + 100_000
    }
    for (const [id, entry] of tags) {
      if (seen.has(id)) continue
      entry.label.destroy({ children: true })
      tags.delete(id)
    }
  }

  /** The icon above each mixer that is pouring or holds paint: rebuilt when what it says changes. */
  function updateMixerIcons(list: readonly MixerIcon[]): void {
    const seen = new Set<string>()
    for (const icon of list) {
      const holder = stationSprites.get(icon.stationId)
      if (!holder) continue
      seen.add(icon.stationId)
      const key = `${icon.text}/${icon.swatch}/${icon.pouring}/${icon.paused}`
      let entry = icons.get(icon.stationId)
      if (!entry || entry.key !== key) {
        entry?.label.destroy({ children: true })
        entry = { key, label: createMixerIcon(icon) }
        labelLayer.addChild(entry.label)
        icons.set(icon.stationId, entry)
      }
      const spot = slotSpot(holder.station, 0)
      const p = worldToScreen(spot.x, spot.y, spot.z + MIXER_ICON_LIFT)
      entry.label.position.set(p.x, p.y)
      entry.label.zIndex = p.y
    }
    for (const [id, entry] of icons) {
      if (seen.has(id)) continue
      entry.label.destroy({ children: true })
      icons.delete(id)
    }
  }

  function setFrame(sprite: Sprite, key: ArtKey): void {
    const frame = atlas.frame(key)
    sprite.texture = frame.texture
    sprite.anchor.set(frame.anchor.x, frame.anchor.y)
  }

  function updateFocus(focus: Focus | null, deltaMs: number): void {
    const target = focus ? stationSprites.get(focus.stationId) : undefined
    const customer = focus && !target ? customers.get(focus.stationId) : undefined
    const key =
      focus && (target || customer) ? `${focus.stationId}/${focus.slot}/${focus.action}` : ''
    if (key !== focusKey) {
      focusKey = key
      focusOutline.clear()
      focusMarker.clear()
      if (focusSprite) focusSprite.filters = []
      if (focusFront) focusFront.filters = []
      stockViews.highlight(null, focusFilter)
      focusSprite = null
      focusFront = null
      if (focus && target) {
        const { station, sprite } = target
        const color = focus.action === 'confirmDispose' ? PALETTE.focusWarning : PALETTE.focus
        const pad = 0.08
        focusOutline
          .poly(
            isoRoundedRect(
              station.x - pad,
              station.y - pad,
              station.x + station.width + pad,
              station.y + station.height + pad,
              0,
              0.18
            )
          )
          .fill({ color, alpha: 0.25 })
          .stroke({ width: 6, color, join: 'round' })
        drawFocusMarker(focusMarker, color)
        const spot = slotSpot(station, focus.slot)
        const p = worldToScreen(spot.x, spot.y, spot.z + FOCUS_MARKER_LIFT)
        focusMarker.position.set(p.x, p.y)
        sprite.filters = [focusFilter]
        if (target.front) target.front.filters = [focusFilter]
        stockViews.highlight(station.id, focusFilter)
        focusSprite = sprite
        focusFront = target.front
      } else if (focus && customer) {
        // A customer to deliver to: a ring at their feet and the arrow over their badge or bubble,
        // following them each frame below.
        const color = PALETTE.focus
        const h = CUSTOMER_FOCUS_HALF
        focusOutline
          .poly(isoRoundedRect(-h, -h, h, h, 0, h))
          .fill({ color, alpha: 0.25 })
          .stroke({ width: 6, color, join: 'round' })
        drawFocusMarker(focusMarker, color)
      }
    }
    if (customer) {
      // Customers walk: keep the ring under them and the arrow above their badge or bubble.
      const feet = customer.body.position
      const floor = worldToScreen(0, 0)
      focusOutline.position.set(feet.x - floor.x, feet.y - floor.y)
      const point = markPoint(focus?.stationId ?? '', customer)
      focusMarker.position.set(point.x, point.y)
    } else {
      focusOutline.position.set(0, 0)
    }
    if (!focusKey) return
    focusTime += deltaMs
    // Reduced motion: a steady, fully lit highlight with the arrow at rest.
    const pulse = still ? 1 : (Math.sin(focusTime * FOCUS_PULSE_SPEED) + 1) / 2
    focusOutline.alpha = 0.55 + 0.45 * pulse
    focusMarker.pivot.y = still ? 0 : pulse * FOCUS_MARKER_BOB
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
    floats.clear()
    shelfMarks = []
    card = null
    lighting.destroy()
    app.destroy(true, { children: true })
    focusFilter.destroy()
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

/** A chunky arrow pointing down at the focused slot, tip at (0, 0). */
function drawFocusMarker(g: Graphics, color: number): void {
  g.poly([0, 0, -13, -16, -6, -16, -6, -30, 6, -30, 6, -16, 13, -16])
    .fill(color)
    .stroke({ width: 3, color: PALETTE.ink, join: 'round' })
}

/**
 * A mixer's icon: a swatch and the color's code and name (or "Custom mix", or how full), with
 * "Pouring…" under it while the mixer pours ("Paused" while its pour waits for working hours). Centred on its bottom edge. The words carry the
 * meaning; the swatch is for looks.
 */
function createMixerIcon(icon: MixerIcon): Container {
  const label = new Container()
  const style = {
    fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    fill: PALETTE.ink,
  }
  const title = new Text({
    text: icon.text,
    resolution: 2,
    style: { ...style, fontSize: 22, fontWeight: '700' as const },
  })
  const subText = icon.pouring ? 'Pouring…' : icon.paused ? 'Paused' : null
  const sub = subText
    ? new Text({ text: subText, resolution: 2, style: { ...style, fontSize: 17 } })
    : null
  const swatchSize = 22
  const gap = 8
  const padX = 12
  const padY = 6
  const textWidth = Math.max(title.width, sub?.width ?? 0)
  const width = padX * 2 + swatchSize + gap + textWidth
  const height = padY * 2 + title.height + (sub?.height ?? 0)
  const left = -width / 2
  const top = -height - 2
  const pill = new Graphics()
    .roundRect(left, top, width, height, 12)
    .fill(PALETTE.cream)
    .stroke({ width: 3, color: PALETTE.ink })
  const swatch = new Graphics()
    .circle(left + padX + swatchSize / 2, top + height / 2, swatchSize / 2)
    .fill(icon.swatch ?? PALETTE.cream)
    .stroke({ width: 2, color: PALETTE.ink })
  const textLeft = left + padX + swatchSize + gap
  title.position.set(textLeft, top + padY)
  label.addChild(pill, swatch, title)
  if (sub) {
    sub.position.set(textLeft, top + padY + title.height)
    label.addChild(sub)
  }
  return label
}

/**
 * A can's code tag: a small swatch dot and the code ("BLU-02", or "Custom"; on a shelf with the
 * sheen, "BLU-02 SG"), centred on its bottom edge. Paint kept for an order says which ("#3
 * BLU-02 SG") in the selected-ticket violet. The words carry the meaning; the dot is for looks.
 */
function createCanTag(tag: CanTag): Container {
  const label = new Container()
  const wanted = tag.forOrder !== null
  const text = new Text({
    text: wanted ? `#${tag.forOrder} ${tag.text}` : tag.text,
    resolution: 2,
    style: {
      fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
      fontSize: 18,
      fontWeight: '700',
      fill: wanted ? PALETTE.cream : PALETTE.ink,
    },
  })
  const dot = 11
  const gap = 4
  const padX = 6
  const padY = 2
  const width = padX * 2 + dot + gap + text.width
  const height = padY * 2 + text.height
  const left = -width / 2
  const top = -height
  const pill = new Graphics()
    .roundRect(left, top, width, height, 6)
    .fill(wanted ? PALETTE.ticketHighlight : PALETTE.cream)
    .stroke({ width: wanted ? 3 : 2, color: PALETTE.ink })
  const swatch = new Graphics()
    .circle(left + padX + dot / 2, top + height / 2, dot / 2)
    .fill(tag.swatch ?? PALETTE.cream)
    .stroke({ width: 1.5, color: PALETTE.ink })
  text.position.set(left + padX + dot + gap, top + padY)
  label.addChild(pill, swatch, text)
  return label
}

/**
 * The card over the shelved can in focus: a swatch, the code and name, and under them the sheen
 * (and "For order #3" when an order wants it), centred on its bottom edge.
 */
function createShelfCard(view: ShelfCard): Container {
  const label = new Container()
  const style = {
    fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    fill: PALETTE.ink,
  }
  const title = new Text({
    text: view.title,
    resolution: 2,
    style: { ...style, fontSize: 22, fontWeight: '700' as const },
  })
  const detail = new Text({
    text: view.forOrder === null ? view.detail : `${view.detail} · For order #${view.forOrder}`,
    resolution: 2,
    style: { ...style, fontSize: 18 },
  })
  const swatchSize = 22
  const gap = 8
  const padX = 12
  const padY = 6
  const textWidth = Math.max(title.width, detail.width)
  const width = padX * 2 + swatchSize + gap + textWidth
  const height = padY * 2 + title.height + detail.height
  const left = -width / 2
  const top = -height
  const pill = new Graphics()
    .roundRect(left, top, width, height, 12)
    .fill(PALETTE.cream)
    .stroke({ width: 3, color: view.forOrder === null ? PALETTE.ink : PALETTE.ticketHighlight })
  const swatch = new Graphics()
    .circle(left + padX + swatchSize / 2, top + height / 2, swatchSize / 2)
    .fill(view.swatch ?? PALETTE.cream)
    .stroke({ width: 2, color: PALETTE.ink })
  const textLeft = left + padX + swatchSize + gap
  title.position.set(textLeft, top + padY)
  detail.position.set(textLeft, top + padY + title.height)
  label.addChild(pill, swatch, title, detail)
  return label
}

/** A rounded name tag in the player's apron colour, centred on its bottom edge. */
function createNameLabel(name: string, look: CharacterLook): Container {
  const label = new Container()
  const text = new Text({
    text: name,
    resolution: 2,
    style: {
      fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
      fontSize: 24,
      fontWeight: '700',
      fill: PALETTE.ink,
    },
  })
  text.anchor.set(0.5, 1)
  text.position.set(0, -6)
  const width = text.width + 24
  const height = text.height + 8
  const pill = new Graphics()
    .roundRect(-width / 2, -height - 2, width, height, height / 2)
    .fill(PALETTE.cream)
    .stroke({ width: 3, color: look === 'teal' ? PALETTE.teal : PALETTE.orange })
  label.addChild(pill, text)
  return label
}
