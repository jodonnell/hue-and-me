import { Application, Container, type Ticker } from 'pixi.js'
import {
  CONFIG,
  createStoreLayout,
  findFocus,
  type Config,
  type DayPhase,
  type GameState,
  type PlayerId,
  type Station,
  type StoreLayout,
} from '@/src/sim'
import { createAmbientViews } from './ambientViews'
import { ART_HEIGHTS } from './artHeights'
import {
  applyCamera,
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
import { canSpots } from './canSpots'
import { createCustomerBadge, updateCustomerBadge, type CustomerBadge } from './customerBadges'
import { moneyFloats } from './deliveryViews'
import { createEffectViews } from './effectViews'
import { createFocusViews } from './focusViews'
import {
  interpolateCustomers,
  interpolatePlayers,
  type CustomerView,
  type FrameSource,
} from './interpolate'
import { worldToScreen, type ScreenPoint } from './iso'
import { createLabelViews } from './labelViews'
import { AMBIENCE, easeAmbience, type Ambience } from './lighting'
import type { CharacterLook } from './looks'
import { PALETTE } from './palette'
import { createMachineGauges } from './machineGauges'
import { mixerIcons } from './machineIcons'
import { createOrderBubbleViews } from './orderBubbleViews'
import type { PingMarker } from './pingPlacement'
import { apronColor, createPingViews } from './pingViews'
import { cameraTargets, playArea } from './playArea'
import { markedFocus } from './scene'
import { createShaker } from './screenShake'
import { canInFocus, orderCan, shelfCard } from './shelfCard'
import { customerInDoorway, doorSign, doorWanted, entranceDoorways, slideDoor } from './storeDecor'
import { createSupplyViews } from './supplyViews'
import { planFloorMarks } from './three/floorMarks'
import { clockHoursBetween } from './wallClock'
import { createStore3d, type DoorState } from './three/store3d'
import type { Weather } from './three/weather'
import { highlightedCustomer } from './ticketHighlight'
import { prepareWords } from './words'

/*
 * Draws the game. `mountGameView` puts two canvases inside a host element: the store in 3D
 * (`three/store3d.ts`), and over it a see-through PixiJS one with the labels, gauges and arrows. Every
 * animation frame it reads the latest frame from its `FrameSource` and updates both. Game rules never
 * live here; everything it draws comes from simulation state.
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
  /** Settles once the store has been drawn, or the view destroyed (or rejects if it can't start, e.g. without WebGL). */
  readonly ready: Promise<void>
  /** Stops drawing and removes the canvas. Safe to call at any time, any number of times. */
  destroy(): void
}

const DEFAULT_NAMES: Record<PlayerId, string> = { p1: 'Player 1', p2: 'Player 2' }
const NO_HUD: HudSpace = { insets: NO_INSETS, obstacles: [] }
const DEFAULT_LOOKS: Record<PlayerId, CharacterLook> = { p1: 'teal', p2: 'orange' }

/** Canvas pixels kept clear around the store when the camera fits it to the window. */
const CAMERA_MARGIN = 24
/** How quickly the following camera catches up with its player, in ms (about two thirds). */
const CAMERA_SMOOTHING_MS = 140
/** The followed point is this far above the player's feet, in world pixels (their middle). */
const CAMERA_FOCUS_LIFT = 50
/** An angry customer's badge rocks this far (radians) at this speed (radians per millisecond). */
const ANGRY_ROCK = 0.18
const ANGRY_ROCK_SPEED = 0.02
/** From the bottom of a customer's badge to the tip of an arrow over it, in world pixels. */
const BADGE_ARROW_GAP = 46
/** The room a player's character takes up round their feet, in world pixels. */
const CHARACTER = { left: -31, top: -132, right: 31, bottom: 13 }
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
      // See-through over the 3D store (which has its own background).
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
        try {
          stopScene = startScene(app, host, options, onDrawn)
        } catch (error) {
          app.destroy(true, { children: true })
          throw error
        }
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

interface CustomerEntry {
  badge: CustomerBadge
  /** The bottom of the badge, on screen (world pixels). */
  badgeAt: ScreenPoint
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
  const reducedMotion = options.reducedMotion ?? (() => false)
  let still = false

  const store3d = createStore3d(host, {
    config,
    looks,
    quality: options.quality,
    weather: options.weather,
    poses: options.poses,
  })
  // The labels' canvas goes over it.
  app.canvas.style.position = 'absolute'
  app.canvas.style.inset = '0'
  host.appendChild(app.canvas)
  // Clear to nothing, black too, since the browser adds a see-through canvas's colour to what's
  // under it. (The alpha goes last: setting a colour makes it solid again.)
  app.renderer.background.color = 0x000000
  app.renderer.background.alpha = 0
  prepareWords(app.renderer)

