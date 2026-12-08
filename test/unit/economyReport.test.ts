// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CONFIG, type MachineKind } from '@/src/sim'
import {
  BOT_SPEEDS,
  MODEL_SHAKERS,
  demandSteps,
  runEconomy,
  saturatedCapacity,
  SHAKERS_ONLY,
  type BotSpeed,
  type EconomyRun,
} from './economySim'

/*
 * The economy simulation's full report (3.7): `pnpm sim:economy`. Skipped in `pnpm test` (it
 * takes about 3 minutes); `economy.test.ts` and `economySlow.test.ts` assert the targets on a
 * shorter run. Prints, for every bot speed over several seeds and 30 days (5.6), each stretch of
 * days with the same demand (demand, customers, losses, money, cash, equipment spent, shakers,
 * satisfaction, golds and days with any medal), where the pair's time goes, what each run bought
 * and when, the totals the sales- and purchase-gated unlocks see, when the extra shakers become
 * affordable, how often each complexity earns the top tip, and (4.7) the same campaign buying
 * shakers only and with one shaker all along; then what a pair makes flat out with 1–3 shakers
 * and with other machines. See `economySim.ts` for the buying policy. `ECONOMY_SEEDS=1,2`,
 * `ECONOMY_SPEEDS=human`, `ECONOMY_DAYS=20` and `ECONOMY_COMPARE=0` (no comparison runs) narrow
 * it down.
 */

/** Node's `process`, which the test tsconfig has no types for. */
const node = (
  globalThis as {
    process?: {
      env: Record<string, string | undefined>
      stdout: { write: (text: string) => void }
    }
  }
).process

const REPORT = node?.env.ECONOMY_REPORT === '1'
/** `ECONOMY_SEEDS=1,2` and `ECONOMY_SPEEDS=human` narrow the report down (4.7). */
const SEEDS = (node?.env.ECONOMY_SEEDS ?? '1,2,3,4,5,6').split(',').map(Number)
const SPEEDS = (node?.env.ECONOMY_SPEEDS?.split(',') ?? Object.keys(BOT_SPEEDS)) as BotSpeed[]
const DAYS = Number(node?.env.ECONOMY_DAYS ?? 30)

/** Machine sets whose flat-out capacity the report compares (4.7). */
const MACHINE_SETS: {
  name: string
  shakers: number
  machines: MachineKind[]
  expansions?: number
}[] = [
  { name: '2 shakers', shakers: 2, machines: [] },
  { name: '+auto-lid', shakers: 2, machines: ['autoLidHammer'] },
  { name: '+mixer', shakers: 2, machines: ['mixer'] },
  { name: '+lid station', shakers: 2, machines: ['lidStation'] },
  { name: '+express', shakers: 2, machines: ['expressShaker'] },
  { name: '+adv. mixer', shakers: 2, machines: ['advancedMixer'] },
  { name: '3sh+lid+mix', shakers: 3, machines: ['autoLidHammer', 'mixer'] },
]

const out: string[] = []
const print = (line = '') => out.push(line)

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length
}

/** The total of `pick` over `days`. */
function sum<T>(days: readonly T[], pick: (day: T) => number): number {
  return days.reduce((total, day) => total + pick(day), 0)
}

function fixed(value: number, digits = 1): string {
  return value.toFixed(digits)
}

/** Each stretch of days with the same demand (`demandSteps`), `[first, last]`, up to `DAYS`. */
function ranges(): [number, number][] {
  const steps = demandSteps(DAYS)
  return steps.map((from, i) => [from, (steps[i + 1] ?? DAYS + 1) - 1])
}

