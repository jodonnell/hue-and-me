/*
 * Scripted two-tab playtest (subtask 2.10, rewritten for the base station after Task 8): seat 1
 * (host) runs production, seat 2 (guest) takes orders and delivers bundles from the pickup area.
 * The guest hands bundles over across the desk once their customer has walked up to collect them
 * (walking a bundle out only if they don't come), and the host walks the first finished can of a
 * one-can order straight out to its customer instead (for the walk-out tip). Both tabs are driven
 * with real key presses: Interact (E) besides walking, and the panels' own keys (digits to pour
 * and scoop, Enter to take the can, Backspace to pour it away, Esc to leave it). Positions are
 * read from the dev-only `window.__hueFrame` hook so walking is closed-loop (BFS over the store's
 * tiles, one grid axis at a time), and every Interact press is checked against the HUD prompt
 * first; every panel key is checked against the can it changes. It exits 0 at the results of a
 * day once `targetOrders` customers have been served in all (counted from the stats, since
 * customers also collect their paint by themselves).
 *
 * A can (8.1-8.5, the order the tutorial teaches): an empty can from the can supply into the base
 * station; hold 1 for water and 2 for resin up to the item's base (a quarter of its amount each),
 * and press 3 once per scoop of matting powder for its sheen; take it (Enter) to a shaker for the
 * base's short shake; the mixed base into the mixer, where each pigment's key is held up to the
 * recipe scaled to the item's amount; take it (Enter) to the lid station and hold E to lid and
 * hammer it; then the full shake, and to the pickup area. Pours are closed-loop: a key is let go
 * once what's in the can plus the pour's ease-out tail (worked out with the sim's own
 * `nextPourFlow`, from `/src/sim/index.ts` loaded in the page) reaches the target, topped up with
 * taps if short; a base or paint poured too far over is poured away (at the mixer that takes the
 * base too, so the can starts again at the base station). Each can is kept to the order item it
 * was started for; one left over from a day that ended mid-job goes on to an item it still fits,
 * or in the bin.
 *
 * Days (3.1): both seats click Ready before opening and at the results, the host clicks "Open
 * the store" / "Next day", and the loops only work while the store is open or after hours.
 * `dayLength` (seconds open, dev-only `&daylen=`) shortens the day; default the full day. Before
 * marking ready the guest presses the shop's "Restock for today/tomorrow" (5.8), so the host's
 * "Next day" buys what the warehouse needs, and takes the supplier credit when the shop offers it.
 *
 * Unlocks (3.6): customers order any unlocked color and sheen, so the host only starts items the
 * stock can make (an empty can, the base's resin and the sheen's scoops, and every pigment's
 * ounces, up front or in the warehouse) and leaves the rest. Before opening the day loop logs
 * what's new today. `PLAYTEST_PARAMS` adds dev URL parameters to both seats, e.g. `&day=3&broke`
 * to start on day 3 with no cash or supplies.
 *
 * Restocking (5.10, 8.4): production draws on the front supplies (the can supply, each mixer's
 * canisters, and the base station's resin canister and powder hopper), refilled from the
 * warehouse. Before starting an item the host fetches what it needs: a case of cans (unloaded at
 * the can supply), a pigment cartridge (installed on the mixer), or from the base supply shelf a
 * resin cartridge or a bag of matting powder (picked by number, 1 resin and 2 powder, installed or
 * emptied at the base station). The guest, when it has nothing to deliver, tops up the can
 * supply, the resin canister, the powder hopper and the mixer's canisters at their low marks
 * (`<prefix>-guest-*` shots), and the host waits for what the guest is already bringing. A
 * canister that runs dry mid-pour leaves the can where it is while the cartridge is fetched.
 * The debug Restock in the game menu is only pressed when the warehouse can't make any item left
 * to do (it refills the starting supplies only, so it never brings later pigments).
 *
 * Not part of `pnpm test`. Needs:
 * - a dev server (`pnpm dev`, or `pnpm exec vite --port 5310 --bypass-lock` beside one already running);
 * - `puppeteer-core`, installed separately (not a project dependency): ESM ignores `NODE_PATH`,
 *   so copy this script into a scratch folder that has it in its node_modules
 *   (`npm i puppeteer-core` there) and run the copy;
 * - Chrome (`CHROME_PATH`, default the macOS app location).
 *
 * Usage: node playtest-seats.mjs [baseUrl] [ordersParam] [targetOrders] [dayLength]
 *   e.g. node playtest-seats.mjs http://localhost:5173/ 1-2 5 120
 * `PLAYTEST_DAYS=N` (3.7) also plays on until day N's results show, logging each day's totals,
 * e.g. `PLAYTEST_DAYS=3 node playtest-seats.mjs http://localhost:5310/ 1-2 3 150` (a day much
 * shorter than that leaves little time for two-can orders: one producer makes a can about every
 * 30 s). `PLAYTEST_MINUTES` (default 15) is how long the whole run may take before it fails: a
 * full day is about 5 minutes with its results, and since 8.5 day 1 brings 4 or 5 customers, so
 * the default 5 served can take two days.
 * Screenshots go to `PLAYTEST_SHOTS` (default ./playtest-shots) as `<PLAYTEST_PREFIX>-*.png`
 * (default 211).
 *
 * Mid game (4.7, `PLAYTEST_MIDGAME=1`; since 5.10 the warehouse comes with the store, so only the
 * shaker is bought): start on a later day with cash, e.g. `PLAYTEST_PARAMS='&day=5&cash=4000'`,
 * and play that day; at its results the host adds a second shaker to the shared cart (Upgrades,
 * Machines), both mark ready and the host's "Next day" buys it; before opening the next day the
 * host moves the new shaker onto the warehouse floor in the Arrange tab, and during that day the
 * host puts cans (bases or sealed paint) into the bought shaker first, walking through the
 * warehouse door to it. The run finishes at the results of the day a can went into the bought
 * shaker, once `targetOrders` customers have been served in all, e.g.
 * `PLAYTEST_MIDGAME=1 PLAYTEST_PARAMS='&day=5&cash=4000' PLAYTEST_PREFIX=47 \
 *   node playtest-seats.mjs http://localhost:5310/ 1-2 4 120`.
 */
import { mkdirSync } from 'node:fs'
import process from 'node:process'
import puppeteer from 'puppeteer-core'

const dir = process.env.PLAYTEST_SHOTS ?? 'playtest-shots'
const prefix = process.env.PLAYTEST_PREFIX ?? '211'
mkdirSync(dir, { recursive: true })
const base = process.argv[2] ?? 'http://localhost:5173/'
const ordersParam = process.argv[3] ?? '1-2'
const target = Number(process.argv[4] ?? 5)
const dayLength = process.argv[5] ? `&daylen=${Number(process.argv[5])}` : ''
const extraParams = process.env.PLAYTEST_PARAMS ?? ''
// Days to play through to their results before finishing (3.7), as well as the orders.
const minDays = Number(process.env.PLAYTEST_DAYS ?? 1)
let resultsDay = 0
// Mid game (4.7): buy a shaker, place it in the warehouse, and use it.
const midgame = process.env.PLAYTEST_MIDGAME === '1'
/** The bought shaker's station id, once built. */
let boughtShaker = null
/** The day the bought shaker went to work, once a can has been put in it. */
let boughtUsedOn = 0
let shopped = false
let arranged = false
/** Customers served (lifetime) at the last results. */
let servedAtResults = 0
const deadline = Date.now() + Number(process.env.PLAYTEST_MINUTES ?? 15) * 60 * 1000

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--window-size=1300,900'],
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const logT0 = Date.now()
const say = (...a) => console.log(`[${((Date.now() - logT0) / 1000).toFixed(1).padStart(6)}]`, ...a)

// Screen-relative keys for each grid direction (W walks up the screen).
const DIR_KEYS = {
  N: ['KeyW', 'KeyD'],
  S: ['KeyS', 'KeyA'],
  W: ['KeyW', 'KeyA'],
  E: ['KeyS', 'KeyD'],
}
/** The base station's keys (8.2): water, resin, then a scoop of matting powder. */
const BASE_KEYS = { water: 'Digit1', resin: 'Digit2', scoop: 'Digit3' }
/** The base supply shelf's picker (8.4): resin cartridges, then bags of powder. */
const BASE_SHELF_KEYS = { resin: 'Digit1', powder: 'Digit2' }
const SCALE = 1000

async function newPage(ctx, name) {
  // Each seat in its own window, so both are on screen: a tab behind another gets no animation
  // frames, so its game view would never draw.
  const p = await ctx.newPage({ type: 'window' })
  await p.setViewport({ width: 1300, height: 860 })
  p.on('console', (m) => {
    if (!['debug', 'info', 'log'].includes(m.type())) say(`[${name}] ${m.type()}: ${m.text()}`)
  })
  p.on('pageerror', (e) => say(`[${name}] pageerror: ${e.message}`))
  const cdp = await p.createCDPSession()
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  p.label = name
  p.held = new Set()
  return p
}

