import { CONFIG, diagonalMovePerTick, movePerTick, type Config } from './config'
import { FOCUS_ACTIONS } from './interaction'
import { log } from './log'
import { INGREDIENT_IDS, SHEEN_IDS } from './paint'
import { isDirection } from './equipment'
import { isProductId } from './products'
import { isSolidTile } from './store'
import { isCartProduct, isPack } from './purchasing'
import { toTutorialCommand } from './tutorial'
import type {
  Axis,
  CanReview,
  CartChange,
  Focus,
  DayStep,
  EndDayVote,
  MachineMove,
  OrderClaim,
  Player,
  PlayerAction,
  PlayerId,
  PlayerInput,
  StoreLayout,
} from './types'

/*
 * Player movement with integer, axis-separated collision.
 *
 * A player is a square box centred on its position. Each tick it moves along x, then along y;
 * each axis stops at the first obstacle (solid tile or other player) in its path. Because the axes
 * are resolved separately, walking diagonally into a wall keeps the other axis moving, so players
 * slide along walls instead of sticking. Inside an obstacle it already overlaps (e.g. after a
 * snapshot correction) a player may only move away from that obstacle's centre, so it can always
 * get out but never walk through.
 *
 * Movement of one player depends only on the layout, the other players' positions and that
 * player's input, so the guest can predict its own movement with the same function.
 */

export const IDLE_INPUT: PlayerInput = { moveX: 0, moveY: 0, action: 'none' }

const ACTIONS: readonly PlayerAction[] = [
  'none',
  'interact',
  'mixerCancel',
  'mixerEmpty',
  'mixerTake',
  'claimOrder',
  'dayReady',
  'reviewCan',
  'cartChange',
  'restock',
  'moveMachine',
  'endDay',
  'tutorial',
]

/** An order claim from untrusted input, or `null` if malformed. */
export function toClaim(value: unknown): OrderClaim | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const orderNumber = Object.hasOwn(record, 'orderNumber') ? record.orderNumber : undefined
  const mine = Object.hasOwn(record, 'mine') ? record.mine : undefined
  if (typeof orderNumber !== 'number' || !Number.isSafeInteger(orderNumber) || orderNumber < 1) {
    return null
  }
  if (typeof mine !== 'boolean') return null
  return { orderNumber, mine }
}

/** A day step from untrusted input, or `null` if malformed. */
export function toDayStep(value: unknown): DayStep | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const day = Object.hasOwn(record, 'day') ? record.day : undefined
  const step = Object.hasOwn(record, 'step') ? record.step : undefined
  if (typeof day !== 'number' || !Number.isSafeInteger(day) || day < 1) return null
  if (step !== 'open' && step !== 'next') return null
  return { day, step }
}

/** An end-day vote from untrusted input, or `null` if malformed: a day from 1 and a boolean. */
export function toEndDayVote(value: unknown): EndDayVote | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const day = Object.hasOwn(record, 'day') ? record.day : undefined
  const vote = Object.hasOwn(record, 'vote') ? record.vote : undefined
  if (typeof day !== 'number' || !Number.isSafeInteger(day) || day < 1) return null
  if (typeof vote !== 'boolean') return null
  return { day, vote }
}

/** Can ids as the sim makes them (`can-<n>`, the number captured). */
export const CAN_ID = /^can-([1-9][0-9]{0,15})$/

/** A round-end review mark from untrusted input, or `null` if malformed. */
export function toCanReview(value: unknown): CanReview | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const day = Object.hasOwn(record, 'day') ? record.day : undefined
  const canId = Object.hasOwn(record, 'canId') ? record.canId : undefined
  const keep = Object.hasOwn(record, 'keep') ? record.keep : undefined
  if (typeof day !== 'number' || !Number.isSafeInteger(day) || day < 1) return null
  if (typeof canId !== 'string' || !CAN_ID.test(canId) || typeof keep !== 'boolean') return null
  return { day, canId, keep }
}

/**
 * A shopping cart change from untrusted input, or `null` if malformed: a day step, a known
 * product, a package size index below the most sizes a product has and a whole, non-zero number
 * of packages (at most `maxDelta` either way). Whether that product comes in that size is checked
 * by the sim.
 */
export function toCartChange(
  value: unknown,
  maxDelta: number,
  config: Config = CONFIG
): CartChange | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const step = toDayStep(Object.hasOwn(record, 'step') ? record.step : undefined)
  const product = Object.hasOwn(record, 'product') ? record.product : undefined
  const pack = Object.hasOwn(record, 'pack') ? record.pack : undefined
  const delta = Object.hasOwn(record, 'delta') ? record.delta : undefined
  if (!step || !isCartProduct(product)) return null
  if (typeof pack !== 'number' || !Number.isSafeInteger(pack) || pack < 0) return null
  if (!isPack(product, pack, config)) return null
  if (typeof delta !== 'number' || !Number.isSafeInteger(delta) || delta === 0) return null
  if (Math.abs(delta) > maxDelta) return null
  return { step, product, pack, delta }
}

