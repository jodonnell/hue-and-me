import {
  CONFIG,
  isStartingRule,
  productName,
  unlockRule,
  type CartProduct,
  type ExpansionId,
  type MachineKind,
  type UnlockGroup,
  type UnlockRule,
} from '@/src/sim'

/*
 * Words for progression (the sim's `unlocks.ts`): what a rule unlocks ("Red, with 7 colors: …"),
 * when ("on day 5 once lifetime sales reach $600"), and notes for locked colors and products.
 */

/** What a rule unlocks, e.g. ["Red, with 7 colors: Red Alert, …", "orders of up to 2 cans"]. */
export function unlockRuleGrants(rule: Readonly<UnlockRule>): string[] {
  const groups = new Set<UnlockGroup>(rule.groups ?? [])
  const parts: string[] = []
  const ingredients = CONFIG.ingredients.filter((i) => groups.has(i.unlockGroup))
  const colors = CONFIG.colors.filter((c) => groups.has(c.unlockGroup)).map((c) => c.name)
  if (colors.length > 0) {
    const what = colors.length === 1 ? 'color' : 'colors'
    const lead = ingredients.length > 0 ? `${ingredients.map((i) => i.name).join(', ')}, with ` : ''
    parts.push(`${lead}${colors.length} ${what}: ${colors.join(', ')}`)
  } else if (ingredients.length > 0) {
    parts.push(ingredients.map((i) => i.name).join(', '))
  }
  for (const sheen of rule.sheens ?? []) {
    parts.push(`${CONFIG.sheens.find((s) => s.id === sheen)?.name ?? sheen} sheen`)
  }
  if ((rule.orderSize ?? 1) > 1) parts.push(`orders of up to ${rule.orderSize} cans`)
  const machines = (rule.machines ?? []).map((m) => CONFIG.machines[m].name.toLowerCase())
  for (const id of rule.expansions ?? []) {
    const expansion = CONFIG.expansions.find((e) => e.id === id)
    parts.push(`the ${(expansion?.name ?? id).toLowerCase()} in the shop`)
  }
  if (machines.length > 0 && !isStartingRule(rule)) {
    parts.push(`new machines in the shop: ${machines.join(', ')}`)
  }
  if (rule.notice) parts.push(rule.notice)
  return parts
}

/** A rule's short name, e.g. "Red", "Satin sheen", "orders of up to 2 cans". */
export function unlockRuleName(rule: Readonly<UnlockRule>): string {
  const groups = new Set<UnlockGroup>(rule.groups ?? [])
  const ingredients = CONFIG.ingredients.filter((i) => groups.has(i.unlockGroup))
  if (ingredients.length > 0) return ingredients.map((i) => i.name).join(', ')
  if (groups.size > 0) {
    const colors = CONFIG.colors.filter((c) => groups.has(c.unlockGroup))
    return `${colors.length} more ${colors.length === 1 ? 'color' : 'colors'}`
  }
  return unlockRuleGrants(rule).join(', ')
}

/** When a rule unlocks, e.g. "on day 5 once lifetime sales reach $600". */
export function unlockCondition(rule: Readonly<UnlockRule>, today?: number): string {
  const needs: string[] = []
  if (rule.minSales) needs.push(`lifetime sales reach $${rule.minSales}`)
  if (rule.minPurchases) needs.push(`$${rule.minPurchases} has been spent on supplies`)
  if (rule.minCansSold) needs.push(`${rule.minCansSold} cans have been sold`)
  const day = rule.fromDay <= 1 ? 'from the start' : `on day ${rule.fromDay}`
  if (needs.length === 0) return day
  // Its day has come: only the totals are still missing.
  if (today !== undefined && today >= rule.fromDay) return `once ${needs.join(' and ')}`
  return `${day} once ${needs.join(' and ')}`
}

/** The first rule unlocking a color or ingredient group, if any. */
function groupRule(group: UnlockGroup): UnlockRule | undefined {
  return CONFIG.unlocks.find((rule) => rule.groups?.includes(group))
}

/** What unlocks a locked color, by its group, e.g. "Unlocks on day 5 once …". */
export function unlockGroupNote(group: UnlockGroup): string {
  const rule = groupRule(group)
  return rule ? `Unlocks ${unlockCondition(rule)}` : 'Unlocks later in the campaign'
}

/** What unlocks a locked product in the shop, e.g. "Unlocks on day 7 once …". */
export function productUnlockNote(product: CartProduct, today?: number): string {
  const ingredient = CONFIG.ingredients.find((i) => i.id === product)
  const rule = ingredient
    ? groupRule(ingredient.unlockGroup)
    : CONFIG.unlocks.find((r) => r.sheens?.some((s) => s === product))
  return rule
    ? `${productName(product)} unlocks ${unlockCondition(rule, today)}.`
    : `${productName(product)} unlocks later in the campaign.`
}

/** What unlocks a locked machine in the shop, e.g. "Express shaker unlocks on day 13.". */
export function machineUnlockNote(kind: MachineKind, today?: number): string {
  const rule = CONFIG.unlocks.find((r) => r.machines?.includes(kind))
  const name = CONFIG.machines[kind].name
  return rule
    ? `${name} unlocks ${unlockCondition(rule, today)}.`
    : `${name} unlocks later in the campaign.`
}

/** What unlocks a locked expansion in the shop, e.g. "Warehouse unlocks on day 5 once …". */
export function expansionUnlockNote(id: ExpansionId, today?: number): string {
  const rule = CONFIG.unlocks.find((r) => r.expansions?.includes(id))
  const name = CONFIG.expansions.find((e) => e.id === id)?.name ?? id
  return rule
    ? `${name} unlocks ${unlockCondition(rule, today)}.`
    : `${name} unlocks later in the campaign.`
}

/** The rule with this id's grants, or the id itself for an unknown rule. */
export function unlockIdText(id: string): string {
  const rule = unlockRule(id)
  return rule ? unlockRuleGrants(rule).join('; ') : id
}