const text = async (page, sel) =>
  page.$eval(sel, (e) => e.innerText.replace(/\n/g, ' | ')).catch(() => '')
const hud = (page) => text(page, '.player-hud')

/**
 * Loads the sim's own rules into the page (`window.__ptSim`, the same module the game uses), for
 * the targets, the pour's tail and when a shaker is done.
 */
async function loadSim(page) {
  await page.evaluate(async () => {
    window.__ptSim = await import('/src/sim/index.ts')
  })
}

/** The state the page draws, trimmed. */
async function frame(page) {
  return page.evaluate(() => {
    const f = window.__hueFrame?.()
    const sim = window.__ptSim
    if (!f || !sim) return null
    const s = f.current
    const config = sim.upgradedConfig(sim.CONFIG, s.upgrades)
    return {
      tick: s.tick,
      players: s.players.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        lock: p.mixerLock ? { stationId: p.mixerLock.stationId } : null,
        carrying: p.carrying,
      })),
      // The front supplies (5.10, 8.4): canisters in hundredths of an ounce by mixer.
      front: {
        emptyCans: s.front.emptyCans,
        resin: s.front.resin,
        powder: s.front.powder,
        canisters: Object.fromEntries(s.front.canisters.map((c) => [c.stationId, c.ounces])),
      },
      customers: s.customers.map((c) => ({
        id: c.id,
        tile: c.tile,
        phase: c.phase,
        orderNumber: c.orderNumber,
      })),
      orders: s.orders,
      cans: s.cans.map((c) => ({
        id: c.id,
        state: c.state,
        location: c.location,
        sheen: c.sheen,
        water: c.water,
        resin: c.resin,
        scoops: c.scoops,
        ounces: c.ounces,
        assignment: c.assignment,
        // Shaken through (paint or a base), by the store's own shake times.
        done: sim.shakingDone(c, config),
      })),
      day: { number: s.day.number, phase: s.day.phase, ticksLeft: s.day.ticksLeft },
      stats: s.stats,
      cash: s.cash,
      // Hundredths of an ounce, scoops and cans in the warehouse.
      stock: s.stock,
      creditOwed: s.creditOwed,
      newUnlocks: s.day.newUnlocks,
      unlockedColors: s.unlocks.colors.length,
      unlocks: { sheens: s.unlocks.sheens, ingredients: s.unlocks.ingredients },
    }
  })
}

async function layoutOf(page) {
  return page.evaluate(() => {
    const l = window.__hueFrame().current.layout
    return { width: l.width, height: l.height, tiles: l.tiles, stations: l.stations }
  })
}

let LAYOUT = null
function solid(x, y) {
  if (x < 0 || y < 0 || x >= LAYOUT.width || y >= LAYOUT.height) return true
  const t = LAYOUT.tiles[y * LAYOUT.width + x]
  if (t.kind !== 'floor' && t.kind !== 'entrance') return true
  return LAYOUT.stations.some(
    (s) => x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height
  )
}
function nextTile(from, to, blocked) {
  const key = (t) => `${t.x},${t.y}`
  const prev = new Map([[key(to), null]])
  const queue = [to]
  while (queue.length) {
    const t = queue.shift()
    if (t.x === from.x && t.y === from.y) return prev.get(key(t)) ?? to
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const n = { x: t.x + dx, y: t.y + dy }
      if (prev.has(key(n)) || solid(n.x, n.y)) continue
      if (blocked.has(key(n)) && !(n.x === from.x && n.y === from.y)) continue
      prev.set(key(n), t)
      queue.push(n)
    }
  }
  return null
}

async function setKeys(page, keys) {
  const want = new Set(keys)
  for (const k of [...page.held])
    if (!want.has(k)) {
      await page.keyboard.up(k)
      page.held.delete(k)
    }
  for (const k of want)
    if (!page.held.has(k)) {
      await page.keyboard.down(k)
      page.held.add(k)
    }
}

/** Walks to a tile's centre (or a moving target's tile), closed-loop. */
async function goTo(page, me, getTile, timeoutMs = 20000) {
  const started = Date.now()
  let lastPos = null
  let stuckSince = Date.now()
  while (Date.now() - started < timeoutMs) {
    const f = await frame(page)
    const tile = typeof getTile === 'function' ? getTile(f) : getTile
    if (!tile) {
      await setKeys(page, [])
      return false
    }
    const p = f.players.find((pl) => pl.id === me)
    const cx = tile.x * SCALE + 500
    const cy = tile.y * SCALE + 500
    if (Math.abs(p.x - cx) < 180 && Math.abs(p.y - cy) < 180) {
      await setKeys(page, [])
      await sleep(60)
      return true
    }
    if (lastPos && (lastPos.x !== p.x || lastPos.y !== p.y)) stuckSince = Date.now()
    lastPos = { x: p.x, y: p.y }
    const here = { x: Math.floor(p.x / SCALE), y: Math.floor(p.y / SCALE) }
    const partner = f.players.find((pl) => pl.id !== me)
    const blocked = new Set([`${Math.floor(partner.x / SCALE)},${Math.floor(partner.y / SCALE)}`])
    let next = tile
    if (here.x !== tile.x || here.y !== tile.y) next = nextTile(here, tile, blocked) ?? tile
    const offX = p.x - (here.x * SCALE + 500)
    const offY = p.y - (here.y * SCALE + 500)
    let dirName
    const partnerTile = { x: Math.floor(partner.x / SCALE), y: Math.floor(partner.y / SCALE) }
    if (
      partnerTile.x === tile.x &&
      partnerTile.y === tile.y &&
      Math.abs(here.x - tile.x) + Math.abs(here.y - tile.y) <= 1
    ) {
      // The partner is standing where we're going: wait for them to move on.
      await setKeys(page, [])
      await sleep(100)
      stuckSince = Date.now()
      continue
    }
    if (Date.now() - stuckSince > 1000) {
      // Blocked by the partner: step aside a random way for a random moment.
      const sides = (next.x !== here.x ? ['N', 'S'] : ['W', 'E']).filter((d) => {
        const o = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[d]
        return !solid(here.x + o[0], here.y + o[1])
      })
      const back = next.x !== here.x ? (next.x > here.x ? 'W' : 'E') : next.y > here.y ? 'N' : 'S'
      dirName = sides.length ? sides[Math.floor(Math.random() * sides.length)] : back
      await setKeys(page, DIR_KEYS[dirName])
      await sleep(200 + Math.random() * 400)
      await setKeys(page, [])
      await sleep(Math.random() * 300)
      stuckSince = Date.now()
      continue
    }
    if (next.x !== here.x) {
      dirName = Math.abs(offY) > 150 ? (offY > 0 ? 'N' : 'S') : next.x > here.x ? 'E' : 'W'
    } else if (next.y !== here.y) {
      dirName = Math.abs(offX) > 150 ? (offX > 0 ? 'W' : 'E') : next.y > here.y ? 'S' : 'N'
    } else if (Math.abs(p.x - cx) >= Math.abs(p.y - cy)) {
      dirName = p.x < cx ? 'E' : 'W'
    } else {
      dirName = p.y < cy ? 'S' : 'N'
    }
    await setKeys(page, DIR_KEYS[dirName])
    await sleep(20)
  }
  await setKeys(page, [])
  throw new Error(
    `${page.label}: couldn't reach ${JSON.stringify(typeof getTile === 'function' ? 'target' : getTile)}`
  )
}

/** The direction keys from a station's work tile toward the station. */
const TOWARD = { south: 'N', north: 'S', west: 'E', east: 'W' }

/**
 * Walks to a station's work tile and turns to it with a tap toward it (the focus goes by where a
 * player faces: arriving sideways, the station beside it may be the one in front).
 */
async function goWork(page, me, st, timeoutMs = 20000) {
  await goTo(page, me, workTile(st), timeoutMs)
  await setKeys(page, DIR_KEYS[TOWARD[st.facing]])
  await sleep(70)
  await setKeys(page, [])
  await sleep(60)
  return true
}

const matches = (h, want) => (typeof want === 'string' ? h.includes(want) : want.test(h))

/** Waits for the HUD to show `want` (string or RegExp), then presses `key`. */
async function act(page, want, key, waitMs = 2500) {
  const started = Date.now()
  let h = ''
  while (Date.now() - started < waitMs) {
    h = await hud(page)
    if (matches(h, want)) {
      await page.keyboard.press(key)
      await sleep(120)
      return true
    }
    await sleep(60)
  }
  await page.screenshot({ path: `${dir}/${prefix}-fail-${page.label}.png` })
  const f = await frame(page)
  const at = f?.players.map(
    (p) => `${p.id} at (${(p.x / SCALE).toFixed(2)}, ${(p.y / SCALE).toFixed(2)})`
  )
  throw new Error(`${page.label}: HUD never showed ${want}; it shows: ${h}; ${at?.join(', ')}`)
}