/** Station ids as config and the sim make them: lowercase words joined by dashes. */
const STATION_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+){0,7}$/

/** Longest station id a machine move may name. */
const MAX_STATION_ID = 64

/**
 * A machine move from untrusted input, or `null` if malformed: a day step, a station id, a tile
 * (whole numbers from 0 to `maxTile`) and a side. Whether the machine can go there is checked by
 * the sim.
 */
export function toMachineMove(value: unknown, maxTile: number): MachineMove | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const get = (key: string) => (Object.hasOwn(record, key) ? record[key] : undefined)
  const step = toDayStep(get('step'))
  const stationId = get('stationId')
  const x = get('x')
  const y = get('y')
  const facing = get('facing')
  if (!step || typeof stationId !== 'string' || stationId.length > MAX_STATION_ID) return null
  if (!STATION_ID.test(stationId) || !isDirection(facing)) return null
  const tile = (n: unknown): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= maxTile
  if (!tile(x) || !tile(y)) return null
  return { step, stationId, x, y, facing }
}

/** A seen focus from untrusted input: a fresh `Focus`, `null`, or `undefined` if malformed. */
function toFocus(value: unknown): Focus | null | undefined {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const { stationId, slot, action } = record
  if (typeof stationId !== 'string') return undefined
  if (slot !== null && !(typeof slot === 'number' && Number.isSafeInteger(slot) && slot >= 0)) {
    return undefined
  }
  const focusAction = FOCUS_ACTIONS.find((a) => a === action)
  if (!focusAction) return undefined
  return { stationId, slot, action: focusAction }
}

function toAxis(value: unknown): Axis | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return value > 0 ? 1 : value < 0 ? -1 : 0
}

function toAction(value: unknown): PlayerAction | null {
  if (value === undefined) return 'none'
  return typeof value === 'string' && ACTIONS.includes(value as PlayerAction)
    ? (value as PlayerAction)
    : null
}

/**
 * Turns untrusted input (e.g. from the guest) into a valid `PlayerInput`: each axis becomes -1, 0
 * or 1 by sign; anything that isn't a finite number becomes 0. A missing or unknown action becomes
 * `none`. `hold` is kept only when it is exactly `true`, and `pour` only when it names a known
 * ingredient (anything else there is dropped, pouring nothing). `sheen` and `supply` (a product,
 * 5.10) are kept only with `interact`, `claim` only with `claimOrder`, and `ready` (a boolean) and
 * `readyFor` (a day step) only with `dayReady`, `review` only with `reviewCan`, and `cart` only
 * with `cartChange`, `restock` (a day step) only with `restock`; an unknown sheen or supply, a
 * malformed claim, ready mark, review mark, cart change, machine move (`machine`, only with
 * `moveMachine`) or end-day vote (`endDay`, only with `endDay`) or tutorial command (`tutorial`,
 * only with `tutorial`) drop the command.
 */
