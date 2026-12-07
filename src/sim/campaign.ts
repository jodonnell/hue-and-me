import { CONFIG, type Config } from './config'
import { PLAYER_IDS, createGame } from './game'
import { canId, contentsOf } from './cans'
import type { Apron, LobbyState } from './lobby'
import type { Can, CanContents, GameState, PlayerId, Stock, Unlocks } from './types'

/*
 * Campaign state: what carries over from one play session to the next, and what a save holds.
 *
 * Saves hold campaign state only, never what happens mid-day (player positions, cans in hands
 * or machines, timers). So far that is the two players' names and aprons, the cans kept on the
 * completed-paint shelf, the shared stock and what's unlocked. Later releases add the day number,
 * cash, the equipment layout, unfinished cans and paused machine timers here (and a save-format
 * migration in `src/save/` for older saves).
 *
 * Pure functions over plain data, like the rest of the sim.
 */

/** A player as the campaign remembers them. */
export interface CampaignPlayer {
  id: PlayerId
  /** Cleaned with `cleanName`; never empty. */
  name: string
  apron: Apron
}

/** A can kept between sessions (everything but its id), and the slot it sits in. */
export interface StoredCan extends CanContents {
  stationId: string
  slot: number
}

export interface CampaignState {
  /** Both players, in id order (`p1`, `p2`), wearing different aprons. */
  players: CampaignPlayer[]
  /** Cans on the completed-paint shelves (station type `shelf`), in slot order. */
  storedCans: StoredCan[]
  /** Shared supplies. */
  stock: Stock
  unlocks: Unlocks
}

/** Whether a station keeps its cans between sessions (only the completed-paint shelf, for now). */
function keepsCans(state: Pick<GameState, 'layout'>, stationId: string): boolean {
  return state.layout.stations.some((s) => s.id === stationId && s.type === 'shelf')
}

/**
 * The campaign as it stands in a running game: names and aprons from the lobby, the cans on the
 * shelves, the stock and the unlocks. Returns `null` unless the lobby has both players, each with an apron.
 */
export function captureCampaign(game: GameState, lobby: LobbyState): CampaignState | null {
  const players: CampaignPlayer[] = []
  for (const id of PLAYER_IDS) {
    const player = lobby.players.find((p) => p.id === id)
    if (!player?.apron) return null
    players.push({ id, name: player.name, apron: player.apron })
  }
  const storedCans: StoredCan[] = []
  for (const can of game.cans) {
    const { location } = can
    if (location.kind !== 'slot' || !keepsCans(game, location.stationId)) continue
    storedCans.push({ ...contentsOf(can), stationId: location.stationId, slot: location.slot })
  }
  return { players, storedCans, stock: game.stock, unlocks: game.unlocks }
}

/**
 * A new game (fresh spawn positions) with the campaign's stock, unlocks and stored cans. Each
 * stored can goes back into its own shelf slot if that still exists and is free, otherwise into
 * the first free shelf slot; cans with no room left are dropped.
 */
export function createGameFromCampaign(
  seed: number,
  campaign: CampaignState,
  config: Config = CONFIG
): GameState {
  const game = createGame(seed, config)
  const shelfSlots: { stationId: string; slot: number }[] = []
  for (const station of game.layout.stations) {
    if (station.type !== 'shelf') continue
    for (let slot = 0; slot < station.slots; slot++)
      shelfSlots.push({ stationId: station.id, slot })
  }
  const taken = new Set<string>()
  const key = (s: { stationId: string; slot: number }) => `${s.stationId}/${s.slot}`
  const cans: Can[] = []
  let nextCanId = game.nextCanId
  const place = (stored: StoredCan, where: { stationId: string; slot: number }) => {
    taken.add(key(where))
    cans.push({
      id: canId(nextCanId++),
      ...contentsOf(stored),
      location: { kind: 'slot', stationId: where.stationId, slot: where.slot },
    })
  }
  const unplaced: StoredCan[] = []
  // Own slots first, so a can that lost its slot never takes one another can still has.
  for (const stored of campaign.storedCans) {
    const own = shelfSlots.find((s) => s.stationId === stored.stationId && s.slot === stored.slot)
    if (own && !taken.has(key(own))) place(stored, own)
    else unplaced.push(stored)
  }
  for (const stored of unplaced) {
    const free = shelfSlots.find((s) => !taken.has(key(s)))
    if (free) place(stored, free)
  }
  return { ...game, cans, nextCanId, stock: campaign.stock, unlocks: campaign.unlocks }
}

/** A campaign's players with `selfId`'s player first: who this browser plays, and the partner. */
export function campaignSides(
  campaign: CampaignState,
  selfId: PlayerId
): { self: CampaignPlayer; partner: CampaignPlayer } | null {
  const self = campaign.players.find((p) => p.id === selfId)
  const partner = campaign.players.find((p) => p.id !== selfId)
  return self && partner ? { self, partner } : null
}
