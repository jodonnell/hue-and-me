// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { decodeLayout, decodeSnapshotState } from '@/src/net'
import { parseSave } from '@/src/save'
import {
  CHIP_HEIGHTS,
  EXPANSION_IMPROVEMENTS,
  PUT_RIGHT_AT,
  SMART,
  WORN_THINGS,
  improvementsBought,
  planPaintChips,
  posterTilt,
  storeCondition,
  type StoreCondition,
} from '@/src/render/storeCondition'
import { hash2 } from '@/src/render/hash'
import { DECOR_PLACES } from '@/src/render/storeDecor'
import {
  CONFIG,
  addLobbyPlayer,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobby,
  expansionsOwned,
  noUpgrades,
  tileAt,
  upgradeTiers,
  withExpansions,
  type GameState,
  type Upgrades,
} from '@/src/sim'
import { sampleSave } from './saveHelpers'

/*
 * From scruffy to smart (characters 9.1): the store's condition goes only by the upgrades bought and
 * the expansions built, which the game state, the snapshots and the saves already hold, so both
 * screens and a loaded save agree, and it never goes back to looking worn.
 */

const WORN: StoreCondition = { posters: false, lamps: false, paint: false, sign: false }

/** The first `count` tiers of the store upgrades, in the shop's order. */
function firstTiers(count: number, order = upgradeTiers(CONFIG)): Upgrades {
  const upgrades = noUpgrades()
  for (const tier of order.slice(0, count)) {
    upgrades[tier.id] = Math.max(upgrades[tier.id], tier.tier + 1)
  }
  return upgrades
}

/** A game with these upgrades and this many expansions in all (the starting one included). */
function store(upgrades: Upgrades, expansions = CONFIG.startingExpansions): GameState {
  const game = createGame(3)
  return { ...game, upgrades, layout: withExpansions(game.layout, expansions) }
}

describe('the store on day 1', () => {
  it('is worn all over, with nothing bought', () => {
    const game = createGame(1)
    expect(improvementsBought(game)).toBe(0)
    expect(storeCondition(game)).toEqual(WORN)
  })

  it('counts the starting expansion as nothing bought', () => {
    const game = createGame(1)
    expect(expansionsOwned(game.layout)).toBe(CONFIG.startingExpansions)
    expect(improvementsBought(game)).toBe(0)
  })
})

describe('putting the store right', () => {
  it('puts each thing right as the upgrades bought reach its count', () => {
    for (let count = 0; count <= upgradeTiers(CONFIG).length; count++) {
      const game = store(firstTiers(count))
      expect(improvementsBought(game)).toBe(count)
      const condition = storeCondition(game)
      for (const thing of WORN_THINGS) {
        // (Better signage puts the sign right on its own; it's past the sign's count anyway.)
        expect(condition[thing]).toBe(count >= PUT_RIGHT_AT[thing])
      }
    }
  })

  it('goes over the first days and weeks: one thing at a time, the posters first', () => {
    const counts = WORN_THINGS.map((thing) => PUT_RIGHT_AT[thing])
    expect(counts[0]).toBe(1)
    expect([...counts].sort((a, b) => a - b)).toEqual(counts)
    expect(new Set(counts).size).toBe(counts.length)
    // Fully put right well before everything is bought.
    expect(Math.max(...counts)).toBeLessThan(upgradeTiers(CONFIG).length)
  })

  it('puts the sign right at once with Better signage', () => {
    const game = store({ ...noUpgrades(), signage: 1 })
    expect(storeCondition(game)).toEqual({ ...WORN, posters: true, sign: true })
  })

  it.each([0, 1, 2, 3])('counts %i expansions bought as two improvements each', (bought) => {
    const game = store(noUpgrades(), CONFIG.startingExpansions + bought)
    expect(improvementsBought(game)).toBe(bought * EXPANSION_IMPROVEMENTS)
    const condition = storeCondition(game)
    for (const thing of WORN_THINGS) {
      expect(condition[thing]).toBe(bought * EXPANSION_IMPROVEMENTS >= PUT_RIGHT_AT[thing])
    }
  })

  it('is smart with everything bought, in the biggest store', () => {
    const game = store(firstTiers(upgradeTiers(CONFIG).length), CONFIG.expansions.length)
    expect(storeCondition(game)).toEqual(SMART)
  })

  it('never goes back to looking worn as more is bought, in any order', () => {
    const tiers = upgradeTiers(CONFIG)
    for (let seed = 1; seed <= 20; seed++) {
      // Each line's tiers in order (as the shop sells them), the lines shuffled.
      const lines = [...new Set(tiers.map((t) => t.id))]
        .map((id, i) => ({ id, key: hash2(seed, i) }))
        .sort((a, b) => a.key - b.key)
      const order = lines.flatMap(({ id }) => tiers.filter((t) => t.id === id))
      let before: StoreCondition = { ...WORN }
      for (let count = 0; count <= order.length; count++) {
        const now = storeCondition(store(firstTiers(count, order)))
        for (const thing of WORN_THINGS) if (before[thing]) expect(now[thing]).toBe(true)
        before = now
      }
    }
  })

  it('fills in what it is given, and goes by a count it is given instead', () => {
    const out = { ...WORN }
    const game = createGame(1)
    expect(storeCondition(game, CONFIG, out, 99)).toBe(out)
    expect(out).toEqual(SMART)
    expect(storeCondition(game, CONFIG, out, 0)).toEqual(WORN)
  })
})

