import { MACHINE_KINDS } from './machineKinds'
import { CONFIG, type Config, type UnlockRule } from './config'
import { suppliesTotal, zeroStats } from './ledger'
import { log } from './log'
import { INGREDIENT_IDS, SHEEN_IDS } from './paint'
import type { GameState, IngredientId, SheenId, StoreStats, UnlockGroup, Unlocks } from './types'

/** Nothing unlocked yet: no ingredients, sheens, colors, machines or expansions; one-can orders. */
export function noUnlocks(): Unlocks {
  return { ingredients: [], sheens: [], colors: [], orderSize: 1, machines: [], expansions: [] }
}

/**
 * Every ingredient, sheen and color unlocked, and the largest order any progression rule allows
 * (the debug "unlock everything").
 */
export function allUnlocks(config: Config = CONFIG): Unlocks {
  const open = new Set<UnlockGroup>(config.unlockGroups)
  return {
    ingredients: config.ingredients.filter((i) => open.has(i.unlockGroup)).map((i) => i.id),
    sheens: [...SHEEN_IDS],
    colors: config.colors.filter((c) => open.has(c.unlockGroup)).map((c) => c.code),
    orderSize: Math.max(1, ...config.unlocks.map((rule) => rule.orderSize ?? 1)),
    machines: [...MACHINE_KINDS],
    expansions: config.expansions.map((e) => e.id),
  }
}

/** `unlocks` with an unlock group's ingredients and colors added (config order kept). */
export function unlockGroup(
  unlocks: Readonly<Unlocks>,
  group: UnlockGroup,
  config: Config = CONFIG
): Unlocks {
  const ingredients = new Set<IngredientId>(unlocks.ingredients)
  const colors = new Set(unlocks.colors)
  for (const i of config.ingredients) if (i.unlockGroup === group) ingredients.add(i.id)
  for (const c of config.colors) if (c.unlockGroup === group) colors.add(c.code)
  return {
    ingredients: INGREDIENT_IDS.filter((id) => ingredients.has(id)),
    sheens: [...unlocks.sheens],
    colors: config.colors.map((c) => c.code).filter((code) => colors.has(code)),
    orderSize: unlocks.orderSize,
    machines: [...unlocks.machines],
    expansions: [...unlocks.expansions],
  }
}

/** `unlocks` with a sheen added (config order kept). */
export function unlockSheen(unlocks: Readonly<Unlocks>, sheen: SheenId): Unlocks {
  return {
    ingredients: [...unlocks.ingredients],
    sheens: SHEEN_IDS.filter((s) => s === sheen || unlocks.sheens.includes(s)),
    colors: [...unlocks.colors],
    orderSize: unlocks.orderSize,
    machines: [...unlocks.machines],
    expansions: [...unlocks.expansions],
  }
}

/** The debug toggle: unlocks everything in a running game. */
export function unlockEverything(state: GameState, config: Config = CONFIG): GameState {
  return { ...state, unlocks: allUnlocks(config) }
}

/*
 * Progression (the Days spec): what's unlocked grows with the days played, lifetime sales and
 * purchases, following the rule table in `CONFIG.unlocks`. Each rule names the first day it can
 * unlock on and, optionally, the lifetime sales, purchases and cans sold it needs; when it's met
 * it unlocks its color/ingredient groups, sheens, larger orders, and machines and expansions for
 * the shop.
 *
 * Rules are checked at the start of every day, before opening (`earnDayUnlocks`): when a new game
 * or a loaded campaign starts its day, and when the host confirms the results and the next day
 * starts (after that night's purchases are made, so they count). What a rule unlocks is never
 * taken away, so the campaign's unlocks only grow; the rules that unlocked something that morning
 * are listed in the day (`DayState.newUnlocks`) for the before-opening panel ("New today").
 *
 * Customers order from every unlocked color and sheen, in stock or not (`customers.ts`), and the
 * largest order they place is the unlocks' `orderSize`.
 */

/** The progression rule with this id, if any. */
export function unlockRule(id: string, config: Config = CONFIG): UnlockRule | undefined {
  return config.unlocks.find((rule) => rule.id === id)
}

/** True for the rules a campaign starts with: day 1, no other condition. */
export function isStartingRule(rule: Readonly<UnlockRule>): boolean {
  return (
    rule.fromDay <= 1 &&
    !(rule.minSales ?? 0) &&
    !(rule.minPurchases ?? 0) &&
    !(rule.minCansSold ?? 0)
  )
}

/** True if everything `rule` unlocks is already unlocked. */
export function ruleGranted(
  unlocks: Readonly<Unlocks>,
  rule: Readonly<UnlockRule>,
  config: Config = CONFIG
): boolean {
  const groups = new Set(rule.groups ?? [])
  return (
    config.ingredients.every(
      (i) => !groups.has(i.unlockGroup) || unlocks.ingredients.includes(i.id)
    ) &&
    config.colors.every((c) => !groups.has(c.unlockGroup) || unlocks.colors.includes(c.code)) &&
    (rule.sheens ?? []).every((s) => unlocks.sheens.includes(s)) &&
    (rule.machines ?? []).every((m) => unlocks.machines.includes(m)) &&
    (rule.expansions ?? []).every((e) => unlocks.expansions.includes(e)) &&
    (rule.orderSize ?? 1) <= unlocks.orderSize
  )
}

/**
 * True if the campaign meets `rule` on day `day` with these lifetime totals: the day reached, and
 * the lifetime sales, supplies bought (`suppliesTotal`) and cans sold it needs made (`ignoreTotals` checks the day alone).
 */