  // The labels move with the camera: their layer is scaled and moved as the store is.
  const labelLayer = new Container({ sortableChildren: true })
  const ambient = createAmbientViews(app.renderer)
  const localId = options.localPlayerId ?? 'p1'
  // Outside the camera: the customers' order bubbles; over them the arrows and ping pins (in world
  // pixels: moved with the camera like the labels), so a bubble stacked above a customer never
  // hides what points at them; then the arrows to pings off screen.
  const bubbleLayer = new Container()
  const markLayer = new Container({ sortableChildren: true })
  const screenLayer = new Container()
  app.stage.addChild(labelLayer, ambient.layer, bubbleLayer, markLayer, screenLayer)
  const bubbles = createOrderBubbleViews(bubbleLayer, config)
  // Each customer's bubble this frame: its top middle on screen (their badge hides meanwhile).
  let bubbleTops = new Map<string, { x: number; y: number }>()
  const pingMarkers = options.pings ?? (() => [])
  const pings = createPingViews({
    labelLayer: markLayer,
    screenLayer,
    names,
    looks,
    config,
  })

  let layout: StoreLayout | null = null
  let stations: ReadonlyMap<string, Station> = new Map()
  const customers = new Map<string, CustomerEntry>()
  // The shelf card, mixer icons and money floats.
  const labels = createLabelViews(labelLayer)
  // Lid station progress and blows, the shaker's clock and shaking.
  const gauges = createMachineGauges(labelLayer, config)
  const supplies = createSupplyViews(labelLayer, config)
  // Sparks and checkmarks.
  const effects = createEffectViews(labelLayer, config)
  // The front door's sliding glass leaves.
  let doors: DoorState[] = []

