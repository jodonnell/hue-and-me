import { CONFIG, type Config } from './config'
import { PLAYER_IDS, createGame } from './game'
import { canBeHammered, canId, contentsOf, inShaker } from './cans'
import { newDay, settleReview } from './days'
import { canGroupProblem } from './delivery'
import {
  arrangedStations,
  isAutoLid,
  placedMachines,
  withArrangedStations,
  withPlacedMachines,
  type ArrangedStation,
  type PlacedMachine,
} from './equipment'
import { expansionsOwned, withExpansions } from './expansions'
import { placeProblem } from './finishing'
import type { Apron, LobbyState } from './lobby'
import { cansValue, recordClosing, recordWaste } from './ledger'
import { log } from './log'
import { fitFront } from './restocking'
import { builtShelves, withShelves, type BuiltShelf } from './storage'
import type {
  Can,
  CanContents,
  ClosingValue,
  FrontStock,
  GameState,
  PlayerId,
  Station,
  Stock,
  StoreStats,
  Unlocks,
  Upgrades,
} from './types'
import { earnDayUnlocks } from './unlocks'
import { upgradedConfig } from './upgrades'

/*
 * Campaign state: what carries over from one play session to the next, and what a save holds.
 *
 * Saves hold campaign state, never what happens mid-day: no customers or orders, no player
 * positions or open panels. They do hold every can in the store wherever it is (in a station,
 * a machine or a player's hands) with its progress, the shared cash and stock, the running
 * totals, the two players' names and aprons, what's unlocked, the day to play next and how big
 * the completed-paint shelf is (its upgrades, see `storage.ts`), the store upgrades bought (6.9,
 * see `upgrades.ts`), the expansions bought (see
 * `expansions.ts`), the machines bought (in the order bought, see `equipment.ts`: built again in
 * that order, they stand where they stood) and where players moved the stations the store came
 * with (6.8, `arranged`), and the colours sold (9.2, the wall of colours).
 *
 * Saving a running game (`captureCampaign`) settles what can't wait for the next session: cans
 * set aside for an order become plain finished paint, since orders aren't saved (a can in the
 * mixer is saved as poured so far). A shaker's progress and a
 * half-hammered lid are kept as they are.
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

/** A can kept between sessions in a player's hands. */
export interface CarriedCan extends CanContents {
  playerId: PlayerId
}

export interface CampaignState {
  /** Both players, in id order (`p1`, `p2`), wearing different aprons. */
  players: CampaignPlayer[]
  /** Cans in station slots (shelves, counters, the pickup area, machines), in can order. */
  storedCans: StoredCan[]
  /** Cans in the players' hands, in can order. */
  carriedCans: CarriedCan[]
  /** The warehouse's stock (where purchases land). */
  stock: Stock
  /**
   * The supplies up front (5.10): the can supply and each mixer's canisters. A case
   * or cartridge in a player's hands isn't saved: its stock never left the warehouse.
   */
  front: FrontStock
  unlocks: Unlocks
  /** Tiers of each store upgrade bought (6.9, see `upgrades.ts`). */
  upgrades: Upgrades
  /** Shared cash, in whole dollars. */
  cash: number
  /** Still owed on the emergency supplier credit, surcharge included (see `credit.ts`). */
  creditOwed: number
  /** Running totals (sales, customers served and lost, ...). */
  stats: StoreStats
  /** What the last round-end review kept, at material cost (see `ledger.ts`). */
  closing: ClosingValue
  /** The completed-paint shelf's units built, with their slots (see `storage.ts`). */
  shelves: BuiltShelf[]
  /** How many of the expansions (`CONFIG.expansions`, bought in order) the store has. */
  expansions: number
  /**
   * The machines bought (beyond the starting store's), in the order bought, each with where it
   * stands (moved there between days, see `arrange.ts`).
   */
  machines: PlacedMachine[]
  /**
   * The stations the store came with that players moved or turned (6.8, see `arrange.ts`), each
   * with where it stands; the rest stand where config puts them.
   */
  arranged: ArrangedStation[]
  /** The wall of colours (9.2): each colour sold, once, in the order first sold (`colorWall.ts`). */
  colorsSold: string[]
  /**
   * The day a continued game starts on (before opening): the day after the one saved, if it was
   * over (lights out or results), otherwise the day saved, played again from the start.
   */
  day: number
}

/** The day a continued campaign starts on (see `CampaignState.day`). */
function dayToContinue(game: Pick<GameState, 'day'>): number {
  const over = game.day.phase === 'lightsOut' || game.day.phase === 'results'
  return game.day.number + (over ? 1 : 0)
}

