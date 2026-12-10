import { isFields, isIntAtLeast } from './read'
import { CONFIG, type Config, type MachineSpec, type UpgradeTier } from './config'
import { MACHINE_KINDS } from './machineKinds'
import type { CartLine, GameState, MachineKind, UpgradeId, Upgrades } from './types'

/*
 * Store upgrades (6.9, from the user: "generally more upgrades and cheap upgrades"): cheap,
 * tiered improvements to the front's capacity, the players' speed, the customers and the machines
 * (`CONFIG.upgrades`).
 *
 * Owning them. The store keeps how many tiers of each upgrade it has bought
 * (`GameState.upgrades`, saved with the campaign). Tiers are sold in the shop's Upgrades tab
 * through the shared cart (product `upgrade`, its `pack` the tier's index in `upgradeTiers`): each
 * tier once, in order (the first not owned, then the next), from the day it's sold from
 * (`UpgradeTier.fromDay`); taking a tier out of the cart takes the line's later tiers out too.
 * They're charged as equipment, once, with the rest of the cart, and owned from then on (see
 * `purchasing.ts`).
 *
 * Their effects. Every upgrade changes a number in the config: what the front holds, how fast
 * players walk, mixers pour and hands hammer, how patient customers are, how much they tip, how
 * long a shaker or an auto-lid hammer takes. Rather than each rule asking what's owned, the rules
 * run with the config as the upgrades make it (`upgradedConfig`): the tick works it out from the
 * state at its start, and anything else reading those numbers for a state (the HUD, the renderer,
 * the guest's prediction, a loaded save's front) does the same. Upgrading an upgraded config
 * starts again from its base, so it's safe to pass either. Machine upgrades apply to every
 * machine of their kinds, those bought later too.
 *
 * Progress on a can is still counted in the standard machine's ticks (`equipment.ts`), so a
 * faster hammer or shaker moves it on at its own pace and a can means the same whatever upgrades
 * it went through.
 */

/** Every store upgrade, in shop order. */
export const UPGRADE_IDS: readonly UpgradeId[] = [
  'canSupply',
  'canisters',
  'shoes',
  'nozzles',
  'bench',
  'radio',
  'signage',
  'shakerTuneUp',
  'lidHammer',
  'autoLidTuneUp',
]

/** No upgrades bought (a new campaign). */
export function noUpgrades(): Upgrades {
  return Object.fromEntries(UPGRADE_IDS.map((id) => [id, 0])) as Upgrades
}

/** The upgrade line with this id, if config has it. */
function upgradeLine(
  id: UpgradeId,
  config: Config = CONFIG
): Config['upgrades'][number] | undefined {
  return config.upgrades.find((line) => line.id === id)
}

/** A tier of an upgrade, with where it is in the shop. */
export interface UpgradeTierRef extends UpgradeTier {
  /** Its index in `upgradeTiers` (a cart line's `pack`). */
  pack: number
  id: UpgradeId
  /** Which tier of its line, from 0. */
  tier: number
}

const tierCache = new WeakMap<object, UpgradeTierRef[]>()

/** Every tier of every upgrade, line by line in config order, each line's tiers in order. */
export function upgradeTiers(config: Config = CONFIG): readonly UpgradeTierRef[] {
  const cached = tierCache.get(config.upgrades)
  if (cached) return cached
  const tiers: UpgradeTierRef[] = []
  for (const line of config.upgrades) {
    line.tiers.forEach((tier, index) => {
      tiers.push({ ...tier, pack: tiers.length, id: line.id, tier: index })
    })
  }
  tierCache.set(config.upgrades, tiers)
  return tiers
}

/** The tier a cart line's `pack` names, if any. */
export function upgradeTierAt(pack: number, config: Config = CONFIG): UpgradeTierRef | undefined {
  return upgradeTiers(config)[pack]
}

/** The `pack` of tier `tier` (from 0) of upgrade `id`, or -1 if there's no such tier. */
export function upgradePack(id: UpgradeId, tier: number, config: Config = CONFIG): number {
  return upgradeTiers(config).find((t) => t.id === id && t.tier === tier)?.pack ?? -1
}

/** How many tiers upgrade `id` has. */
function upgradeTierCount(id: UpgradeId, config: Config = CONFIG): number {
  return upgradeLine(id, config)?.tiers.length ?? 0
}

/** True if the shop sells this tier on day `day` (its `fromDay` has come). */
export function upgradeTierOnSale(tier: Readonly<UpgradeTier>, day: number): boolean {
  return day >= tier.fromDay
}

/** The upgrade tiers in a cart, in cart order. */
export function cartUpgradeTiers(
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): UpgradeTierRef[] {
  return cart.flatMap((line) => {
    const tier = line.product === 'upgrade' ? upgradeTierAt(line.pack, config) : undefined
    return tier ? [tier] : []
  })
}

/** The upgrades owned once the cart is bought. */
export function projectedUpgrades(
  upgrades: Readonly<Upgrades>,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): Upgrades {
  const next: Upgrades = { ...upgrades }
  for (const tier of cartUpgradeTiers(cart, config)) {
    next[tier.id] = Math.max(next[tier.id], tier.tier + 1)
  }
  return next
}

/**
 * Why the cart's upgrade tiers can't be bought, or `null`: each tier at most once, on sale today,
 * not already owned, and in order (each line's tiers from the first not owned, none skipped).
 */