/** True if the HUD shows `want` within `waitMs` (no press). */
async function shows(page, want, waitMs = 1500) {
  const started = Date.now()
  while (Date.now() - started < waitMs) {
    if (matches(await hud(page), want)) return true
    await sleep(60)
  }
  return false
}

/** Waits for the HUD to show `want`, then holds E until the lid station's can is sealed. */
async function holdToSeal(page, want, lid) {
  const started = Date.now()
  let h = ''
  while (!matches(h, want)) {
    if (Date.now() - started > 2500)
      throw new Error(`${page.label}: HUD never showed ${want}: ${h}`)
    await sleep(60)
    h = await hud(page)
  }
  await page.keyboard.down('KeyE')
  await sleep(900)
  await shotOnce(page, 'host-hammering')
  try {
    await untilState(page, (g) => inSlot(g, lid.id)?.state === 'sealed', 6000, 'sealed lid')
  } finally {
    await page.keyboard.up('KeyE')
  }
  await sleep(100)
}

async function untilState(page, pred, waitMs, what) {
  const started = Date.now()
  while (Date.now() - started < waitMs) {
    const f = await frame(page)
    if (f && pred(f)) return f
    await sleep(80)
  }
  throw new Error(`${page.label}: timed out waiting for ${what}`)
}

const station = (type) => LAYOUT.stations.find((s) => s.type === type)
const stationById = (id) => LAYOUT.stations.find((s) => s.id === id)
/** The tile a station is worked from (in front of its middle). */
const workTile = (s) => {
  const midX = s.x + Math.floor((s.width - 1) / 2)
  const midY = s.y + Math.floor((s.height - 1) / 2)
  if (s.facing === 'south') return { x: midX, y: s.y + s.height }
  if (s.facing === 'north') return { x: midX, y: s.y - 1 }
  if (s.facing === 'west') return { x: s.x - 1, y: midY }
  return { x: s.x + s.width, y: midY }
}
const inSlot = (f, stationId) =>
  f.cans.find((c) => c.location.kind === 'slot' && c.location.stationId === stationId)
const heldBy = (f, me) =>
  f.cans.find((c) => c.location.kind === 'player' && c.location.playerId === me)
const me1 = (f, me) => f.players.find((p) => p.id === me)

let shots = 0
async function shot(page, name) {
  shots += 1
  await page.screenshot({ path: `${dir}/${prefix}-${String(shots).padStart(2, '0')}-${name}.png` })
}
const seen = new Set()
async function shotOnce(page, name) {
  if (seen.has(name)) return
  seen.add(name)
  await shot(page, name)
}

/** Opens a production panel's selector, or throws. */
async function panel(page, selector) {
  const found = await page.waitForSelector(selector, { timeout: 3000 }).catch(() => null)
  if (!found) {
    await page.screenshot({ path: `${dir}/${prefix}-fail-${page.label}.png` })
    throw new Error(`${page.label}: ${selector} never opened; HUD: ${await hud(page)}`)
  }
  await sleep(120)
}

/** Esc, only while a production panel is open (with none, Esc opens the game menu). */
async function closePanel(page) {
  if (await page.$('.production-panel')) {
    await page.keyboard.press('Escape')
    await sleep(200)
  }
}

// ---- Recipes and pouring ---------------------------------------------------------------

/**
 * What a can for this item holds when right (8.1), from the sim: water, resin and each pigment
 * in hundredths of an ounce, the sheen's scoops, and the item's tolerances.
 */
async function targetsFor(page, item) {
  return page.evaluate(({ color, sheen, amount }) => {
    const sim = window.__ptSim
    const catalog = sim.colorByCode(color)
    if (!catalog) return null
    const t = sim.paintTarget(catalog, amount)
    const tol = sim.tolerancesAt(amount)
    return {
      water: t.water,
      resin: t.resin,
      ounces: t.ounces,
      scoops: sim.scoopsForSheen(sheen),
      perfect: tol.perfect,
      sale: tol.sale,
    }
  }, item)
}

/**
 * The can in this player's open panel and the pour now: what's in it, whether paint is still
 * flowing, and the hundredths of an ounce still to land if the key were let go now (the eased
 * pour's tail, worked out with the sim's `nextPourFlow`) and in the next tick.
 */
async function pourInfo(page, me) {
  return page.evaluate((me) => {
    const sim = window.__ptSim
    const s = window.__hueFrame().current
    const lock = s.players.find((p) => p.id === me)?.mixerLock
    if (!lock) return null
    const can = s.cans.find(
      (c) =>
        c.location.kind === 'slot' &&
        c.location.stationId === lock.stationId &&
        c.location.slot === lock.slot
    )
    if (!can) return null
    const config = sim.upgradedConfig(sim.CONFIG, s.upgrades)
    const st = s.layout.stations.find((x) => x.id === lock.stationId)
    const rate = sim.pourRate(st, config)
    let tail = 0
    let flow = lock.flow
    for (let n = 0; flow && n < 200; n++) {
      flow = sim.nextPourFlow(flow, null, config)
      tail += flow ? sim.flowUnits(rate, flow.level) : 0
    }
    const step = lock.flow ? sim.flowUnits(rate, lock.flow.level) : 0
    // What's left to pour of each: the base station's resin canister (water never runs out), or
    // the mixer's canisters.
    const left =
      st.type === 'baseStation'
        ? { water: 1e9, resin: s.front.resin }
        : (s.front.canisters.find((c) => c.stationId === st.id)?.ounces ?? {})
    return {
      left,
      tick: s.tick,
      flowing: lock.flow !== null,
      tail,
      step,
      water: can.water,
      resin: can.resin,
      scoops: can.scoops,
      ounces: can.ounces,
      state: can.state,
      id: can.id,
    }
  }, me)
}

const amountIn = (info, id) => (id === 'water' || id === 'resin' ? info[id] : info.ounces[id])

/** Waits for the open panel's pour to stop flowing; returns the last reading. */
async function settled(page, me) {
  let info = await pourInfo(page, me)
  const until = Date.now() + 3000
  while (info?.flowing && Date.now() < until) {
    await sleep(25)
    info = await pourInfo(page, me)
  }
  return info
}

/**
 * Holds `key` until the can's `id` (water, resin or a pigment) will come to about `want`
 * hundredths of an ounce once the tail lands, then taps it up while it's short by more than `tol`.
 * Returns the reading once it's settled (`null` if the panel closed).
 */
async function pourTo(page, me, id, key, want, tol) {
  let info = await settled(page, me)
  for (let attempt = 0; info && attempt < 5; attempt++) {
    if (amountIn(info, id) >= want - tol) return info
    // Its canister is empty: nothing to hold the key for (the caller fetches a cartridge).
    if (!((info.left[id] ?? 0) > 0)) return { ...info, dry: true }
    await page.keyboard.down(key)
    const until = Date.now() + 15000
    try {
      while (Date.now() < until) {
        await sleep(8)
        info = await pourInfo(page, me)
        if (!info || !((info.left[id] ?? 0) > 0)) break
        if (amountIn(info, id) + info.tail + info.step / 2 >= want) break
      }
    } finally {
      await page.keyboard.up(key)
    }
    info = await settled(page, me)
  }
  return info
}

/**
 * At the open base station panel (8.2): pours the item's water and resin, adds the sheen's
 * scoops, and pours it away to start again if anything's over (twice at most). Returns 'ok'
 * when the base is right, 'failed', or the supply that ran out ('resin' or 'powder').
 */
async function prepareBase(page, me, t) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let info = await pourTo(page, me, 'water', BASE_KEYS.water, t.water, t.perfect / 2)
    info = info && (await pourTo(page, me, 'resin', BASE_KEYS.resin, t.resin, t.perfect / 2))
    if (info?.dry) return 'resin'
    // Still short of either (a pour cut off): top it up on the next attempt.
    if (info && (info.water < t.water - t.perfect || info.resin < t.resin - t.perfect)) continue
    while (info && info.scoops < t.scoops) {
      if ((await frame(page)).front.powder < 1) return 'powder'
      const before = info.scoops
      await page.keyboard.press(BASE_KEYS.scoop)
      const until = Date.now() + 2000
      while (info && info.scoops === before && Date.now() < until) {
        await sleep(40)
        info = await pourInfo(page, me)
      }
      if (info?.scoops === before) throw new Error(`${page.label}: a scoop of powder didn't go in`)
    }
    if (!info) return 'failed'
    const over =
      info.water > t.water + t.perfect || info.resin > t.resin + t.perfect || info.scoops > t.scoops
    if (!over) {
      say(
        `host: base ${info.water / 100} oz water, ${info.resin / 100} oz resin, ${info.scoops} scoops (wanted ${t.water / 100}, ${t.resin / 100}, ${t.scoops})`
      )
      return 'ok'
    }
    say(`host: base over (water ${info.water}, resin ${info.resin}); pouring it away`)
    await page.keyboard.press('Backspace')
    await untilState(
      page,
      (g) => g.cans.find((c) => c.id === info.id)?.state === 'empty',
      2000,
      'the base poured away'
    )
  }
  return 'failed'
}