export function sanitizeInput(raw: unknown, config: Config = CONFIG): PlayerInput {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const moveX = toAxis(record.moveX)
  const moveY = toAxis(record.moveY)
  if (moveX === null || moveY === null) {
    // `typeof` can't throw, unlike String() on a hostile object such as { toString: 1 }.
    log.warn('Invalid movement input replaced with idle axes', {
      moveX: typeof record.moveX,
      moveY: typeof record.moveY,
    })
  }
  const action = toAction(record.action)
  if (action === null) {
    log.warn('Invalid action input ignored', { action: typeof record.action })
  }
  const input: PlayerInput = { moveX: moveX ?? 0, moveY: moveY ?? 0, action: action ?? 'none' }
  if (Object.hasOwn(record, 'seenFocus') && record.seenFocus !== undefined) {
    const seenFocus = toFocus(record.seenFocus)
    if (seenFocus === undefined) {
      // A command whose seen focus can't be read can't be checked, so it is dropped.
      log.warn('Invalid seen focus; command ignored', { seenFocus: typeof record.seenFocus })
      input.action = 'none'
    } else {
      input.seenFocus = seenFocus
    }
  }
  if (input.action === 'interact' && Object.hasOwn(record, 'sheen') && record.sheen !== undefined) {
    const sheen = SHEEN_IDS.find((s) => s === record.sheen)
    if (sheen) input.sheen = sheen
    else {
      log.warn('Invalid sheen; command ignored', { sheen: typeof record.sheen })
      input.action = 'none'
    }
  }
  if (
    input.action === 'interact' &&
    Object.hasOwn(record, 'supply') &&
    record.supply !== undefined
  ) {
    if (isProductId(record.supply)) input.supply = record.supply
    else {
      log.warn('Invalid supply; command ignored', { supply: typeof record.supply })
      input.action = 'none'
    }
  }
  if (Object.hasOwn(record, 'hold') && record.hold === true) input.hold = true
  if (Object.hasOwn(record, 'missing') && record.missing === true) input.missing = true
  if (Object.hasOwn(record, 'pour') && record.pour !== undefined) {
    const pour = INGREDIENT_IDS.find((i) => i === record.pour)
    if (pour) input.pour = pour
    else log.warn('Invalid pour ignored', { pour: typeof record.pour })
  }
  if (input.action === 'dayReady') {
    const ready = Object.hasOwn(record, 'ready') ? record.ready : undefined
    const readyFor = toDayStep(Object.hasOwn(record, 'readyFor') ? record.readyFor : undefined)
    if (typeof ready === 'boolean' && readyFor) {
      input.ready = ready
      input.readyFor = readyFor
    } else {
      log.warn('Invalid ready mark; command ignored', { ready: typeof ready })
      input.action = 'none'
    }
  }
  if (input.action === 'reviewCan') {
    const review = toCanReview(Object.hasOwn(record, 'review') ? record.review : undefined)
    if (review) input.review = review
    else {
      log.warn('Invalid review mark; command ignored', { review: typeof record.review })
      input.action = 'none'
    }
  }
  if (input.action === 'cartChange') {
    const raw = Object.hasOwn(record, 'cart') ? record.cart : undefined
    const cart = toCartChange(raw, config.purchasing.maxPacksPerLine, config)
    if (cart) input.cart = cart
    else {
      log.warn('Invalid cart change; command ignored', { cart: typeof raw })
      input.action = 'none'
    }
  }
  if (input.action === 'restock') {
    const raw = Object.hasOwn(record, 'restock') ? record.restock : undefined
    const restock = toDayStep(raw)
    if (restock) input.restock = restock
    else {
      log.warn('Invalid restock; command ignored', { restock: typeof raw })
      input.action = 'none'
    }
  }
  if (input.action === 'moveMachine') {
    const raw = Object.hasOwn(record, 'machine') ? record.machine : undefined
    const machine = toMachineMove(raw, Number.MAX_SAFE_INTEGER)
    if (machine) input.machine = machine
    else {
      log.warn('Invalid machine move; command ignored', { machine: typeof raw })
      input.action = 'none'
    }
  }
  if (input.action === 'endDay') {
    const raw = Object.hasOwn(record, 'endDay') ? record.endDay : undefined
    const endDay = toEndDayVote(raw)
    if (endDay) input.endDay = endDay
    else {
      log.warn('Invalid end-day vote; command ignored', { endDay: typeof raw })
      input.action = 'none'
    }
  }
  if (input.action === 'tutorial') {
    const raw = Object.hasOwn(record, 'tutorial') ? record.tutorial : undefined
    const tutorial = toTutorialCommand(raw)
    if (tutorial) input.tutorial = tutorial
    else {
      log.warn('Invalid tutorial command; command ignored', { tutorial: typeof raw })
      input.action = 'none'
    }
  }
  if (input.action === 'claimOrder') {
    const claim = toClaim(Object.hasOwn(record, 'claim') ? record.claim : undefined)
    if (claim) input.claim = claim
    else {
      log.warn('Invalid order claim; command ignored', { claim: typeof record.claim })
      input.action = 'none'
    }
  }
  return input
}

/** Axis-aligned box in position units; min edges inclusive, max edges exclusive. */
interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function playerBox(player: Readonly<Pick<Player, 'x' | 'y'>>, halfSize: number): Box {
  return {
    minX: player.x - halfSize,
    minY: player.y - halfSize,
    maxX: player.x + halfSize,
    maxY: player.y + halfSize,
  }
}

/** Solid tiles overlapping a box, as boxes. */
function solidTilesIn(layout: StoreLayout, box: Box, tileSize: number): Box[] {
  const result: Box[] = []
  const firstX = Math.floor(box.minX / tileSize)
  const lastX = Math.floor((box.maxX - 1) / tileSize)
  const firstY = Math.floor(box.minY / tileSize)
  const lastY = Math.floor((box.maxY - 1) / tileSize)
  for (let ty = firstY; ty <= lastY; ty++) {
    for (let tx = firstX; tx <= lastX; tx++) {
      if (isSolidTile(layout, tx, ty)) {
        result.push({
          minX: tx * tileSize,
          minY: ty * tileSize,
          maxX: (tx + 1) * tileSize,
          maxY: (ty + 1) * tileSize,
        })
      }
    }
  }
  return result
}