export function upgradesCartProblem(
  state: Pick<GameState, 'upgrades' | 'day'>,
  cart: readonly Readonly<CartLine>[],
  config: Config = CONFIG
): string | null {
  const lines = cart.filter((line) => line.product === 'upgrade')
  if (lines.length === 0) return null
  if (lines.some((line) => line.count !== 1)) return 'Each upgrade is bought once.'
  const tiers = cartUpgradeTiers(cart, config)
  if (tiers.length !== lines.length) return 'Unknown upgrade.'
  for (const tier of tiers) {
    const name = upgradeLine(tier.id, config)?.name ?? tier.id
    if (tier.tier < state.upgrades[tier.id])
      return `The store already has that ${name.toLowerCase()}.`
    if (!upgradeTierOnSale(tier, state.day.number)) {
      return `${name} ${tier.tier + 1} is sold from day ${tier.fromDay}.`
    }
  }
  for (const id of UPGRADE_IDS) {
    const bought = tiers.filter((t) => t.id === id).map((t) => t.tier)
    if (bought.some((t, i) => t !== state.upgrades[id] + i)) return 'Upgrades are bought in order.'
  }
  return null
}

/** The base config an upgraded one was made from (see `upgradedConfig`). */
const baseOf = new WeakMap<object, Config>()
/** Upgraded configs already made, by base config and what's owned. */
const upgradedCache = new WeakMap<object, Map<string, Config>>()
/**
 * The same, by the upgrades object itself (state is never changed in place, so a state's
 * `upgrades` stay what they were): `tick` asks every tick, and this skips working out the key.
 */
const byUpgrades = new WeakMap<object, WeakMap<object, Config>>()

/** A value rounded to a hundredth (so tenths added to a rate stay exact). */
function hundredths(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * The config as the store's upgrades make it (see the top of the file): `config` itself when
 * nothing is owned. Upgrades owned past a line's last tier count as its last. The result is
 * cached, so the same base and upgrades give the same object.
 */
export function upgradedConfig(config: Config, upgrades: Readonly<Upgrades> | undefined): Config {
  const base = baseOf.get(config) ?? config
  if (!upgrades) return base
  let known = byUpgrades.get(upgrades)
  const seen = known?.get(base)
  if (seen) return seen
  if (!known) {
    known = new WeakMap()
    byUpgrades.set(upgrades, known)
  }
  const made = upgradedFrom(base, upgrades)
  known.set(base, made)
  return made
}

function upgradedFrom(base: Config, upgrades: Readonly<Upgrades>): Config {
  const value = (id: UpgradeId): number | null => {
    const line = upgradeLine(id, base)
    const owned = Math.min(upgrades[id] ?? 0, line?.tiers.length ?? 0)
    return line && owned > 0 ? line.tiers[owned - 1].value : null
  }
  const values = UPGRADE_IDS.map(value)
  if (values.every((v) => v === null)) return base
  const key = values.join(',')
  let cache = upgradedCache.get(base)
  if (!cache) {
    cache = new Map()
    upgradedCache.set(base, cache)
  }
  const cached = cache.get(key)
  if (cached) return cached
  const made = applyUpgrades(base, value)
  baseOf.set(made, base)
  cache.set(key, made)
  return made
}

function applyUpgrades(base: Config, value: (id: UpgradeId) => number | null): Config {
  const cans = value('canSupply')
  const canister = value('canisters')
  const front = {
    ...base.front,
    emptyCans: cans ?? base.front.emptyCans,
    canisterOunces: canister ?? base.front.canisterOunces,
  }

  const faster = value('nozzles') ?? 0
  const shake = value('shakerTuneUp')
  const hammer = value('lidHammer')
  const seal = value('autoLidTuneUp')
  const machine = (kind: MachineKind): MachineSpec => {
    const spec: MachineSpec = { ...base.machines[kind] }
    if (spec.type === 'mixer' && faster > 0) {
      spec.pourOuncesPerSecond = hundredths(
        (spec.pourOuncesPerSecond ?? base.mixing.pourOuncesPerSecond) + faster
      )
    }
    // The standard and dual shakers (15 s cycles); the express shaker is faster already.
    if (shake !== null && (kind === 'shaker' || kind === 'dualShaker')) spec.shakeSeconds = shake
    if (hammer !== null && kind === 'lidStation') spec.hammerSeconds = hammer
    if (seal !== null && kind === 'autoLidHammer') spec.sealSeconds = seal
    return spec
  }
  const machines = Object.fromEntries(MACHINE_KINDS.map((kind) => [kind, machine(kind)])) as Record<
    MachineKind,
    MachineSpec
  >

  const queue = value('bench') ?? 0
  const production = value('radio') ?? 0
  const tips = value('signage') ?? 0
  return {
    ...base,
    movementSpeed: value('shoes') ?? base.movementSpeed,
    front,
    mixing: {
      ...base.mixing,
      pourOuncesPerSecond: hundredths(base.mixing.pourOuncesPerSecond + faster),
    },
    machines,
    customers: {
      ...base.customers,
      queuePatienceSeconds: base.customers.queuePatienceSeconds + queue,
      productionPatienceSeconds: base.customers.productionPatienceSeconds.map(
        (s) => s + production
      ),
    },
    pricing: {
      ...base.pricing,
      tips: base.pricing.tips.map((band) => ({ ...band, percent: band.percent + tips })),
    },
  }
}

/**
 * Store upgrades from untrusted data (a save or a snapshot), or `null`: an object with a whole
 * number of tiers for each known upgrade (a missing one is 0, an unknown one left out, more than
 * its line has counts as all of them).
 */
export function readUpgrades(value: unknown, config: Config = CONFIG): Upgrades | null {
  if (!isFields(value)) return null
  const upgrades = noUpgrades()
  for (const id of UPGRADE_IDS) {
    if (!Object.hasOwn(value, id)) continue
    const tiers = value[id]
    if (!isIntAtLeast(tiers, 0)) return null
    // More than the line has (retuned since): all it has.
    upgrades[id] = Math.min(tiers, upgradeTierCount(id, config))
  }
  return upgrades
}