/**
 * At the open mixer panel: holds each pigment's canister key (numbered by the unlocked
 * ingredients, in catalog order) up to the item's recipe. Returns 'ok', 'over' if any
 * ingredient ended past the sale tolerance (the caller pours the can away), 'gone' if the panel
 * closed, or the ingredient whose canister ran dry.
 */
async function pourPigments(page, me, t, unlocked) {
  let info = null
  for (const ing of unlocked) {
    const want = t.ounces[ing] ?? 0
    if (!want) continue
    info = await pourTo(page, me, ing, `Digit${unlocked.indexOf(ing) + 1}`, want, t.perfect / 2)
    if (!info) return 'gone'
    if (info.dry) return ing
  }
  info = await settled(page, me)
  if (!info) return 'gone'
  const off = unlocked.map((ing) => (info.ounces[ing] ?? 0) - (t.ounces[ing] ?? 0))
  say(
    `host: poured ${unlocked.map((ing, i) => `${ing} ${(info.ounces[ing] ?? 0) / 100}${off[i] ? ` (${off[i] > 0 ? '+' : ''}${off[i] / 100})` : ''}`).join(', ')}`
  )
  return off.some((o) => o > t.sale) ? 'over' : 'ok'
}

// ---- Days ------------------------------------------------------------------------------

/** Clicks the day panel's button with this exact label (or prefix), if it's there and enabled. */
async function clickButton(page, label, prefix = false) {
  return page.evaluate(
    (want, startsWith) => {
      const b = [...document.querySelectorAll('.day-panel button')].find((e) => {
        const t = e.textContent.trim()
        return (startsWith ? t.startsWith(want) : t === want) && !e.disabled
      })
      b?.click()
      return Boolean(b)
    },
    label,
    prefix
  )
}

/** Clicks the day panel's tab (or Upgrades sub-tab) with this label. */
async function clickTab(page, label) {
  const clicked = await page.evaluate((want) => {
    const tab = [...document.querySelectorAll('.day-panel [role="tab"]')].find(
      (e) => e.textContent.trim() === want
    )
    tab?.click()
    return Boolean(tab)
  }, label)
  if (!clicked) throw new Error(`${page.label}: no ${label} tab`)
  await sleep(250)
}

/** Clicks the enabled button with this aria-label. */
async function clickLabelled(page, label) {
  const clicked = await page.evaluate((want) => {
    const b = [...document.querySelectorAll('button')].find(
      (e) => !e.disabled && e.getAttribute('aria-label') === want
    )
    b?.click()
    return Boolean(b)
  }, label)
  if (!clicked) throw new Error(`${page.label}: no enabled button "${label}"`)
  await sleep(250)
}

/**
 * The guest presses "Restock for today/tomorrow" in the Supplies tab (5.8): the shared cart
 * tops up what the warehouse needs, as far as the cash goes.
 */
async function restockCart(guest) {
  await clickTab(guest, 'Supplies').catch(() => {})
  if (await clickButton(guest, 'Restock for', true)) {
    await sleep(300)
    say(`guest: restock in the cart: ${await text(guest, '.shop-cart')}`)
  }
}

/**
 * Mid game (4.7), once per step: at the results the host adds a shaker to the shared cart (the
 * host's "Next day" buys it); before opening the next day the host moves the bought shaker onto
 * the warehouse floor in the Arrange tab.
 */
async function midgameStep(host, guest, f) {
  if (f.day.phase === 'results' && !shopped) {
    shopped = true
    await clickTab(host, 'Upgrades')
    await clickTab(host, 'Machines')
    await clickLabelled(host, 'Add Shaker')
    await sleep(300)
    await shot(host, 'host-cart-shaker')
    say(`shop: host added a shaker; cart: ${await text(host, '.shop-cart')}`)
  }
  if (f.day.phase === 'beforeOpening' && shopped && !arranged) {
    arranged = true
    const layout = await layoutOf(host)
    const bought = layout.stations.find((s) => s.type === 'shaker' && s.id !== 'shaker-1')
    // The store's east wall is the column of the warehouse's doorway (the first one built; later
    // expansions' doorways are further out); the warehouse floor is east of it.
    const doors = layout.tiles.flatMap((t, i) => (t.area === 'doorway' ? [i % layout.width] : []))
    const wall = Math.min(...doors)
    if (!bought || !doors.length) throw new Error('the shaker was not built')
    boughtShaker = bought.id
    say(`built: ${bought.id} at (${bought.x}, ${bought.y}) facing ${bought.facing}`)
    await clickTab(host, 'Arrange')
    await shot(host, 'host-arrange')
    const picked = await host.evaluate((id) => {
      const b = document.querySelector(`.arrange-station[data-station="${id}"]`)
      b?.click()
      return Boolean(b)
    }, bought.id)
    if (!picked) throw new Error(`no ${bought.id} in the Arrange tab`)
    await sleep(300)
    // The first tile on the warehouse floor (east of the store's wall) where it fits.
    const spot = await host.evaluate((wall) => {
      const tile = [...document.querySelectorAll('.arrange-tile.fits')].find(
        (e) => Number(e.dataset.tile.split(',')[0]) > wall
      )
      tile?.click()
      return tile?.dataset.tile ?? null
    }, wall)
    if (!spot) throw new Error('no place for the shaker in the warehouse')
    await sleep(400)
    await shot(host, 'host-arrange-moved')
    LAYOUT = await layoutOf(host)
    const moved = stationById(boughtShaker)
    say(`host moved ${boughtShaker} to (${moved.x}, ${moved.y}) facing ${moved.facing}`)
    if (moved.x <= wall) throw new Error('the shaker did not move into the warehouse')
  }
}

/**
 * Before opening and at the results: the guest restocks the cart, both seats mark ready, then
 * the host confirms. Runs beside the work loops for the whole playtest, screenshotting each phase
 * once per day.
 */
async function dayLoop(host, guest) {
  const logged = new Set()
  while (!stop) {
    const f = await frame(host)
    const phase = f?.day.phase
    if (phase) await shotOnce(host, `day${f.day.number}-${phase}`)
    if (phase === 'results' && f.day.number > resultsDay) {
      resultsDay = f.day.number
      const d = f.stats
      servedAtResults = d.customersServed
      say(
        `day ${f.day.number} results: cash ${f.cash}, lifetime served ${d.customersServed} lost ${d.customersLost} sold ${d.cansSold} sales ${d.sales} tips ${d.tips}`
      )
      if (finished()) stop = true
    }
    if (stop) break
    if (phase === 'beforeOpening' || phase === 'results') {
      if (f.day.ticksLeft === null) {
        const step = `${f.day.number}-${phase}`
        if (!logged.has(step)) {
          logged.add(step)
          if (phase === 'beforeOpening') {
            say(
              `day ${f.day.number} new:`,
              JSON.stringify(f.newUnlocks),
              `colors ${f.unlockedColors}`
            )
          }
          if (f.creditOwed > 0) say('supplier credit owed:', f.creditOwed)
          if (midgame) await midgameStep(host, guest, f)
          await restockCart(guest)
          // Stuck (no paint can be made, no cash for supplies): take the supplier credit.
          if (await clickButton(guest, 'Take supplier credit')) {
            say('guest: took the supplier credit')
            await shotOnce(guest, `day${f.day.number}-credit`)
            await sleep(400)
          }
          await shotOnce(guest, `day${f.day.number}-${phase}-guest-shop`)
        }
        await clickButton(host, 'Ready')
        await clickButton(guest, 'Ready')
        await sleep(300)
        const label = phase === 'results' ? 'Next day' : 'Open the store'
        if (await clickButton(host, label)) say(`host: ${label} (day ${f.day.number})`)
      }
    }
    await sleep(250)
  }
}

/** Waits while the store isn't working (true once it is; false after waiting a while). */
async function waitWorking(page) {
  const f = await frame(page)
  if (f && (f.day.phase === 'open' || f.day.phase === 'afterHours')) return true
  await setKeys(page, [])
  await sleep(300)
  return false
}

