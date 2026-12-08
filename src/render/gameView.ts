import {
  Application,
  ColorMatrixFilter,
  Container,
  Graphics,
  Sprite,
  Text,
  type Ticker,
} from 'pixi.js'
import {
  CONFIG,
  findFocus,
  type Can,
  type Config,
  type Focus,
  type PlayerId,
  type Station,
  type StoreLayout,
} from '@/src/sim'
import { createPlaceholderAtlas, type ArtAtlas } from './atlas'
import { canKey, type ArtKey, type CharacterLook } from './artKeys'
import { canTags, type CanTag } from './canTags'
import { fitCamera, storeBounds } from './camera'
import { createDepthSorter, type DepthSorter, type Footprint } from './depth'
import { canGroupPlaces, groupOffset, moneyFloats, type MoneyFloatView } from './deliveryViews'
import { createCustomerBadge, updateCustomerBadge, type CustomerBadge } from './customerBadges'
import {
  interpolateCustomers,
  interpolatePlayers,
  type CustomerView,
  type FrameSource,
  type PlayerView,
} from './interpolate'
import { worldToScreen } from './iso'
import { isoRoundedRect } from './isoShapes'
import { createMachineGauges, type StationOffset } from './machineGauges'
import { mixerIcons, type MixerIcon } from './machineIcons'
import { PALETTE } from './palette'
import { TICKET_RING_HALF, highlightedCustomer } from './ticketHighlight'
import { ART_HEIGHTS } from './artHeights'
import {
  FOCUS_MARKER_LIFT,
  carriedCanOffset,
  customerPose,
  planFloor,
  planObjects,
  playerFootprint,
  playerPose,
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
  config?: Config
}

export interface GameView {
  /** Settles once the canvas is up (or rejects if Pixi can't start, e.g. without WebGL). */
  readonly ready: Promise<void>
  /** Stops drawing and removes the canvas. Safe to call at any time, any number of times. */
  destroy(): void
}

const DEFAULT_NAMES: Record<PlayerId, string> = { p1: 'Player 1', p2: 'Player 2' }
const DEFAULT_LOOKS: Record<PlayerId, CharacterLook> = { p1: 'teal', p2: 'orange' }

/** Canvas pixels kept clear around the store when the camera fits it to the window. */
const CAMERA_MARGIN = 24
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
/** Gap between the top of a can and the bottom of its code tag, in world pixels. */
const CAN_TAG_GAP = 3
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