/**
 * How far a box can move along one axis (towards `delta`) before touching an obstacle that lies
 * ahead of it and overlaps it on the other axis.
 */
function sweep(box: Box, axis: 'x' | 'y', delta: number, obstacles: readonly Box[]): number {
  const [min, max, crossMin, crossMax] =
    axis === 'x'
      ? (['minX', 'maxX', 'minY', 'maxY'] as const)
      : (['minY', 'maxY', 'minX', 'maxX'] as const)
  let allowed = delta
  for (const other of obstacles) {
    if (other[crossMin] >= box[crossMax] || other[crossMax] <= box[crossMin]) continue
    if (other[min] >= box[max]) {
      if (delta > 0) allowed = Math.min(allowed, other[min] - box[max])
    } else if (other[max] <= box[min]) {
      if (delta < 0) allowed = Math.max(allowed, other[max] - box[min])
    } else {
      // Already overlapping: only moves away from the obstacle's centre are allowed, so a player
      // stuck inside something can get out but never walk deeper into it or through it.
      // Centres are compared doubled to stay in whole numbers.
      const boxCentre = box[min] + box[max]
      const otherCentre = other[min] + other[max]
      if (delta > 0 && boxCentre < otherCentre) allowed = Math.min(allowed, 0)
      if (delta < 0 && boxCentre > otherCentre) allowed = Math.max(allowed, 0)
    }
  }
  return allowed
}

/** Moves a box along one axis as far as obstacles allow; returns the distance moved. */
function moveAxis(
  layout: StoreLayout,
  box: Box,
  axis: 'x' | 'y',
  delta: number,
  others: readonly Box[],
  tileSize: number
): number {
  if (delta === 0) return 0
  const target: Box =
    axis === 'x'
      ? { ...box, minX: box.minX + delta, maxX: box.maxX + delta }
      : { ...box, minY: box.minY + delta, maxY: box.maxY + delta }
  const swept: Box = {
    minX: Math.min(box.minX, target.minX),
    minY: Math.min(box.minY, target.minY),
    maxX: Math.max(box.maxX, target.maxX),
    maxY: Math.max(box.maxY, target.maxY),
  }
  return sweep(box, axis, delta, [...solidTilesIn(layout, swept, tileSize), ...others])
}

/**
 * True if a player standing at its position overlaps no solid tile and none of `others`.
 * Used to check spawn positions.
 */
export function isPlayerPlacementFree(
  layout: StoreLayout,
  target: Readonly<Pick<Player, 'x' | 'y'>>,
  others: readonly Readonly<Pick<Player, 'x' | 'y'>>[],
  config: Config = CONFIG
): boolean {
  const halfSize = config.playerHalfSize
  const box = playerBox(target, halfSize)
  if (solidTilesIn(layout, box, config.positionScale).length > 0) return false
  return others.every((other) => {
    const o = playerBox(other, halfSize)
    return o.minX >= box.maxX || o.maxX <= box.minX || o.minY >= box.maxY || o.maxY <= box.minY
  })
}

/**
 * Returns the player after one tick of movement with the given input. Does not modify its
 * arguments. Other players in `players` block movement.
 */
export function movePlayer(
  layout: StoreLayout,
  players: readonly Player[],
  id: PlayerId,
  input: PlayerInput,
  config: Config = CONFIG
): Player {
  const player = players.find((p) => p.id === id)
  if (!player) throw new Error(`No player with id "${id}"`)
  const { moveX, moveY } = input
  if (moveX === 0 && moveY === 0) return { ...player, moving: false }

  const step = moveX !== 0 && moveY !== 0 ? diagonalMovePerTick(config) : movePerTick(config)
  const halfSize = config.playerHalfSize
  const tileSize = config.positionScale
  const others = players.filter((p) => p.id !== id).map((p) => playerBox(p, halfSize))

  const box = playerBox(player, halfSize)
  const dx = moveAxis(layout, box, 'x', moveX * step, others, tileSize)
  box.minX += dx
  box.maxX += dx
  const dy = moveAxis(layout, box, 'y', moveY * step, others, tileSize)

  return {
    ...player,
    x: player.x + dx,
    y: player.y + dy,
    facingX: moveX,
    facingY: moveY,
    moving: dx !== 0 || dy !== 0,
  }
}