function table(runs: readonly EconomyRun[]) {
  print(
    'days   demand  cust  lost/day  sold  sales+tips  supplies  cash(end)  equip$  shakers  tip%  busy  sat%  gold%  medal%'
  )
  for (const [from, to] of ranges()) {
    const days = runs.flatMap((run) => run.days.filter((d) => d.day >= from && d.day <= to))
    const ends = runs.map((run) => run.days.find((d) => d.day === to))
    const per = (pick: (d: (typeof days)[number]) => number) => mean(days.map(pick))
    print(
      [
        `${from}–${to}`.padEnd(6),
        fixed(per((d) => d.demand)).padStart(6),
        fixed(per((d) => d.customers)).padStart(5),
        fixed(
          per((d) => d.lost),
          2
        ).padStart(9),
        fixed(per((d) => d.cansSold)).padStart(5),
        fixed(
          per((d) => d.sales + d.tips),
          0
        ).padStart(11),
        fixed(
          per((d) => d.purchases),
          0
        ).padStart(9),
        fixed(mean(ends.map((d) => d?.cashAfterSupplies ?? 0)), 0).padStart(10),
        fixed(mean(ends.map((d) => d?.equipmentSpent ?? 0)), 0).padStart(7),
        fixed(per((d) => d.shakers)).padStart(8),
        fixed(
          (100 * per((d) => d.tips)) /
            Math.max(
              1,
              per((d) => d.sales)
            ),
          0
        ).padStart(5),
        fixed(
          per((d) => d.shakerBusy),
          2
        ).padStart(5),
        fixed(
          per((d) => d.satisfaction / 100 / Math.max(1, d.customers)),
          0
        ).padStart(5),
        fixed((100 * days.filter((d) => d.rating === 'gold').length) / days.length, 0).padStart(6),
        fixed((100 * days.filter((d) => d.rating !== null).length) / days.length, 0).padStart(7),
      ].join(' ')
    )
  }
}

/** Where the pair's working time goes, per demand row: seconds a day on each job (4.7). */
function labour(runs: readonly EconomyRun[]) {
  const kinds = [
    'takeOrder',
    'start',
    'lid',
    'load',
    'unload',
    'bin',
    'clearMixer',
    'idle',
  ] as const
  print(`days   ${kinds.map((k) => k.padStart(10)).join('')}   (bot-seconds a day, both bots)`)
  for (const [from, to] of ranges()) {
    const days = runs.flatMap((run) => run.days.filter((d) => d.day >= from && d.day <= to))
    print(
      `${from}–${to}`.padEnd(6) +
        ' ' +
        kinds
          .map((k) =>
            fixed(mean(days.map((d) => (d.jobTicks[k] ?? 0) / CONFIG.tickRate)), 0).padStart(10)
          )
          .join('')
    )
  }
}

/**
 * Lifetime sales, purchases and cans sold by the start of each sales- or purchase-gated unlock's
 * first day (at the results the day before), the least over the runs (4.7: do the unlock
 * thresholds ever hold a team back?).
 */
function progress(runs: readonly EconomyRun[]) {
  for (const rule of CONFIG.unlocks) {
    if (!rule.minSales && !rule.minPurchases && !rule.minCansSold) continue
    const before = runs.map((run) => run.days.filter((d) => d.day < rule.fromDay))
    const least = (pick: (d: EconomyRun['days'][number]) => number) =>
      Math.min(...before.map((days) => days.reduce((sum, d) => sum + pick(d), 0)))
    print(
      `${rule.id} (day ${rule.fromDay}): sales ${least((d) => d.sales)} (needs ${rule.minSales ?? 0}), ` +
        `supplies ${least((d) => d.purchases)} (needs ${rule.minPurchases ?? 0}), ` +
        `cans ${least((d) => d.cansSold)} (needs ${rule.minCansSold ?? 0})`
    )
  }
}

/** What each run bought and when, and the nights storage ran short (4.7). */
function purchases(runs: readonly EconomyRun[]) {
  runs.forEach((run, i) => {
    const bought = run.days.flatMap((d) => d.bought.map((b) => `${b}@${d.day}`))
    const short = run.days.filter((d) => d.shortOfRoom.length > 0)
    print(
      `seed ${SEEDS[i]}: ${bought.join(' ') || 'nothing'}; short of room after day ${
        short.map((d) => `${d.day}(${d.shortOfRoom.join('/')})`).join(' ') || 'never'
      }; cash at day ${DAYS}: ${run.days.at(-1)?.cash ?? 0}`
    )
  })
}

/**
 * Leftover paint per demand row: waste, cans left at the results, and the shelf's use; and how
 * the bots poured (5.4): perfect mixes as a share of cans sold, cans refused (too far off to
 * sell) and mixes emptied to pour again, a day.
 */