export function ruleMet(
  rule: Readonly<UnlockRule>,
  day: number,
  totals: Readonly<StoreStats>,
  ignoreTotals = false
): boolean {
  if (day < rule.fromDay) return false
  if (ignoreTotals) return true
  return (
    totals.sales >= (rule.minSales ?? 0) &&
    suppliesTotal(totals) >= (rule.minPurchases ?? 0) &&
    totals.cansSold >= (rule.minCansSold ?? 0)
  )
}

/** `unlocks` with everything `rule` unlocks added (config order kept). */
export function grantRule(
  unlocks: Readonly<Unlocks>,
  rule: Readonly<UnlockRule>,
  config: Config = CONFIG
): Unlocks {
  let next: Unlocks = { ...unlocks, orderSize: Math.max(unlocks.orderSize, rule.orderSize ?? 1) }
  for (const group of rule.groups ?? []) next = unlockGroup(next, group, config)
  for (const sheen of rule.sheens ?? []) next = unlockSheen(next, sheen)
  const machines = new Set([...next.machines, ...(rule.machines ?? [])])
  const expansions = new Set([...next.expansions, ...(rule.expansions ?? [])])
  next = {
    ...next,
    machines: MACHINE_KINDS.filter((m) => machines.has(m)),
    expansions: config.expansions.map((e) => e.id).filter((id) => expansions.has(id)),
  }
  return next
}

/**
 * `unlocks` with every rule met on day `day` with these lifetime totals added, and the ids of
 * the rules that unlocked something new (in config order). Nothing is ever taken away.
 */
export function earnUnlocks(
  unlocks: Readonly<Unlocks>,
  day: number,
  totals: Readonly<StoreStats>,
  config: Config = CONFIG,
  ignoreTotals = false
): { unlocks: Unlocks; earned: string[] } {
  let next: Unlocks = { ...unlocks }
  const earned: string[] = []
  for (const rule of config.unlocks) {
    if (ruleGranted(next, rule, config) || !ruleMet(rule, day, totals, ignoreTotals)) continue
    next = grantRule(next, rule, config)
    earned.push(rule.id)
  }
  return { unlocks: next, earned }
}

/**
 * What a campaign on day `day` with these lifetime totals has unlocked, worked out from the rules
 * alone (for campaigns saved before progression, which are brought in line with it).
 */
export function campaignUnlocks(
  day: number,
  totals: Readonly<StoreStats>,
  config: Config = CONFIG
): Unlocks {
  if (config.debug.unlockEverything) return allUnlocks(config)
  return earnUnlocks(noUnlocks(), day, totals, config).unlocks
}

/** What a new campaign has unlocked (or everything, with the `debug.unlockEverything` switch). */
export function startingUnlocks(config: Config = CONFIG): Unlocks {
  return campaignUnlocks(1, zeroStats(), config)
}

/** True for a rule that unlocks nothing and only gives a notice (`UnlockRule.notice`). */
export function noticeOnly(rule: Readonly<UnlockRule>, config: Config = CONFIG): boolean {
  return Boolean(rule.notice) && ruleGranted(noUnlocks(), rule, config)
}

/**
 * The start of the day (before opening): every rule the campaign now meets unlocks what it
 * unlocks, and the day lists those rules (`newUnlocks`, leaving out the starting set) and any
 * notice-only rule (`UnlockRule.notice`) whose day it is. A day started straight from the dev
 * switch `debug.startDay` (`ignoreTotals`) gets every rule up to that day, whatever the totals.
 */
export function earnDayUnlocks(
  state: GameState,
  config: Config = CONFIG,
  ignoreTotals = false
): GameState {
  const { unlocks, earned } = earnUnlocks(
    state.unlocks,
    state.day.number,
    state.stats,
    config,
    ignoreTotals
  )
  // In config order: the rules that unlocked something (not the starting set), and (5.6) the
  // notices due today (from the dev switch, every notice up to today).
  const day = state.day.number
  const newUnlocks = config.unlocks
    .filter((rule) =>
      earned.includes(rule.id)
        ? !isStartingRule(rule)
        : noticeOnly(rule, config) &&
          (ignoreTotals ? rule.fromDay <= day : rule.fromDay === day) &&
          ruleMet(rule, day, state.stats, ignoreTotals)
    )
    .map((rule) => rule.id)
  if (earned.length > 0) log.info('Unlocked', { day: state.day.number, rules: earned.join(' ') })
  return { ...state, unlocks, day: { ...state.day, newUnlocks } }
}

/**
 * The rules still to unlock something, in config order: what's coming (for the before-opening
 * panel and the color book's notes).
 */
export function pendingUnlocks(unlocks: Readonly<Unlocks>, config: Config = CONFIG): UnlockRule[] {
  return config.unlocks.filter((rule) => !ruleGranted(unlocks, rule, config))
}

/**
 * The order sizes customers pick from: `customers.orderSize`, with its largest size raised to the
 * unlocks' `orderSize` (multi-can orders unlock with progression).
 */
export function orderSizes(
  unlocks: Readonly<Pick<Unlocks, 'orderSize'>>,
  config: Config = CONFIG
): { min: number; max: number } {
  const whole = (value: number, min: number) =>
    Math.max(min, Math.round(Number.isFinite(value) ? value : min))
  const base = config.customers.orderSize
  const min = whole(base.min, 1)
  const max = Math.max(min, whole(base.max, min), whole(unlocks.orderSize, 1))
  return { min, max }
}
