import {
  CONFIG,
  noUpgrades,
  upgradeTiers,
  upgradedConfig,
  type Config,
  type UpgradeGroup,
  type UpgradeId,
} from '@/src/sim'

/*
 * Words for the store upgrades (6.9, the sim's `upgrades.ts`): each upgrade's one-line effect, as
 * it is now and with its next tier ("Can supply holds 6 → 8 cans"), and the groups the shop lists
 * them under.
 */

/** The shop's headings for the upgrade groups, in shop order. */
export const UPGRADE_GROUPS: readonly [UpgradeGroup, string][] = [
  ['capacity', 'Capacity'],
  ['speed', 'Speed'],
  ['customers', 'Customers'],
  ['machines', 'Machines'],
]

/** A number as the shop shows it: whole, or to a tenth. */
function num(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

/**
 * What an upgrade changes: a lead-in, the number it changes as read from a config with the
 * upgrade applied (`upgradedConfig`, so the shop says what the rules do), and its units.
 */
const EFFECTS: Readonly<
  Record<UpgradeId, { lead: string; read: (config: Config) => number; unit: string }>
> = {
  canSupply: { lead: 'Can supply holds', read: (c) => c.front.emptyCans, unit: ' cans' },
  sheenSupply: { lead: 'Each sheen up front holds', read: (c) => c.front.sheenUnits, unit: '' },
  canisters: { lead: 'Canisters hold', read: (c) => c.front.canisterOunces, unit: ' oz' },
  shoes: { lead: 'Walk', read: (c) => c.movementSpeed, unit: ' tiles/s' },
  // Every mixer pours faster by the same amount; the standard one's rate shows it.
  nozzles: {
    lead: 'Mixers pour',
    read: (c) => c.machines.mixer.pourOuncesPerSecond ?? c.mixing.pourOuncesPerSecond,
    unit: ' oz/s',
  },
  bench: { lead: 'Line patience', read: (c) => c.customers.queuePatienceSeconds, unit: ' s' },
  // Every order's patience grows by the same seconds; the simplest one-can order's shows it.
  radio: {
    lead: 'Paint patience (1 can)',
    read: (c) => c.customers.productionPatienceSeconds[0] ?? 0,
    unit: ' s',
  },
  signage: { lead: 'Top tip', read: (c) => c.pricing.tips[0]?.percent ?? 0, unit: '%' },
  shakerTuneUp: {
    lead: 'Shakers take',
    read: (c) => c.machines.shaker.shakeSeconds ?? c.shakeSeconds,
    unit: ' s',
  },
  lidHammer: {
    lead: 'Hand hammering takes',
    read: (c) => c.machines.lidStation.hammerSeconds ?? c.hammerSeconds,
    unit: ' s',
  },
  autoLidTuneUp: {
    lead: 'Auto-lid seals in',
    read: (c) => c.machines.autoLidHammer.sealSeconds ?? c.hammerSeconds,
    unit: ' s',
  },
}

/** Upgrade `id`'s number, with units, once `tiers` of it are bought (and nothing else). */
function amountAt(id: UpgradeId, tiers: number, config: Config): string {
  const upgraded = upgradedConfig(config, { ...noUpgrades(), [id]: tiers })
  return `${num(EFFECTS[id].read(upgraded))}${EFFECTS[id].unit}`
}

/**
 * An upgrade's one-line effect: with `owned` tiers bought, what the next tier (`next`, from 0)
 * changes ("Can supply holds 6 cans → 8 cans"), or with every tier bought, where it stands ("Can
 * supply holds 10 cans").
 */
export function upgradeEffectText(
  id: UpgradeId,
  owned: number,
  next: number | null,
  config: Config = CONFIG
): string {
  const { lead } = EFFECTS[id]
  const now = amountAt(id, owned, config)
  if (next === null) return `${lead} ${now}.`
  return `${lead} ${now} → ${amountAt(id, next + 1, config)}.`
}

/** The store upgrades first sold on day `day` ("Comfy shoes", "Bigger can supply 2"). */
export function upgradesNewOn(day: number, config: Config = CONFIG): string[] {
  return upgradeTiers(config)
    .filter((t) => t.fromDay === day)
    .map((t) => {
      const line = config.upgrades.find((l) => l.id === t.id)
      const name = line?.name ?? t.id
      return line && line.tiers.length > 1 ? `${name} ${t.tier + 1}` : name
    })
}