function leftovers(runs: readonly EconomyRun[]) {
  print('days   waste$/day  leftover cans  on shelf  shelf room  perfect%  refused/day  redone/day')
  for (const [from, to] of ranges()) {
    const days = runs.flatMap((run) => run.days.filter((d) => d.day >= from && d.day <= to))
    const per = (pick: (d: (typeof days)[number]) => number) => mean(days.map(pick))
    print(
      [
        `${from}–${to}`.padEnd(6),
        fixed(per((d) => d.waste)).padStart(10),
        fixed(per((d) => d.leftover)).padStart(14),
        fixed(per((d) => d.onShelf)).padStart(9),
        fixed(per((d) => d.shelf)).padStart(11),
        String(
          Math.round(
            (100 * sum(days, (d) => d.perfectMixes)) /
              Math.max(
                1,
                sum(days, (d) => d.cansSold)
              )
          )
        ).padStart(9),
        fixed(per((d) => d.refusedCans)).padStart(12),
        fixed(per((d) => d.mixesRedone)).padStart(11),
      ].join(' ')
    )
  }
}

function milestones(runs: readonly EconomyRun[]) {
  for (let i = 0; i < MODEL_SHAKERS - 1; i++) {
    const after = runs.map((run) => run.shakerBoughtAfterDay[i] ?? Infinity)
    print(
      `shaker ${i + 2} ($${CONFIG.equipment.shaker}) affordable at the results of day: ` +
        `${after.join(', ')} (seeds ${SEEDS.join(', ')})`
    )
  }
}

function tips(runs: readonly EconomyRun[]) {
  const orders = runs.flatMap((run) => run.days.flatMap((d) => d.orders))
  const [top] = CONFIG.pricing.tips
  for (const complexity of [1, 2, 3, 4]) {
    const these = orders.filter((o) => o.complexity === complexity)
    if (these.length === 0) continue
    const happy = these.filter((o) => o.patienceLeft >= top.minShare).length
    print(
      `complexity ${complexity}: ${these.length} orders, top tip ${fixed((100 * happy) / these.length, 0)}%, ` +
        `median patience left ${fixed(these.map((o) => o.patienceLeft).sort((a, b) => a - b)[Math.floor(these.length / 2)], 2)}`
    )
  }
}

describe.runIf(REPORT)('economy report', () => {
  it('prints the report', () => {
    for (const speed of SPEEDS) {
      const runs = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed }))
      print(`== ${speed} bots, ${SEEDS.length} seeds, ${DAYS} days, buying from the wishlist ==`)
      table(runs)
      labour(runs)
      purchases(runs)
      progress(runs)
      leftovers(runs)
      milestones(runs)
      tips(runs)
      if (node?.env.ECONOMY_COMPARE === '0') continue
      const shakers = SEEDS.map((seed) =>
        runEconomy({ seed, days: DAYS, speed, wishlist: SHAKERS_ONLY })
      )
      print()
      print(`-- ${speed} bots buying shakers only (3.7/4.1's policy) --`)
      table(shakers)
      purchases(shakers)
      const alone = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed, equipment: false }))
      print()
      print(`-- ${speed} bots with one shaker all along --`)
      table(alone)
      print()
    }
    print('== cans a pair makes flat out in a day (more customers than they can serve) ==')
    print('speed  unlocks of day  1 shaker  2 shakers  3 shakers')
    for (const speed of SPEEDS) {
      for (const day of [3, 10, 16, 26]) {
        const cans = [1, 2, 3].map(
          (shakers) => saturatedCapacity({ shakers, day, speed, seeds: [1, 2, 3] }, CONFIG).cans
        )
        print(
          `${speed.padEnd(6)} ${String(day).padStart(14)} ${cans.map((c) => fixed(c).padStart(9)).join('  ')}`
        )
      }
    }
    print()
    print('== the same with other machines (day 26 unlocks, 3 seeds) ==')
    print(`speed  ${MACHINE_SETS.map((m) => m.name.padStart(13)).join('')}`)
    for (const speed of SPEEDS) {
      const cans = MACHINE_SETS.map(
        (set) =>
          saturatedCapacity(
            { ...set, day: 26, speed, seeds: [1, 2, 3], expansions: set.expansions ?? 0 },
            CONFIG
          ).cans
      )
      print(`${speed.padEnd(6)} ${cans.map((c) => fixed(c).padStart(13)).join('')}`)
    }
    node?.stdout.write(`\n${out.join('\n')}\n`)
    expect(out.length).toBeGreaterThan(0)
  }, 600_000)
})
