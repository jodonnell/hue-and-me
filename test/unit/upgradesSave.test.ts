// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SAVE_FORMAT_VERSION, parseSave } from '../../src/save'
import {
  CONFIG,
  addLobbyPlayer,
  captureCampaign,
  createGame,
  createGameFromCampaign,
  createLobby,
  noUpgrades,
  toUnits,
  type GameState,
} from '../../src/sim'
import { legacy, sampleSave } from './saveHelpers'

/*
 * 6.9: store upgrades in saves (format 15): kept by a saved campaign, restored with it (the front
 * fitted to the limits they give), and older saves migrated with none.
 */

function lobby() {
  return addLobbyPlayer(createLobby('Rosa'), 'p2', 'Theo')
}

const raw = (change: Record<string, unknown> = {}) => ({
  ...JSON.parse(JSON.stringify(sampleSave())),
  ...change,
})

describe('store upgrades in a campaign', () => {
  it('are saved, and come back with a bigger front kept as it was', () => {
    const base = createGame(4)
    const game: GameState = {
      ...base,
      upgrades: { ...noUpgrades(), canSupply: 2, canisters: 1, shoes: 1 },
      // Topped up to the bigger limits.
      front: {
        ...base.front,
        emptyCans: 10,
        canisters: base.front.canisters.map((c) => ({
          ...c,
          ounces: { ...c.ounces, white: 1200 },
        })),
      },
      stock: { ...base.stock, emptyCans: 6 },
    }
    const campaign = captureCampaign(game, lobby())
    expect(campaign?.upgrades).toEqual(game.upgrades)
    if (!campaign) return
    const restored = createGameFromCampaign(9, campaign)
    expect(restored.upgrades).toEqual(game.upgrades)
    expect(restored.front.emptyCans).toBe(10)
    expect(restored.front.canisters[0].ounces.white).toBe(1200)
    // Without the upgrades, the same front is fitted back to today's limits (the rest goes back
    // to the warehouse; a canister's extra is lost).
    const plain = createGameFromCampaign(9, { ...campaign, upgrades: noUpgrades() })
    expect(plain.front.emptyCans).toBe(6)
    expect(plain.stock.emptyCans).toBe(10)
  })
})

describe('format 15: store upgrades (6.9)', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(15)
  })

  it('loads a format 14 save with no upgrades', () => {
    const { upgrades: _upgrades, ...current } = raw().campaign as Record<string, unknown>
    void _upgrades
    // A format 14 campaign as it was then: sheen units in stock and up front (8.1 took them out)
    // and the spending on them.
    const { spentOnBase, ...stats } = current.stats as Record<string, unknown>
    const stock = current.stock as Record<string, unknown>
    const front = current.front as Record<string, unknown>
    const sheens = { matte: 8, semiGloss: 8, eggshell: 0, satin: 0, highGloss: 0 }
    const old = {
      ...current,
      stats: { ...stats, spentOnSheens: spentOnBase },
      stock: { emptyCans: stock.emptyCans, sheens, ounces: stock.ounces },
      front: { emptyCans: front.emptyCans, sheens, canisters: front.canisters },
    }
    const parsed = parseSave(legacy(raw({ version: 14, campaign: old })))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.save.version).toBe(SAVE_FORMAT_VERSION)
    expect(parsed.save.campaign.upgrades).toEqual(noUpgrades())
    // 8.1 (format 18): the kept cans are dropped, and the stock gets the starting resin and powder;
    // 8.4 (format 19): the base station's resin canister and powder hopper are filled from it.
    const resin = toUnits(CONFIG.front.resinOunces)
    const powder = CONFIG.front.powderScoops
    const sample = sampleSave().campaign
    expect(parsed.save.campaign).toEqual({
      ...sample,
      storedCans: [],
      stock: {
        ...sample.stock,
        resin: sample.stock.resin - resin,
        powder: sample.stock.powder - powder,
      },
      front: { ...sample.front, resin, powder },
    })
  })

  it('keeps a format 15 save’s upgrades, and refuses malformed ones', () => {
    const upgrades = { ...noUpgrades(), canSupply: 2, bench: 1 }
    const kept = parseSave(raw({ campaign: { ...raw().campaign, upgrades } }))
    expect(kept.ok && kept.save.campaign.upgrades).toEqual(upgrades)
    // An upgrade the game no longer has is left out; more tiers than a line has count as all.
    const retuned = parseSave(
      raw({ campaign: { ...raw().campaign, upgrades: { gone: 1, autoLidTuneUp: 4 } } })
    )
    expect(retuned.ok && retuned.save.campaign.upgrades).toEqual({
      ...noUpgrades(),
      autoLidTuneUp: 1,
    })
    for (const bad of [undefined, null, [], { canSupply: -1 }, { shoes: 'two' }]) {
      expect(parseSave(raw({ campaign: { ...raw().campaign, upgrades: bad } }))).toEqual({
        ok: false,
        error: 'invalid',
      })
    }
  })
})