describe('both screens and a loaded save agree', () => {
  const upgrades = { ...noUpgrades(), canSupply: 2, bench: 1 }

  it('reads the same from a guest’s snapshot as from the host’s state', () => {
    for (const expansions of [1, 2, 3, 4]) {
      const host = store(upgrades, expansions)
      const { layout, ...rest } = host
      const json = <T>(value: T) => JSON.parse(JSON.stringify(value)) as unknown
      const guestLayout = decodeLayout(json(layout))
      expect(guestLayout).not.toBeNull()
      if (!guestLayout) return
      const guestState = decodeSnapshotState(json(rest), guestLayout)
      expect(guestState).not.toBeNull()
      if (!guestState) return
      const guest = { ...guestState, layout: guestLayout }
      expect(improvementsBought(guest)).toBe(improvementsBought(host))
      expect(storeCondition(guest)).toEqual(storeCondition(host))
    }
  })

  it('reads the same from a saved and loaded campaign', () => {
    const lobby = addLobbyPlayer(createLobby('Rosa'), 'p2', 'Theo')
    for (const expansions of [1, 2, 4]) {
      const game = store(upgrades, expansions)
      const campaign = captureCampaign(game, lobby)
      expect(campaign).not.toBeNull()
      if (!campaign) return
      const parsed = parseSave(JSON.parse(JSON.stringify(sampleSave({ campaign }))))
      expect(parsed.ok).toBe(true)
      if (!parsed.ok) return
      const loaded = createGameFromCampaign(11, parsed.save.campaign)
      expect(improvementsBought(loaded)).toBe(improvementsBought(game))
      expect(storeCondition(loaded)).toEqual(storeCondition(game))
    }
  })
})

describe('chipped paint', () => {
  const layouts = [1, 2, 3, 4].map((count) => withExpansions(createGame(1).layout, count))

  it.each(layouts.map((layout, i) => [i + 1, layout] as const))(
    'only chips the panelling of a back wall with floor in front and no station against it, with %i expansions',
    (_, layout) => {
      const chips = planPaintChips(layout)
      expect(chips.length).toBeGreaterThan(10)
      for (const chip of chips) {
        const along = Math.floor(chip.along)
        const [wx, wy, fx, fy] = chip.face === 'south' ? [along, 0, along, 1] : [0, along, 1, along]
        expect(tileAt(layout, wx, wy)?.kind).toBe('wall')
        expect(tileAt(layout, fx, fy)?.kind).toBe('floor')
        expect(
          layout.stations.some((s) =>
            chip.face === 'south'
              ? s.y === 1 && along >= s.x && along < s.x + s.width
              : s.x === 1 && along >= s.y && along < s.y + s.height
          )
        ).toBe(false)
        expect(chip.z).toBeGreaterThanOrEqual(CHIP_HEIGHTS.low)
        expect(chip.z).toBeLessThanOrEqual(CHIP_HEIGHTS.high)
        // Within its tile, clear of the next.
        expect(chip.along - along - chip.size / 2).toBeGreaterThan(0)
        expect(chip.along - along + chip.size / 2).toBeLessThan(1)
      }
    }
  )

  it('stays put as the store grows', () => {
    const [first, ...bigger] = layouts.map(planPaintChips)
    for (const chips of bigger) for (const chip of first) expect(chips).toContainEqual(chip)
  })
})

describe('worn posters', () => {
  it('hang a little off straight, never far', () => {
    for (const { face, along } of DECOR_PLACES) {
      const tilt = Math.abs(posterTilt(face, along))
      expect(tilt).toBeGreaterThan(0.02)
      expect(tilt).toBeLessThan(0.06)
    }
  })
})
