// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CONFIG } from '@/src/sim'
import {
  BOT_SPEEDS,
  MODEL_SHAKERS,
  runEconomy,
  saturatedCapacity,
  type BotSpeed,
  type EconomyRun,
} from './economySim'

/*
 * The economy simulation's full report (3.7): `pnpm sim:economy`. Skipped in `pnpm test` (it
 * takes about 45–50 s); `economy.test.ts` asserts the targets on a shorter run. Prints, for
 * both bot speeds over several seeds, each demand row's days (demand, customers, losses, money,
 * cash and the modelled shakers), when the extra shakers become affordable, what one shaker alone
 * would lose, what a pair makes flat out with 1–3 shakers, and how often each complexity earns
 * the top tip. See `economySim.ts` for the equipment model.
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
const SEEDS = [1, 2, 3, 4, 5, 6]
const DAYS = 25

const out: string[] = []
const print = (line = '') => out.push(line)

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length
}

function fixed(value: number, digits = 1): string {
  return value.toFixed(digits)
}

/** Each demand row's days, `[first, last]`, up to `DAYS`. */
function ranges(): [number, number][] {
  const rows = CONFIG.days.demand.filter((row) => row.fromDay <= DAYS)
  return rows.map((row, i) => [row.fromDay, (rows[i + 1]?.fromDay ?? DAYS + 1) - 1])
}

function table(runs: readonly EconomyRun[]) {
  print('days   demand  cust  lost/day  sold  sales+tips  supplies  cash(end)  shakers  tip%  busy')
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
      ].join(' ')
    )
  }
}

/** Leftover paint per demand row: waste, cans left at the results, and the shelf's use. */
function leftovers(runs: readonly EconomyRun[]) {
  print('days   waste$/day  leftover cans  on shelf  shelf room')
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
    for (const speed of Object.keys(BOT_SPEEDS) as BotSpeed[]) {
      const runs = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed }))
      print(`== ${speed} bots, ${SEEDS.length} seeds, ${DAYS} days, modelled shakers ==`)
      table(runs)
      leftovers(runs)
      milestones(runs)
      tips(runs)
      const alone = SEEDS.map((seed) => runEconomy({ seed, days: DAYS, speed, equipment: false }))
      print()
      print(`-- ${speed} bots with one shaker all along --`)
      table(alone)
      print()
    }
    print('== cans a pair makes flat out in a day (more customers than they can serve) ==')
    print('speed  unlocks of day  1 shaker  2 shakers  3 shakers')
    for (const speed of Object.keys(BOT_SPEEDS) as BotSpeed[]) {
      for (const day of [3, 10, 16]) {
        const cans = [1, 2, 3].map(
          (shakers) => saturatedCapacity({ shakers, day, speed, seeds: [1, 2, 3] }, CONFIG).cans
        )
        print(
          `${speed.padEnd(6)} ${String(day).padStart(14)} ${cans.map((c) => fixed(c).padStart(9)).join('  ')}`
        )
      }
    }
    node?.stdout.write(`\n${out.join('\n')}\n`)
    expect(out.length).toBeGreaterThan(0)
  }, 600_000)
})