/** Runs a work loop, starting it over when it fails because the store closed under it. */
async function resilient(loop, page) {
  for (;;) {
    try {
      return await loop(page)
    } catch (e) {
      const f = await frame(page)
      if (stop || !f || f.day.phase === 'open') throw e
      say(`${page.label}: interrupted by ${f.day.phase}: ${e.message}`)
      await setKeys(page, []).catch(() => {})
      for (const k of ['KeyE', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'])
        await page.keyboard.up(k).catch(() => {})
    }
  }
}

// ---- Supplies ----------------------------------------------------------------------------

/** Where a carried supply goes, and the prompt it's put in with (5.10, 8.4). */
function supplyDestination(product) {
  if (product === 'emptyCans') return { to: station('canSupply'), prompt: 'Unload the case' }
  if (product === 'resin') {
    return { to: station('baseStation'), prompt: 'Install the resin cartridge' }
  }
  if (product === 'powder') return { to: station('baseStation'), prompt: 'Empty the bag' }
  return { to: station('mixer'), prompt: 'Install the cartridge' }
}
const shelfFor = (product) =>
  station(
    product === 'emptyCans'
      ? 'canCases'
      : product === 'resin' || product === 'powder'
        ? 'baseShelf'
        : 'cartridgeRack'
  )

/** Takes a carried supply to where it goes (or back to its shelf if it can't go in). */
async function deliverSupply(page, me, product, shotName) {
  const { to, prompt } = supplyDestination(product)
  await goWork(page, me, to, 30000)
  await shotOnce(page, `${shotName}-prompt`)
  // The partner may have the station's panel open: wait a while for it to take the supply.
  if (await shows(page, prompt, 12000)) {
    await act(page, prompt, 'KeyE')
    await sleep(150)
    await shotOnce(page, `${shotName}-done`)
    return true
  }
  say(`${page.label}: couldn't put the ${product} in (${await hud(page)}); putting it back`)
  await goWork(page, me, shelfFor(product), 30000)
  await act(page, 'Put it back on the shelf', 'KeyE')
  return false
}

/**
 * Fetches one case, cartridge or bag from the warehouse (5.10, 8.4): walks to its shelf, takes it
 * (picking it by number where the shelf has a picker), and carries it to the can supply, the
 * mixer or the base station to unload, install or empty it.
 */
async function fetchSupply(page, me, f, product, shotName) {
  const shelf = shelfFor(product)
  const what =
    product === 'emptyCans'
      ? 'a case of cans'
      : product === 'powder'
        ? 'a bag of matting powder'
        : `a ${product} cartridge`
  say(`${page.label}: fetching ${what}`)
  await goWork(page, me, shelf, 30000)
  if (product === 'emptyCans') {
    await act(page, 'Take a case of empty cans', 'KeyE')
  } else {
    const base = product === 'resin' || product === 'powder'
    await act(page, base ? 'Take resin or powder' : 'Take a cartridge', 'KeyE')
    await panel(page, '.supply-picker')
    await shotOnce(page, `${shotName}-picker`)
    await page.keyboard.press(
      base ? BASE_SHELF_KEYS[product] : `Digit${f.unlocks.ingredients.indexOf(product) + 1}`
    )
  }
  await untilState(page, (g) => me1(g, me).carrying === product, 2000, `${what} in hand`)
  await shotOnce(page, `${shotName}-carrying`)
  return deliverSupply(page, me, product, shotName)
}

// ---- Host: production -------------------------------------------------------------------

let stop = false
/** Order items (`order/index`) a can was started for. */
const startedItems = new Set()
/** The order item each of the host's cans is for, by can id. */
const canFor = new Map()
let hostCans = 0
let hostWalkedOut = false
let lastDebugRestock = 0
/** Supplies that wouldn't go in up front lately (e.g. a cartridge with more left in the canister than the warehouse holds), by product: when to try again. */
const blockedUntil = new Map()

const itemKey = (it) => `${it.order}/${it.index}`
/** The order item, if its order is still open and it isn't ready or delivered yet. */
function liveItem(f, it) {
  if (!it) return null
  const order = f.orders.find((o) => o.number === it.order && o.status === 'open')
  const item = order?.items[it.index]
  return item && (item.status === 'toDo' || item.status === 'inProgress') ? it : null
}
/** Items to do that no can has been started for, oldest first. */
function freeItems(f) {
  return f.orders.flatMap((o) =>
    o.status !== 'open'
      ? []
      : o.items
          .map((it, index) => ({ ...it, order: o.number, index }))
          .filter((it) => it.status === 'toDo' && !startedItems.has(itemKey(it)))
  )
}

/**
 * Supplies an item needs up front that aren't there (5.10, 8.4), most urgent first: an empty
 * can, the base's resin (and half an ounce over), the sheen's scoops, each pigment (and half an
 * ounce over, after what the cans already on their way to the mixer will take, `reserved`).
 * `t` is the item's targets.
 */
function missingFor(f, t, unlocked, reserved = {}) {
  const need = []
  if (f.front.emptyCans < 1) need.push('emptyCans')
  if (f.front.resin < t.resin + 50) need.push('resin')
  if (f.front.powder < t.scoops) need.push('powder')
  const canisters = f.front.canisters[station('mixer').id] ?? {}
  for (const ing of unlocked) {
    const want = t.ounces[ing] ?? 0
    if (want && (canisters[ing] ?? 0) < want + (reserved[ing] ?? 0) + 50) need.push(ing)
  }
  return need
}

/** True if the warehouse holds what every missing supply needs (a case, cartridge or bag). */
function canFetch(f, need) {
  return need.every((p) =>
    p === 'emptyCans'
      ? f.stock.emptyCans > 0
      : p === 'resin' || p === 'powder'
        ? f.stock[p] > 0
        : (f.stock.ounces[p] ?? 0) > 0
  )
}

/** The debug Restock (in the game menu, dev only): fills the warehouse's starting supplies. */
async function debugRestock(page) {
  if (Date.now() - lastDebugRestock < 30000) return false
  lastDebugRestock = Date.now()
  say('host: nothing left in the warehouse for the items to do; Restock (debug)')
  await closePanel(page)
  const opened = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.hud-buttons button')].find((e) =>
      e.textContent.trim().startsWith('Menu')
    )
    b?.click()
    return Boolean(b)
  })
  // The info panel minimized: Esc opens the menu too (no panel is open now).
  if (!opened) await page.keyboard.press('Escape')
  await sleep(300)
  const [b] = await page.$$('xpath/.//button[contains(., "Restock (debug)")]')
  await b?.click()
  await sleep(200)
  await shotOnce(page, 'host-debug-restock')
  // Resume (Esc closes the menu).
  await page.keyboard.press('Escape')
  await sleep(300)
  return Boolean(b)
}

/** Every shaker, the bought one first (4.7: the host uses it whenever it's free). */
const shakers = () =>
  LAYOUT.stations
    .filter((st) => st.type === 'shaker')
    .sort((a, b) => (b.id === boughtShaker) - (a.id === boughtShaker))

const freeShaker = (f) => shakers().some((st) => !inSlot(f, st.id))
/**
 * True if a base may go in a shaker now: one is free, and once mixed the base can go on to the
 * mixer (it's free, or its can can go on to the lid station). A mixed base waiting in a shaker
 * for a mixer that can't empty would hold up the sealed paint behind it.
 */
const baseMayShake = (f) =>
  freeShaker(f) && (!inSlot(f, station('mixer').id) || !inSlot(f, station('lidStation').id))
/** Cans whose pigments are poured, waiting in the mixer for the lid station. */
const pouredCans = new Set()

/** Puts the held can (a base or sealed paint) in a free shaker. False if none is free. */
async function loadShaker(page, me, f) {
  const free = shakers().find((st) => !inSlot(f, st.id))
  if (!free) return false
  await goWork(page, me, free, 30000)
  if (!(await shows(page, 'Put in the shaker'))) {
    say(`host: no "Put in the shaker" at ${free.id}: ${await hud(page)}`)
    return false
  }
  await act(page, 'Put in the shaker', 'KeyE')
  await sleep(300)
  const g = await frame(page)
  const can = inSlot(g, free.id)
  if (free.id === boughtShaker) {
    if (can && !boughtUsedOn) {
      boughtUsedOn = g.day.number
      say(`host: put a can in the bought shaker ${free.id} in the warehouse (day ${g.day.number})`)
    }
    await shotOnce(page, 'host-warehouse-shaker')
  } else await shotOnce(page, can?.state === 'baseShaking' ? 'host-base-shake' : 'host-shaking')
  return true
}

/**
 * Walks the carried can out through the employee opening to its customer (who heads back to
 * their wait spot once the host is on the customer floor) and hands it over there.
 */
async function walkOutTo(page, me, n) {
  say(`host: walking the can out to customer #${n}`)
  const index = LAYOUT.tiles.findIndex((t) => t.area === 'employeeOpening')
  await goTo(page, me, { x: index % LAYOUT.width, y: Math.floor(index / LAYOUT.width) })
  const customerTile = (g) =>
    g.customers.find((c) => c.orderNumber === n && c.phase === 'waiting')?.tile
  if (!(await goTo(page, me, customerTile, 30000))) return false
  await shotOnce(page, 'host-walk-out-prompt')
  if (!(await shows(page, `to customer #${n}`))) {
    say(`host: customer #${n} won't take it: ${await hud(page)}`)
    return false
  }
  const before = (await frame(page)).cash
  await act(page, `to customer #${n}`, 'KeyE')
  await sleep(250)
  await shotOnce(page, 'host-walk-out-paid')
  const after = await frame(page)
  say(
    `host: walked #${n}'s can out: cash ${before} -> ${after.cash} (tips ${after.stats.tips}); served ${after.stats.customersServed}`
  )
  completed.push({ order: n, cans: 1, way: 'walked out (host)' })
  return true
}