function startScene(app: Application, options: GameViewOptions): () => void {
  const config = options.config ?? CONFIG
  const names = { ...DEFAULT_NAMES, ...options.playerNames }
  const looks = { ...DEFAULT_LOOKS, ...options.looks }
  const atlas = createPlaceholderAtlas(app.renderer)
  const reducedMotion = options.reducedMotion ?? (() => false)
  let still = false

  // The world container is the camera: it is scaled and moved to fit the store in the canvas.
  const world = new Container()
  const floorLayer = new Container()
  const focusFloorLayer = new Container()
  const objectLayer = new Container({ sortableChildren: true })
  const labelLayer = new Container({ sortableChildren: true })
  world.addChild(floorLayer, focusFloorLayer, objectLayer, labelLayer)
  const localId = options.localPlayerId ?? 'p1'
  app.stage.addChild(world)

  let layout: StoreLayout | null = null
  let statics: { sprite: Sprite; footprint: Footprint }[] = []
  let stationSprites = new Map<
    string,
    { station: Station; sprite: Sprite; base: { x: number; y: number } }
  >()
  let depthSorter: DepthSorter = createDepthSorter([])
  const players = new Map<PlayerId, PlayerSprites>()
  const customers = new Map<string, CustomerSprites>()
  const cans = new Map<string, CanSprite>()
  const icons = new Map<string, { key: string; label: Container }>()
  const tags = new Map<string, { key: string; label: Container }>()
  const floats = new Map<number, Text>()
  // Lid station progress and blows, the shaker's clock and shaking.
  const gauges = createMachineGauges(labelLayer, config)

  // The local player's focus: an outline on the floor around the station, a brighter station and
  // a marker bobbing above the slot. Redrawn only when the focus changes.
  const focusOutline = new Graphics()
  focusFloorLayer.addChild(focusOutline)
  const focusMarker = new Graphics()
  focusMarker.zIndex = Number.MAX_SAFE_INTEGER
  labelLayer.addChild(focusMarker)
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
  labelLayer.addChild(ticketArrow)
  const highlightedOrder = options.highlightedOrder ?? (() => null)
  let focusKey = ''
  let focusSprite: Sprite | null = null
  let focusTime = 0
  let viewW = -1
  let viewH = -1

  function buildLayout(next: StoreLayout): void {
    layout = next
    for (const child of floorLayer.removeChildren()) child.destroy()
    for (const { sprite } of statics) sprite.destroy()
    for (const plan of planFloor(next)) {
      const p = worldToScreen(plan.x, plan.y)
      floorLayer.addChild(placeSprite(atlas, plan.key, p.x, p.y))
    }
    const plans = planObjects(next)
    statics = plans.map((plan) => {
      const p = worldToScreen(plan.footprint.minX, plan.footprint.minY)
      const sprite = placeSprite(atlas, plan.key, p.x, p.y)
      objectLayer.addChild(sprite)
      return { sprite, footprint: plan.footprint }
    })
    stationSprites = new Map()
    for (const station of next.stations) {
      const index = plans.findIndex((plan) => plan.id === `station-${station.id}`)
      if (index < 0) continue
      const sprite = statics[index].sprite
      stationSprites.set(station.id, { station, sprite, base: { x: sprite.x, y: sprite.y } })
    }
    focusKey = '' // redraw the focus highlight against the new layout
    focusSprite = null
    // Walls and stations never move, so their relations are worked out once per layout.
    depthSorter = createDepthSorter(statics.map((st) => st.footprint))
    viewW = -1 // refit the camera to the new size
  }

  function updateCamera(next: StoreLayout): void {
    const { width, height } = app.screen
    if (width === viewW && height === viewH) return
    viewW = width
    viewH = height
    const bounds = storeBounds(next.width, next.height, {
      above: ART_HEIGHTS.backWall + 16,
      below: ART_HEIGHTS.frontWall + 16,
    })
    const camera = fitCamera(bounds, { width, height }, CAMERA_MARGIN)
    world.scale.set(camera.scale)
    world.position.set(camera.offsetX, camera.offsetY)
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

  /** Moves the ring and arrow to the selected ticket's customer, or hides them. */
  function updateTicketHighlight(view: CustomerView | null, ticker: Ticker): void {
    ticketRing.visible = view !== null
    ticketArrow.visible = view !== null
    if (!view) return
    const floor = worldToScreen(view.x, view.y)
    ticketRing.position.set(floor.x, floor.y)
    ticketRing.alpha = view.opacity
    ticketArrow.alpha = view.opacity
    // Above the mood badge (which bobs with the walk), bouncing gently unless motion is reduced.
    const badgeY = customers.get(view.id)?.badge.root.y ?? floor.y - ART_HEIGHTS.customerBadge
    const pulse = still ? 0 : (Math.sin(ticker.lastTime * FOCUS_PULSE_SPEED) + 1) / 2
    ticketArrow.position.set(floor.x, badgeY - TICKET_ARROW_GAP - pulse * FOCUS_MARKER_BOB)
  }

  function update(ticker: Ticker): void {
    still = reducedMotion()
    const frame = options.source.getFrame()
    if (frame.current.layout !== layout) buildLayout(frame.current.layout)
    updateCamera(frame.current.layout)

    const views = interpolatePlayers(frame, config)
    const halfSize = config.playerHalfSize / config.positionScale
    for (const view of views) updatePlayer(view, ticker.deltaMS)
    for (const [id, entry] of players) {
      const visible = views.some((v) => v.id === id)
      entry.body.visible = visible
      entry.label.visible = visible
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
    updateTicketHighlight(highlightedCustomer(customerViews, highlightedOrder()), ticker)
    depthSorter.order(movers).forEach((index, rank) => {
      const sprite =
        index < statics.length ? statics[index].sprite : moverSprites[index - statics.length]
      sprite.zIndex = rank
    })

    const offsets = gauges.update(frame.current, ticker.lastTime, ticker.deltaMS, still)
    for (const { station, sprite, base } of stationSprites.values()) {
      const offset = offsets.get(station.id)
      const moved = offset?.moveStation ? offset : undefined
      sprite.position.set(base.x + (moved?.dx ?? 0), base.y + (moved?.dy ?? 0))
    }
    updateCans(frame.current.cans, offsets)
    updateCanTags(canTags(frame.current, config))
    updateMixerIcons(mixerIcons(frame.current, config))
    updateMoneyFloats(moneyFloats(frame.current, frame.alpha, config))
    const focus =
      frame.focus !== undefined ? frame.focus : findFocus(frame.current, localId, config)
    updateFocus(focus, ticker.deltaMS)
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
        sprite.zIndex = holder.sprite.zIndex + 0.5 + loc.slot * 0.001 + place.index * 0.0001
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
  function updateCanTags(list: readonly CanTag[]): void {
    const seen = new Set<string>()
    for (const tag of list) {
      const can = cans.get(tag.canId)
      if (!can) continue
      seen.add(tag.canId)
      const key = `${tag.text}/${tag.swatch}`
      let entry = tags.get(tag.canId)
      if (!entry || entry.key !== key) {
        entry?.label.destroy({ children: true })
        entry = { key, label: createCanTag(tag) }
        labelLayer.addChild(entry.label)
        tags.set(tag.canId, entry)
      }
      const { sprite } = can
      entry.label.visible = sprite.visible
      entry.label.position.set(sprite.x, sprite.y - ART_HEIGHTS.can - CAN_TAG_GAP)
      entry.label.zIndex = sprite.y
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
      focusSprite = null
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
        focusSprite = sprite
      } else if (focus && customer) {
        // A customer to deliver to (or who won't take this paint): a ring at their feet and the
        // arrow over their badge, following them each frame below.
        const color = focus.action === 'unavailable' ? PALETTE.focusWarning : PALETTE.focus
        const h = CUSTOMER_FOCUS_HALF
        focusOutline
          .poly(isoRoundedRect(-h, -h, h, h, 0, h))
          .fill({ color, alpha: 0.25 })
          .stroke({ width: 6, color, join: 'round' })
        drawFocusMarker(focusMarker, color)
      }
    }
    if (customer) {
      // Customers walk: keep the ring under them and the arrow above their badge.
      const feet = customer.body.position
      const floor = worldToScreen(0, 0)
      focusOutline.position.set(feet.x - floor.x, feet.y - floor.y)
      focusMarker.position.set(customer.badge.root.x, customer.badge.root.y - TICKET_ARROW_GAP)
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
    floats.clear()
    app.destroy(true, { children: true })
    focusFilter.destroy()
    atlas.destroy()
  }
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
 * A can's code tag: a small swatch dot and the code ("BLU-02", or "Custom"), centred on its bottom
 * edge. The words carry the meaning; the dot is for looks.
 */
function createCanTag(tag: CanTag): Container {
  const label = new Container()
  const text = new Text({
    text: tag.text,
    resolution: 2,
    style: {
      fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
      fontSize: 18,
      fontWeight: '700',
      fill: PALETTE.ink,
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
    .fill(PALETTE.cream)
    .stroke({ width: 2, color: PALETTE.ink })
  const swatch = new Graphics()
    .circle(left + padX + dot / 2, top + height / 2, dot / 2)
    .fill(tag.swatch ?? PALETTE.cream)
    .stroke({ width: 1.5, color: PALETTE.ink })
  text.position.set(left + padX + dot + gap, top + padY)
  label.addChild(pill, swatch, text)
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