/**
 * A running game with its unfinished business settled for saving: a day that is over (lights out
 * or results) has its round-end review carried out as it stands (`settleReview`; at lights out,
 * the review the results would start with), since the save continues at the next day, and cans
 * set aside for an order are plain finished paint again. When the review was carried out, its
 * closing figures are recorded too, so they match the cans saved.
 */
function settleForSave(game: GameState, config: Config = CONFIG): GameState {
  const reviewed = settleReview(game, config)
  const settled: GameState = {
    ...reviewed,
    cans: reviewed.cans.map((c) =>
      c.state === 'ready' ? { ...c, state: 'finished', assignment: null } : c
    ),
  }
  return reviewed === game ? settled : recordClosing(settled, game.day.number, config)
}

/**
 * The campaign as it stands in a running game (settled with `settleForSave`): names and aprons
 * from the lobby, every can, the stock, cash, totals and unlocks. Returns `null` unless the lobby
 * has both players, each with an apron, and always for a tutorial (5.5: it's never saved, so it
 * can't change a campaign).
 */
export function captureCampaign(
  game: GameState,
  lobby: LobbyState,
  config: Config = CONFIG
): CampaignState | null {
  if (game.tutorial) return null
  const players: CampaignPlayer[] = []
  for (const id of PLAYER_IDS) {
    const player = lobby.players.find((p) => p.id === id)
    if (!player?.apron) return null
    players.push({ id, name: player.name, apron: player.apron })
  }
  const settled = settleForSave(game, config)
  const storedCans: StoredCan[] = []
  const carriedCans: CarriedCan[] = []
  for (const can of settled.cans) {
    const { location } = can
    if (location.kind === 'slot') {
      storedCans.push({ ...contentsOf(can), stationId: location.stationId, slot: location.slot })
    } else {
      carriedCans.push({ ...contentsOf(can), playerId: location.playerId })
    }
  }
  return {
    players,
    storedCans,
    carriedCans,
    stock: settled.stock,
    front: settled.front,
    unlocks: settled.unlocks,
    upgrades: { ...settled.upgrades },
    cash: settled.cash,
    creditOwed: settled.creditOwed,
    stats: { ...settled.stats },
    closing: { ...settled.closing },
    shelves: builtShelves(settled.layout, config),
    expansions: expansionsOwned(settled.layout, config),
    machines: placedMachines(settled.layout, config),
    arranged: arrangedStations(settled.layout, config),
    colorsSold: [...settled.colorsSold],
    day: dayToContinue(settled),
  }
}

/**
 * Whether a restored can may go into a slot already holding `others`: a shaking can (paint or a
 * base, 8.1) only into a shaker (and nothing else into one), a lid station only what it would take or a can sealed there
 * (an auto-lid hammer only a can it lidded), the pickup area a group of finished paint, any other
 * slot one can.
 */
function fitsSlot(
  station: Readonly<Station>,
  can: Readonly<CanContents>,
  others: readonly CanContents[],
  config: Config
): boolean {
  // 8.1: a base mid-shake (`baseShaking`) belongs in a shaker too.
  if (inShaker(can) !== (station.type === 'shaker')) return false
  if (station.type === 'lidStation') {
    // A sealed can waits there to be taken (it was sealed in place). The auto-lid hammer only
    // ever holds a can it has lidded: anything else would never be sealed.
    const sealed = can.state === 'sealed'
    if (isAutoLid(station, config) && !sealed && !canBeHammered(can)) return false
    if (!sealed && placeProblem(station, can) !== null) return false
  }
  if (station.type === 'pickupArea') {
    return can.state === 'finished' && others.every((o) => o.state === 'finished')
  }
  return others.length === 0
}

/** Where a can that lost its place looks for a free slot: shelves, then counters, then the rest. */
function fallbackRank(station: Readonly<Station>): number {
  if (station.type === 'pickupArea') return 3
  if (station.type === 'shelf') return 0
  return station.type === 'frontCounter' ? 1 : 2
}

/**
 * A new game (fresh spawn positions), before opening on the campaign's day, with the campaign's
 * expansions, shelf (its units with their slots), machines (built in the order bought where they stood; one whose
 * place is taken goes to the first free spot, and one with no room left is left out), stock, cash,
 * credit owed, totals, unlocks, colours sold and cans; the day starts as every day does, with the unlocks the
 * campaign has earned by now added (`earnDayUnlocks`). A stored can goes back into its own slot if
 * that still exists and would take it, otherwise into the first free slot that would (shelves
 * first, then the front counter, then the rest); cans with no room left are thrown away (their
 * material cost recorded as waste). Carried cans go back into the same player's hands. A can saved
 * as set aside for an order (`ready`) or put away (`stored`, older saves) comes back as plain
 * finished paint, so it can be sold.
 */