/** Takes the carried can to the bin and throws it away. */
async function throwAway(page, me, why) {
  say(`host: throwing a can away (${why})`)
  await goWork(page, me, station('disposalBin'))
  await act(page, 'Throw the can away', 'KeyE')
  await act(page, 'Press again to confirm', 'KeyE')
}

/**
 * A base (or empty can) whose item went away (the customer gave up, or a day ended mid-job):
 * another item still to do that it fits, else `null`. An empty can fits any; a base, an item of
 * the same amount (and, mixed, the same sheen; unmixed, as many scoops or more).
 */
async function adopt(page, f, can) {
  for (const it of freeItems(f)) {
    if (can.state === 'empty') return it
    if (can.state !== 'base' && can.state !== 'baseMixed') return null
    const t = await targetsFor(page, it)
    if (
      !t ||
      Math.abs(can.water - t.water) > t.perfect ||
      Math.abs(can.resin - t.resin) > t.perfect
    )
      continue
    if (can.state === 'baseMixed' ? can.sheen === it.sheen : can.scoops <= t.scoops) return it
  }
  return null
}

/** The item this can is for (adopting another if its own went away), or `null`. */
async function itemFor(page, f, can) {
  const own = liveItem(f, canFor.get(can.id))
  if (own) return own
  if (canFor.has(can.id)) say(`host: ${can.id}'s order item went away`)
  const other = await adopt(page, f, can)
  if (other) {
    startedItems.add(itemKey(other))
    canFor.set(can.id, other)
    say(`host: ${can.id} (${can.state}) goes on to #${other.order} (item ${other.index + 1})`)
    return other
  }
  canFor.delete(can.id)
  return null
}

/** True if the can in this player's open panel sells as the item's color at its amount. */
async function sellsAsItem(page, me, item) {
  return page.evaluate(
    (me, { color, amount }) => {
      const sim = window.__ptSim
      const s = window.__hueFrame().current
      const lock = s.players.find((p) => p.id === me)?.mixerLock
      const can =
        lock &&
        s.cans.find(
          (c) =>
            c.location.kind === 'slot' &&
            c.location.stationId === lock.stationId &&
            c.location.slot === lock.slot
        )
      const catalog = sim.colorByCode(color)
      return Boolean(can && catalog && sim.sellsAs(can, catalog, sim.CONFIG, amount))
    },
    me,
    item
  )
}

/** Fetches a supply that ran out mid-pour, or presses the debug Restock if the warehouse has none. */
async function refill(page, me, product) {
  const f = await frame(page)
  say(`host: the ${product} ran out mid-pour`)
  // The guest is already bringing it: the can waits for that.
  if (f.players.some((p) => p.carrying === product)) {
    await sleep(1000)
    return
  }
  if (canFetch(f, [product])) await fetchSupply(page, me, f, product, `host-refill-${product}`)
  else await debugRestock(page)
}

/**
 * The base station's panel is open with this item's can (8.2): prepares the base, then takes it
 * to a free shaker for the base shake, or leaves it in the station (Esc) while none is free.
 */
async function baseWork(page, me, item) {
  await panel(page, '.base-panel')
  await shotOnce(page, 'host-base-panel')
  const t = await targetsFor(page, item)
  const prepared = await prepareBase(page, me, t)
  if (prepared !== 'ok') {
    // Left in the base station: finished once what ran out is fetched.
    await closePanel(page)
    if (prepared !== 'failed') await refill(page, me, prepared)
    return
  }
  await shotOnce(page, 'host-base-prepared')
  if (!baseMayShake(await frame(page))) {
    await closePanel(page)
    return
  }
  await page.keyboard.press('Enter')
  await untilState(page, (g) => heldBy(g, me)?.state === 'base', 2000, 'the base in hand')
  await loadShaker(page, me, await frame(page))
}

/**
 * The mixer's panel is open with this item's mixed base (8.3): pours the pigments, then takes it
 * to the lid station and hammers it shut, or leaves it in the mixer (Esc) while the lid station
 * is taken. Paint poured too far over is poured away (base and all) and the can taken, to start
 * again at the base station.
 */
async function mixerWork(page, me, item, f, pourNow = true) {
  await panel(page, '.mixer-panel')
  if (!pourNow) {
    await closePanel(page)
    return
  }
  const t = await targetsFor(page, item)
  let poured = await pourPigments(page, me, t, f.unlocks.ingredients)
  await shotOnce(page, 'host-mixer-panel')
  if (poured === 'gone') return
  // What the sim makes of it: paint that won't sell as the item is poured away like paint over.
  if (poured === 'ok' && !(await sellsAsItem(page, me, item))) poured = 'over'
  if (poured !== 'ok' && poured !== 'over') {
    // A canister ran dry: the can waits in the mixer for the cartridge.
    await closePanel(page)
    await refill(page, me, poured)
    return
  }
  if (poured === 'over') {
    say(`host: the paint won't sell as ${item.color}; pouring it away to start again`)
    pouredCans.delete(inSlot(await frame(page), station('mixer').id)?.id)
    await page.keyboard.press('Backspace')
    await sleep(300)
    await page.keyboard.press('Enter')
    await sleep(300)
    return
  }
  const lid = station('lidStation')
  const g = await frame(page)
  const can = inSlot(g, station('mixer').id)
  if (can) pouredCans.add(can.id)
  if (inSlot(g, lid.id)) {
    await closePanel(page)
    return
  }
  await page.keyboard.press('Enter')
  await untilState(page, (g) => heldBy(g, me)?.state === 'mixing', 2000, 'the paint in hand')
  await goWork(page, me, lid)
  // One hold: the can goes down, gets its lid and is hammered shut.
  await holdToSeal(page, 'Lid it', lid)
}

/** A finished can in hand: out to its one-can order's customer once, else into the pickup area. */
async function deliverFinished(page, me, can) {
  const pickup = station('pickupArea')
  const f = await frame(page)
  const it = canFor.get(can.id)
  const order = it && f.orders.find((o) => o.number === it.order && o.status === 'open')
  if (!hostWalkedOut && order?.items.length === 1) {
    hostWalkedOut = true
    if (await walkOutTo(page, me, order.number)) return
  }
  for (const tile of [
    { x: pickup.x, y: pickup.y - 1 },
    { x: pickup.x + 1, y: pickup.y - 1 },
  ]) {
    const reached = await goTo(page, me, tile, 5000).catch(() => false)
    if (!reached) continue
    const hh = await hud(page)
    const want = /aside for customer|bundle in the pickup area|to customer #/
    if (want.test(hh)) {
      await shotOnce(
        page,
        hh.includes('to customer #') ? 'host-give-across' : 'host-set-aside-prompt'
      )
      await act(page, want, 'KeyE')
      return
    }
  }
  // Nobody needs it now (the customer left): throw it away.
  await throwAway(page, me, `finished can not needed; HUD: ${await hud(page)}`)
}

/**
 * The host's can in hand, whatever its stage: an empty can or unmixed base to the base station,
 * a base to a shaker, a mixed base to the mixer, paint to the lid station, a sealed can to a
 * shaker, a finished can out. One with no order item left goes in the bin.
 */
async function handleHeld(page, me, f, can) {
  if (can.state === 'finished') {
    await deliverFinished(page, me, can)
    hostCans += 1
    return
  }
  if (can.state === 'sealed') {
    if (!(await loadShaker(page, me, f))) await sleep(300)
    return
  }
  const lid = station('lidStation')
  const mixer = station('mixer')
  const baseStation = station('baseStation')
  if (can.state === 'mixing') {
    // Paint for an item still to do (taken from the mixer when the panel closed under it): back
    // in the mixer to finish its pigments; any other paint goes in the bin.
    const own = liveItem(f, canFor.get(can.id))
    if (own && !inSlot(f, mixer.id)) {
      await goWork(page, me, mixer)
      await act(page, 'Put in the mixer', 'KeyE')
      await mixerWork(page, me, own, await frame(page))
    } else await throwAway(page, me, 'paint with no order item, or nowhere to go')
    return
  }
  const item = await itemFor(page, f, can)
  if (!item) {
    await throwAway(page, me, `a ${can.state} can with no order item`)
    return
  }
  if (can.state === 'empty' || can.state === 'base') {
    if (can.state === 'base' && baseMayShake(f) && (await loadShaker(page, me, f))) return
    if (inSlot(f, baseStation.id)) {
      await throwAway(page, me, 'the base station is taken')
      return
    }
    await goWork(page, me, baseStation)
    await act(page, 'Put in the base station', 'KeyE')
    await baseWork(page, me, item)
    return
  }
  if (can.state === 'baseMixed') {
    if (inSlot(f, mixer.id)) {
      await throwAway(page, me, 'the mixer is taken')
      return
    }
    await goWork(page, me, mixer)
    await act(page, 'Put in the mixer', 'KeyE')
    // Left unpoured (Esc) while a shaker is free for a base or sealed paint waiting for one: the
    // pigments go in while that shakes.
    const g = await frame(page)
    const waiting = inSlot(g, baseStation.id) || inSlot(g, lid.id)?.state === 'sealed'
    await mixerWork(page, me, item, g, !(waiting && freeShaker(g)))
    return
  }
  await throwAway(page, me, `a ${can.state} can in hand`)
}

