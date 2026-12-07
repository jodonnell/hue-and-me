import { Application, Container, Graphics, Sprite, Text, type Ticker } from 'pixi.js'
import { CONFIG, type Config, type PlayerId, type StoreLayout } from '@/src/sim'
import { createPlaceholderAtlas, type ArtAtlas } from './atlas'
import type { ArtKey, CharacterLook } from './artKeys'
import { fitCamera, storeBounds } from './camera'
import { createDepthSorter, type DepthSorter, type Footprint } from './depth'
import { interpolatePlayers, type FrameSource, type PlayerView } from './interpolate'
import { worldToScreen } from './iso'
import { PALETTE } from './palette'
import { ART_HEIGHTS } from './placeholderArt'
import { planFloor, planObjects, playerFootprint, playerPose } from './scene'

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
}

function startScene(app: Application, options: GameViewOptions): () => void {
  const config = options.config ?? CONFIG
  const names = { ...DEFAULT_NAMES, ...options.playerNames }
  const looks = { ...DEFAULT_LOOKS, ...options.looks }
  const atlas = createPlaceholderAtlas(app.renderer)

  // The world container is the camera: it is scaled and moved to fit the store in the canvas.
  const world = new Container()
  const floorLayer = new Container()
  const objectLayer = new Container({ sortableChildren: true })
  const labelLayer = new Container({ sortableChildren: true })
  world.addChild(floorLayer, objectLayer, labelLayer)
  app.stage.addChild(world)

  let layout: StoreLayout | null = null
  let statics: { sprite: Sprite; footprint: Footprint }[] = []
  let depthSorter: DepthSorter = createDepthSorter([])
  const players = new Map<PlayerId, PlayerSprites>()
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
    statics = planObjects(next).map((plan) => {
      const p = worldToScreen(plan.footprint.minX, plan.footprint.minY)
      const sprite = placeSprite(atlas, plan.key, p.x, p.y)
      objectLayer.addChild(sprite)
      return { sprite, footprint: plan.footprint }
    })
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
      entry = { body, label, key: null, walkTime: 0 }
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
    entry.walkTime = view.moving ? entry.walkTime + deltaMs : 0
    const bob = Math.abs(Math.sin(entry.walkTime * BOB_SPEED)) * BOB_HEIGHT
    const p = worldToScreen(view.x, view.y)
    entry.body.position.set(p.x, p.y - bob)
    entry.body.scale.x = pose.flip ? -1 : 1
    entry.label.position.set(p.x, p.y - ART_HEIGHTS.nameLabel - bob)
    // Nearer players' labels overlap further ones'.
    entry.label.zIndex = p.y
  }

  function update(ticker: Ticker): void {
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
    depthSorter.order(movers).forEach((index, rank) => {
      const sprite =
        index < statics.length ? statics[index].sprite : moverSprites[index - statics.length]
      sprite.zIndex = rank
    })
  }

  app.ticker.add(update)
  return () => {
    app.ticker.remove(update)
    app.destroy(true, { children: true })
    atlas.destroy()
  }
}

function placeSprite(atlas: ArtAtlas, key: ArtKey, x: number, y: number): Sprite {
  const frame = atlas.frame(key)
  const sprite = new Sprite({ texture: frame.texture, anchor: frame.anchor })
  sprite.position.set(x, y)
  return sprite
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