export function createGameFromCampaign(
  seed: number,
  campaign: CampaignState,
  config: Config = CONFIG
): GameState {
  const fresh = createGame(seed, config)
  const expanded = withExpansions(fresh.layout, campaign.expansions, config)
  const shelved = withShelves(expanded, campaign.shelves, config)
  // Moved stations first (they were where they are before any machine bought since), then the
  // bought machines where they stood.
  const arranged =
    campaign.arranged.length === 0
      ? shelved
      : withArrangedStations(shelved, campaign.arranged, config)
  const game: GameState =
    campaign.machines.length === 0 && arranged === fresh.layout
      ? fresh
      : { ...fresh, layout: withPlacedMachines(arranged, campaign.machines, config).layout }
  const cans: Can[] = []
  let nextCanId = game.nextCanId
  const plain = (stored: CanContents): CanContents => {
    const contents = contentsOf(stored)
    // Set aside or put away (`stored`, only in older saves): plain finished paint, sellable.
    return contents.state === 'ready' || contents.state === 'stored'
      ? { ...contents, state: 'finished' }
      : contents
  }
  const occupants = (stationId: string, slot: number) =>
    cans.filter(
      (c) =>
        c.location.kind === 'slot' && c.location.stationId === stationId && c.location.slot === slot
    )
  const add = (contents: CanContents, location: Can['location']) => {
    cans.push({ id: canId(nextCanId++), ...contents, location, assignment: null })
  }
  const unplaced: CanContents[] = []
  const dropped: CanContents[] = []
  // Own slots first, so a can that lost its slot never takes one another can still has.
  for (const stored of campaign.storedCans) {
    const contents = plain(stored)
    const station = game.layout.stations.find((s) => s.id === stored.stationId)
    const fits =
      station !== undefined &&
      stored.slot < station.slots &&
      fitsSlot(station, contents, occupants(station.id, stored.slot), config)
    if (fits) add(contents, { kind: 'slot', stationId: stored.stationId, slot: stored.slot })
    else unplaced.push(contents)
  }
  for (const id of PLAYER_IDS) {
    const held = campaign.carriedCans.filter((c) => c.playerId === id).map(plain)
    const group = held.map((c) => ({ state: c.state, assignment: null }))
    if (canGroupProblem(group, 'player') === null) {
      for (const contents of held) add(contents, { kind: 'player', playerId: id })
    } else {
      unplaced.push(...held)
    }
  }
  const fallback = [...game.layout.stations].sort((a, b) => fallbackRank(a) - fallbackRank(b))
  for (const contents of unplaced) {
    let placed = false
    for (const station of fallback) {
      for (let slot = 0; slot < station.slots && !placed; slot++) {
        const here = occupants(station.id, slot)
        // A group in the pickup area only forms where cans were saved together.
        if (station.type === 'pickupArea' && here.length > 0) continue
        if (!fitsSlot(station, contents, here, config)) continue
        add(contents, { kind: 'slot', stationId: station.id, slot })
        placed = true
      }
      if (placed) break
    }
    if (!placed) {
      log.warn('Saved can dropped: no room for it', { state: contents.state })
      dropped.push(contents)
    }
  }
  // The front fitted to today's limits (as the store's upgrades make them, 6.9) and the mixers
  // standing (5.10).
  const supplies = fitFront(
    campaign.stock,
    campaign.front,
    game.layout,
    upgradedConfig(config, campaign.upgrades)
  )
  // A can with nowhere to go is thrown away: its material cost is waste, so it's still counted,
  // as are the canisters of a mixer that's gone.
  const restored = recordWaste(
    {
      ...game,
      cans,
      nextCanId,
      stock: supplies.stock,
      front: supplies.front,
      unlocks: campaign.unlocks,
      upgrades: { ...campaign.upgrades },
      cash: campaign.cash,
      creditOwed: campaign.creditOwed,
      stats: { ...campaign.stats },
      closing: { ...campaign.closing },
      colorsSold: [...campaign.colorsSold],
      day: newDay(campaign.day, seed),
    },
    cansValue(dropped) + supplies.lost
  )
  return earnDayUnlocks(restored, config)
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