async function hostLoop(page) {
  const me = 'p1'
  const mixer = station('mixer'),
    lid = station('lidStation'),
    baseStation = station('baseStation'),
    canSupply = station('canSupply')
  const restSpot = () => {
    const s = shakers().find((st) => st.id === 'shaker-1') ?? shakers()[0]
    return { x: s.x, y: s.y + 2 }
  }
  while (!stop) {
    if (!(await waitWorking(page))) continue
    const f = await frame(page)
    const self = me1(f, me)
    // A supply in hand (a day ended under the trip): take it where it goes.
    if (self.carrying) {
      await deliverSupply(page, me, self.carrying, 'host-carried')
      continue
    }
    // A panel left open (or opened by a press that didn't go as planned): close it.
    if (self.lock) {
      await closePanel(page)
      continue
    }
    // 0. A can in hand, whatever its stage.
    const held = heldBy(f, me)
    if (held) {
      await handleHeld(page, me, f, held)
      continue
    }
    const partnerLock = f.players.find((p) => p.id !== me)?.lock?.stationId
    const onLid = inSlot(f, lid.id)
    const inMixer = inSlot(f, mixer.id)
    const inBase = inSlot(f, baseStation.id)
    // 1. Shaken paint: take it out (delivered next, as the can in hand).
    const shaken = shakers().find((st) => {
      const c = inSlot(f, st.id)
      return c && c.state === 'shaking' && c.done
    })
    if (shaken) {
      await goWork(page, me, shaken, 30000)
      await shotOnce(
        page,
        shaken.id === boughtShaker ? 'host-warehouse-shaker-done' : 'host-shaker-done'
      )
      await act(page, 'Take the can out', 'KeyE')
      continue
    }
    // 2. A can left on the lid station part hammered: hold E to finish it.
    if (onLid && onLid.state !== 'sealed') {
      await goWork(page, me, lid)
      await holdToSeal(page, /Hold to hammer|Put the lid on/, lid)
      continue
    }
    // 3. A base waiting in the base station and a shaker free for its short shake (before sealed
    // paint: it's 3 s, and its pigments go in while the paint shakes).
    if (inBase && partnerLock !== baseStation.id && baseMayShake(f)) {
      await goWork(page, me, baseStation)
      await act(page, /Open the base station|Pick up the can from the base station/, 'KeyE')
      const item = await itemFor(page, f, inBase)
      if (!(await page.$('.base-panel'))) continue
      if (item) await baseWork(page, me, item)
      else {
        await page.keyboard.press('Enter')
        await sleep(250)
      }
      continue
    }
    // 4. A mixed base and the mixer free: take it out (into the mixer next, as the can in hand).
    const baseDone = shakers().find((st) => {
      const c = inSlot(f, st.id)
      return c && c.state === 'baseShaking' && c.done
    })
    if (baseDone && !inMixer) {
      await goWork(page, me, baseDone, 30000)
      await shotOnce(page, 'host-base-shaken')
      await act(page, 'Take the can out', 'KeyE')
      continue
    }
    // 5. A sealed can on the lid station and a shaker free: load it.
    if (onLid?.state === 'sealed' && freeShaker(f)) {
      await goWork(page, me, lid)
      await act(page, 'Take the sealed can', 'KeyE')
      continue
    }
    // 6. A can in the mixer: pour its pigments, or, poured, take it to the lid station once that's
    // free; one with no order item is taken out and binned.
    const poured = inMixer && pouredCans.has(inMixer.id)
    if (inMixer && partnerLock !== mixer.id && !(poured && onLid)) {
      await goWork(page, me, mixer)
      await act(page, /Open the mixer panel|Take the can/, 'KeyE')
      const item = await itemFor(page, f, inMixer)
      if (!(await page.$('.mixer-panel'))) continue
      if (item && (inMixer.state === 'baseMixed' || inMixer.state === 'mixing')) {
        await mixerWork(page, me, item, f)
      } else {
        await page.keyboard.press('Enter')
        await sleep(250)
      }
      continue
    }
    // 7. The base station free and fewer than two bases on the way: start the next item the
    // stock can make, fetching first what it needs up front.
    const bases = f.cans.filter(
      (c) =>
        ['empty', 'base', 'baseShaking', 'baseMixed'].includes(c.state) &&
        !(c.location.kind === 'player' && c.location.playerId !== me)
    ).length
    if (!inBase && bases < 2) {
      let start = null
      let fetch = null
      let stuck = 0
      // Pigments the cans on their way to the mixer will take.
      const reserved = {}
      for (const c of f.cans) {
        const it = canFor.get(c.id)
        const before = ['empty', 'base', 'baseShaking', 'baseMixed', 'mixing'].includes(c.state)
        if (!it || pouredCans.has(c.id) || !before) continue
        const ct = await targetsFor(page, it)
        for (const [ing, oz] of Object.entries(ct?.ounces ?? {})) {
          reserved[ing] = (reserved[ing] ?? 0) + Math.max(0, oz - (c.ounces[ing] ?? 0))
        }
      }
      for (const it of freeItems(f)) {
        const t = await targetsFor(page, it)
        if (
          !t ||
          Object.keys(t.ounces).some((i) => t.ounces[i] && !f.unlocks.ingredients.includes(i))
        ) {
          continue
        }
        const need = missingFor(f, t, f.unlocks.ingredients, reserved)
        if (need.length === 0) {
          start = it
          break
        }
        // Something the guest is already bringing: wait for it.
        if (need.some((p) => f.players.some((pl) => pl.carrying === p))) break
        if (canFetch(f, need) && need.every((p) => !(blockedUntil.get(p) > Date.now()))) {
          fetch = need[0]
          break
        }
        stuck += 1
      }
      if (start) {
        startedItems.add(itemKey(start))
        say(
          `host: making ${start.amount / 100} oz ${start.color} ${start.sheen} for #${start.order} (item ${start.index + 1})`
        )
        await goWork(page, me, canSupply)
        await act(page, 'Take an empty can', 'KeyE')
        const g = await untilState(page, (g) => heldBy(g, me), 2000, 'an empty can in hand')
        canFor.set(heldBy(g, me).id, start)
        continue
      }
      if (fetch) {
        const kind = fetch === 'emptyCans' ? 'cans' : fetch
        if (!(await fetchSupply(page, me, f, fetch, `host-fetch-${kind}`))) {
          blockedUntil.set(fetch, Date.now() + 30000)
        }
        continue
      }
      if (stuck > 0 && (await debugRestock(page))) continue
    }
    // Nothing to do: wait by the shaker, out of the guest's way at the desk (3.7: an idle host
    // left behind the pickup area kept the guest from handing a bundle over).
    await goTo(page, me, restSpot(), 5000).catch(() => false)
    await sleep(150)
  }
}

// ---- Guest: orders and delivery ----------------------------------------------------------

const completed = []
/** Supplies the guest carried to the front (5.10, 8.4). */
const guestRestocks = { emptyCans: 0, resin: 0, powder: 0 }
let multiCanDone = false
/** True once enough customers are served and the days to play are done (at a day's results). */
// Customers also collect bundles and counter cans by themselves (4.4), which the guest loop
// doesn't see, so the target is customers served (lifetime, from the stats) instead of the
// guest's count of orders it completed (4.7 for the mid game; 5.10 for every run).
const finished = () =>
  midgame
    ? servedAtResults >= target && boughtUsedOn > 0 && resultsDay >= boughtUsedOn
    : servedAtResults >= target && resultsDay >= minDays

/**
 * Hands an order's bundle over across the desk: waits behind its pickup slot for the customer to
 * walk up (up to 15 s), then presses Interact. Returns false if they never came.
 */