  // The local player's focus, the selected ticket's customer and paint, and the tutorial's
  // targets.
  const marks = createFocusViews({
    layer: markLayer,
    localId,
    scene: {
      station: (id) => stations.get(id),
      customerTop,
      still: () => still,
      builtGauges: () => !highContrast(),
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
  const highContrast = options.highContrast ?? (() => false)
  // The light follows the time of day (`AMBIENCE`): morning, open, dusk, the lights out.
  let ambience: Ambience = { ...AMBIENCE.beforeOpening }
  function updateAmbience(phase: DayPhase, deltaMs: number): void {
    ambience = easeAmbience(ambience, AMBIENCE[phase], deltaMs, still)
    ambient.setAmbience(ambience)
    store3d.setAmbience(ambience)
  }
  const shakeOn = options.screenShake ?? (() => false)
  const shaker = createShaker()

  function buildLayout(next: StoreLayout): void {
    layout = next
    store3d.build(next)
    stations = new Map(next.stations.map((station) => [station.id, station]))
    doors = entranceDoorways(next).map((door) => ({ door, openness: 0, sign: 'closed' }))
    targets = { ...cameraTargets(next), area: playArea(next).polygon }
    viewW = -1 // refit the camera to the new size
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
    labelLayer.scale.set(camera.scale)
    labelLayer.position.set(camera.offsetX + shake.x, camera.offsetY + shake.y)
    markLayer.scale.copyFrom(labelLayer.scale)
    markLayer.position.copyFrom(labelLayer.position)
  }

  /** Draws each customer's badge (mood and order number) and removes those of who are gone. */
  function updateCustomers(list: readonly CustomerView[], ticker: Ticker): void {
    const seen = new Set<string>()
    for (const view of list) {
      seen.add(view.id)
      let entry = customers.get(view.id)
      if (!entry) {
        entry = { badge: createCustomerBadge(), badgeAt: { x: 0, y: 0 } }
        labelLayer.addChild(entry.badge.root)
        customers.set(view.id, entry)
      }
      const { root } = entry.badge
      const feet = worldToScreen(view.x, view.y)
      // It rides the steps of who it's over.
      const lift = ART_HEIGHTS.customerBadge + store3d.customerBob(view.id)
      entry.badgeAt = { x: feet.x, y: feet.y - lift }
      updateCustomerBadge(entry.badge, view.mood, view.patience, view.orderNumber)
      root.alpha = view.opacity
      root.position.copyFrom(entry.badgeAt)
      root.rotation =
        view.mood === 'angry' && !still
          ? Math.sin(ticker.lastTime * ANGRY_ROCK_SPEED) * ANGRY_ROCK
          : 0
      // Nearer customers' badges overlap further ones'.
      root.zIndex = feet.y
    }
    for (const [id, { badge }] of customers) {
      if (seen.has(id)) continue
      badge.root.destroy({ children: true })
      customers.delete(id)
    }
  }

  /**
   * Slides a doorway's leaves open while customers come and go (jumping with reduced motion, and
   * already open for anyone in the doorway), and turns its sign to open or closed.
   */
  function updateDoor(view: DoorState, state: GameState, deltaMs: number): void {
    view.openness = customerInDoorway(state, view.door, config)
      ? 1
      : slideDoor(view.openness, doorWanted(state, view.door, config), deltaMs, still)
    view.sign = doorSign(state)
  }

  /**
   * Where an arrow pointing at a customer goes (its tip, in world pixels): over their order
   * bubble while it shows (6.6), else over their badge; `null` if they aren't here.
   */
  function customerTop(id: string): ScreenPoint | null {
    const top = bubbleTopWorld(id)
    if (top) return top
    const badge = customers.get(id)?.badgeAt
    return badge ? { x: badge.x, y: badge.y - BADGE_ARROW_GAP } : null
  }

  /** Just over a customer's order bubble, in world pixels, or `null` without one. */
  function bubbleTopWorld(id: string): ScreenPoint | null {
    const top = bubbleTops.get(id)
    if (!top || !camera) return null
    const p = unapplyCamera(camera, top)
    return { x: p.x, y: p.y - BUBBLE_ARROW_GAP / camera.scale }
  }

  function update(ticker: Ticker): void {
    still = reducedMotion()
    const contrastOn = highContrast()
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
    ambient.layer.visible = !contrastOn
    ambient.update(app.screen.width, app.screen.height, ticker.lastTime, still)
    updateAmbience(frame.current.day.phase, ticker.deltaMS)
    const carriers = new Set<PlayerId>()
    for (const can of frame.current.cans) {
      if (can.location.kind === 'player') carriers.add(can.location.playerId)
    }
    for (const p of frame.current.players) if (p.carrying !== null) carriers.add(p.id)
    // The gauges are built into the machines, but for high contrast's (and the shaker's seconds).
    // (Read before the people are posed: a hammering arm swings by them.)
    const built = !contrastOn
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
    store3d.posePlayers(views, carriers, frame, pose)
    const customerViews = interpolateCustomers(frame, config)
    store3d.poseCustomers(customerViews, frame, pose)
    updateCustomers(customerViews, ticker)
    // Where what each player carries stands on screen.
    const hands = new Map<PlayerId, ScreenPoint>()
    for (const { id, x, y } of views) {
      const held = store3d.carryOffset(id)
      const feet = worldToScreen(x, y)
      if (held) hands.set(id, { x: feet.x + held.x, y: feet.y + held.y })
    }
    for (const view of doors) updateDoor(view, frame.current, ticker.deltaMS)
    const hud = hudSpace()
    bubbleTops = bubbles.update({
      state: current,
      now: ordersTick,
      customers: customerViews,
      camera,
      view: { width: app.screen.width, height: app.screen.height },
      insets: hud.insets,
      obstacles: hud.obstacles,
      self: () => (self && camera ? characterBox(camera, self) : null),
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
      customerTop: bubbleTopWorld,
    })
    const ticket = highlightedCustomer(customerViews, highlightedOrder())
    marks.updateTicket(ticket, ticker.lastTime)
    const cans = canSpots(frame.current.cans, offsets, (id) => hands.get(id), stations)
    supplies.update(frame.current, (id) => hands.get(id), contrastOn)
    effects.update(frame.current, ticker.lastTime, still, contrastOn)
    const focus =
      frame.focus !== undefined ? frame.focus : findFocus(frame.current, localId, config)
    const shown = shelfCard(frame.current, focus, config)
    labels.updateShelfCard(shown, (id) => cans.get(id))
    // The can in focus has the focus arrow (and on a shelf the card) there already.
    const wanted = orderCan(frame.current, highlightedOrder(), config)
    const pointAt = wanted && !canInFocus(wanted, focus) ? cans.get(wanted.id) : undefined
    marks.updateCanArrow(pointAt, ticker.lastTime)
    labels.updateMixerIcons(mixerIcons(frame.current, config), (id) => stations.get(id))
    labels.updateMoneyFloats(moneyFloats(frame.current, frame.alpha, config), still)
    // 6.1: only where Interact would do something; a spot that only says why not gets no mark
    // (the HUD still shows the reason).
    const marked = markedFocus(focus)
    marks.updateFocus(marked, ticker.deltaMS)
    marks.updateTutorial(frame.current, marked, ticker.lastTime)
    const drawn = store3d.draw({
      state: frame.current,
      camera: { scale: labelLayer.scale.x, offsetX: labelLayer.x, offsetY: labelLayer.y },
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
      alpha: frame.alpha,
    })
    if (drawn) onDrawn()
  }

  app.ticker.add(update)
  return () => {
    app.ticker.remove(update)
    gauges.destroy()
    supplies.destroy()
    effects.destroy()
    pings.destroy()
    bubbles.destroy()
    labels.destroy()
    ambient.destroy()
    store3d.destroy()
    marks.destroy()
    app.destroy(true, { children: true })
  }
}

/** The box a player's character fills on the canvas. */
function characterBox(camera: Camera, at: { x: number; y: number }): Rect {
  const feet = worldToScreen(at.x, at.y)
  const { x, y } = applyCamera(camera, {
    x: feet.x + CHARACTER.left,
    y: feet.y + CHARACTER.top,
  })
  return {
    x,
    y,
    width: (CHARACTER.right - CHARACTER.left) * camera.scale,
    height: (CHARACTER.bottom - CHARACTER.top) * camera.scale,
  }
}