async function handOverAcrossDesk(page, me, pickup, readyOrder) {
  const n = readyOrder.number
  const want = `Hand customer #${n} their paint`
  say(`guest: waiting behind the desk to hand #${n} their paint`)
  const started = Date.now()
  while (Date.now() - started < 15000) {
    // The day ended under it (lights out took the customer): nothing to hand over (3.7).
    if (!(await frame(page)).orders.some((o) => o.number === n)) return false
    for (const tile of [
      { x: pickup.x, y: pickup.y - 1 },
      { x: pickup.x + 1, y: pickup.y - 1 },
    ]) {
      // The partner may be standing there: try the other tile.
      const reached = await goTo(page, me, tile, 4000).catch(() => false)
      if (!reached) continue
      const h = await hud(page)
      if (!h.includes(want)) continue
      await shotOnce(page, 'guest-hand-over-prompt')
      const before = (await frame(page)).cash
      await act(page, want, 'KeyE')
      await sleep(250)
      await shotOnce(page, 'guest-hand-over-paid')
      const after = await frame(page)
      say(
        `guest: handed #${n} over across the desk: cash ${before} -> ${after.cash}; served ${after.stats.customersServed}, lost ${after.stats.customersLost}`
      )
      completed.push({ order: n, cans: readyOrder.items.length, way: 'desk' })
      if (readyOrder.items.length > 1) multiCanDone = true
      return true
    }
    await sleep(200)
  }
  say(`guest: customer #${n} didn't come to the desk; walking it out`)
  return false
}

/**
 * A front supply the guest tops up while it has nothing to deliver (5.10, 8.4): the can supply,
 * the resin canister, the powder hopper or a mixer canister at its low mark, if the warehouse has
 * some and nobody is already carrying one.
 */
function guestTopUp(f) {
  const carried = (p) => f.players.some((pl) => pl.carrying === p)
  if (f.front.emptyCans <= 2 && f.stock.emptyCans > 0 && !carried('emptyCans')) return 'emptyCans'
  if (f.front.resin <= 400 && f.stock.resin > 0 && !carried('resin')) return 'resin'
  if (f.front.powder <= 4 && f.stock.powder > 0 && !carried('powder')) return 'powder'
  // A mixer canister at its low mark (4 oz, about one can's most of a pigment): a cartridge
  // wastes little, and the host doesn't stop mid-can to fetch it.
  const canisters = f.front.canisters[station('mixer').id] ?? {}
  for (const ing of f.unlocks.ingredients) {
    const left = canisters[ing] ?? 0
    if (left <= 400 && (f.stock.ounces[ing] ?? 0) > left && !carried(ing)) return ing
  }
  return null
}

async function guestLoop(page) {
  const me = 'p2'
  const register = station('register')
  const pickup = station('pickupArea')
  while (!stop) {
    if (!(await waitWorking(page))) continue
    const f = await frame(page)
    // A supply in hand (a day ended under the trip): take it where it goes.
    const carrying = me1(f, me).carrying
    if (carrying) {
      await deliverSupply(page, me, carrying, 'guest-carried')
      continue
    }
    // 1. A complete bundle waiting in the pickup area: deliver it.
    const readyOrder = f.orders.find(
      (o) =>
        o.status === 'open' &&
        o.items.every((i) => i.status === 'ready' || i.status === 'delivered') &&
        o.items.some((i) => i.status === 'ready')
    )
    if (readyOrder) {
      const n = readyOrder.number
      // Across the desk once the customer has walked up to the pickup area.
      const handed = await handOverAcrossDesk(page, me, pickup, readyOrder)
      if (handed) continue
      if (!(await frame(page)).orders.some((o) => o.number === n)) {
        say(`guest: order #${n} is gone (the day ended or they collected it); leaving it`)
        continue
      }
      say(
        `guest: picking up #${n}'s bundle (${readyOrder.items.length} can${readyOrder.items.length > 1 ? 's' : ''})`
      )
      let picked = false
      for (const tile of [
        { x: pickup.x, y: pickup.y - 1 },
        { x: pickup.x + 1, y: pickup.y - 1 },
      ]) {
        await goTo(page, me, tile)
        const h = await hud(page)
        if (h.includes(`Pick up customer #${n}'s bundle`)) {
          if (readyOrder.items.length > 1) await shotOnce(page, 'guest-multi-bundle-prompt')
          await act(page, `Pick up customer #${n}'s bundle`, 'KeyE')
          picked = true
          break
        }
      }
      if (!picked) {
        say('guest: bundle prompt not found:', await hud(page))
        await sleep(300)
        continue
      }
      say('guest carrying:', (await hud(page)).split(' | ').slice(0, 3).join(' | '))
      const customerTile = (g) =>
        g.customers.find((c) => c.orderNumber === n && c.phase === 'waiting')?.tile
      const reached = await goTo(page, me, customerTile, 30000)
      if (!reached) {
        say(`guest: customer #${n} is gone`)
        continue
      }
      const label = readyOrder.items.length > 1 ? 'guest-give-multi' : 'guest-give'
      await shotOnce(page, `${label}-prompt`)
      const before = (await frame(page)).cash
      await act(page, `to customer #${n}`, 'KeyE')
      await sleep(250)
      await shotOnce(page, `${label}-paid`)
      const after = await frame(page)
      say(
        `guest: delivered #${n} (${readyOrder.items.map((i) => `${i.amount / 100} oz ${i.color} ${i.sheen}`).join(', ')}): cash ${before} -> ${after.cash}; served ${after.stats.customersServed}, lost ${after.stats.customersLost}`
      )
      completed.push({ order: n, cans: readyOrder.items.length, way: 'walked out' })
      if (readyOrder.items.length > 1) multiCanDone = true
      continue
    }
    // 2. Take the next order when there's room for it (at most 2 open orders).
    const open = f.orders.filter((o) => o.status === 'open').length
    await goWork(page, me, register)
    const h = await hud(page)
    if (open < 2 && h.includes("Take the customer's order")) {
      await act(page, "Take the customer's order", 'KeyE')
      const got = await untilState(
        page,
        (g) =>
          g.orders.length > f.orders.length ||
          g.orders.some((o) => !f.orders.find((p) => p.number === o.number)),
        3000,
        'order revealed'
      ).catch(() => null)
      const newest = got?.orders.at(-1)
      if (newest) {
        say(
          `guest: took order #${newest.number}: ${newest.items.map((i) => `${i.amount / 100} oz ${i.color} ${i.sheen}`).join(', ')}`
        )
        await shotOnce(
          page,
          newest.items.length > 1 ? 'guest-took-multi-order' : 'guest-took-order'
        )
      }
      continue
    }
    // 3. Nothing to deliver: top up a front supply at its low mark from the warehouse.
    const topUp = guestTopUp(f)
    if (topUp) {
      if (await fetchSupply(page, me, f, topUp, `guest-restock-${topUp}`)) {
        guestRestocks[topUp] = (guestRestocks[topUp] ?? 0) + 1
      }
      continue
    }
    await sleep(200)
  }
}

// ---- Run ---------------------------------------------------------------------------------

const ctx = await browser.createBrowserContext()
const s1 = await newPage(ctx, 'seat1')
await s1.goto(`${base}?seat=1&orders=${ordersParam}${dayLength}${extraParams}`)
await sleep(500)
const s2 = await newPage(ctx, 'seat2')
await s2.goto(`${base}?seat=2&orders=${ordersParam}${dayLength}${extraParams}`)
await s1.waitForSelector('.game-host canvas', { timeout: 30000 })
await s2.waitForSelector('.game-host canvas', { timeout: 30000 })
await s1.waitForFunction(() => window.__hueFrame?.().current.tick > 0, { timeout: 15000 })
await s2.waitForFunction(() => window.__hueFrame?.().current.tick > 0, { timeout: 15000 })
await loadSim(s1)
await loadSim(s2)
LAYOUT = await layoutOf(s1)
await shot(s1, 'start-host')
await shot(s2, 'start-guest')

let failure = null
const watchdog = (async () => {
  while (!stop) {
    if (Date.now() > deadline) {
      failure = new Error('run took too long')
      stop = true
    }
    await sleep(1000)
  }
})()
// A loop cut off mid-action once the run has stopped (the day ended under it) isn't a failure.
const fail = (e) => {
  if (!stop) failure = e
  stop = true
}
await Promise.all([
  resilient(hostLoop, s1).catch(fail),
  resilient(guestLoop, s2).catch(fail),
  dayLoop(s1, s2).catch(fail),
  watchdog,
])
await setKeys(s1, []).catch(() => {})
await setKeys(s2, []).catch(() => {})
if (failure) say('FAILED:', failure.message)
const fh = (await frame(s1)) ?? {}
const fg = (await frame(s2)) ?? {}
await shot(s1, 'end-host')
await shot(s2, 'end-guest')
say('host strip:', await text(s1, '.ticket-strip'))
say(
  'final (host):',
  JSON.stringify({ day: fh.day, cash: fh.cash, stats: fh.stats, stock: fh.stock, front: fh.front })
)
say('final (guest):', JSON.stringify({ cash: fg.cash, stats: fg.stats }))
say(
  'completed orders:',
  JSON.stringify(completed),
  'multi-can:',
  multiCanDone,
  'host cans made:',
  hostCans,
  'guest restocks:',
  JSON.stringify(guestRestocks)
)
if (failure) say('FAILED:', failure.message)
await browser.close()
process.exit(failure || !finished() ? 1 : 0)
