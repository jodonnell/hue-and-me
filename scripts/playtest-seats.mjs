/*
 * Scripted two-tab playtest (subtask 2.10, one interact key since 2.11): seat 1 (host) runs
 * production, seat 2 (guest) takes orders and delivers bundles from the pickup area. Since 2.12
 * the guest hands bundles over across the desk once their customer has walked up to collect
 * them (walking a bundle out only if they don't come), and the host walks the first finished can
 * of a one-can order straight out to its customer instead (for the walk-out tip). Both tabs
 * are driven with real key presses, Interact (E) only besides walking and the panels' keys;
 * positions are read from the dev-only `window.__hueFrame` hook so walking is closed-loop (BFS
 * over the store's tiles, one grid axis at a time), and every press is checked against the HUD
 * prompt. It exits 0 at the results of a day once `targetOrders` customers have been served in
 * all (5.10: counted from the stats, since customers also collect their paint by themselves).
 *
 * Days (3.1): both seats click Ready before opening and at the results, the host clicks "Open
 * the store" / "Next day", and the loops only work while the store is open or after hours.
 * `dayLength` (seconds open, dev-only `&daylen=`) shortens the day; default the full 4 minutes.
 *
 * Unlocks (3.6): customers order any unlocked color and sheen, in stock or not, so the host only
 * starts items the stock can make (a unit of the sheen and every ounce of the recipe) and leaves
 * the rest. Before opening the day loop logs what's new today, and when the shop offers the
 * supplier credit the guest takes it. `PLAYTEST_PARAMS` adds dev URL parameters to both seats,
 * e.g. `&day=3&broke` to start on day 3 with no cash or supplies.
 *
 * Not part of `pnpm test`. Needs:
 * - a dev server (`pnpm dev`, or `pnpm exec vite --port 5310 --bypass-lock` beside one already running);
 * - `puppeteer-core`, installed separately (not a project dependency), e.g. in a scratch folder
 *   with `npm i puppeteer-core` and `NODE_PATH` pointing at its node_modules, or by copying
 *   this script there;
 * - Chrome (`CHROME_PATH`, default the macOS app location).
 *
 * Usage: node scripts/playtest-seats.mjs [baseUrl] [ordersParam] [targetOrders] [dayLength]
 *   e.g. node scripts/playtest-seats.mjs http://localhost:5173/ 1-2 5 120
 * `PLAYTEST_DAYS=N` (3.7) also plays on until day N's results show, logging each day's totals,
 * e.g. `PLAYTEST_DAYS=4 node scripts/playtest-seats.mjs http://localhost:5310/ 1-2 8 40`.
 * Screenshots go to `PLAYTEST_SHOTS` (default ./playtest-shots) as `<PLAYTEST_PREFIX>-*.png`
 * (default 211).
 *
 * Mid game (4.7, `PLAYTEST_MIDGAME=1`): start on a day the warehouse is unlocked, e.g.
 * `PLAYTEST_PARAMS='&day=5&cash=4000'`, and play that day; at its results the host adds the
 * warehouse to the shared cart and the guest a second shaker, both mark ready and the host's
 * "Next day" buys them; before opening the next day the host moves the new shaker onto the
 * warehouse floor in the Arrange tab, and during that day the host loads sealed cans into the
 * bought shaker first (walking through the warehouse door to it). The run finishes at the results of
 * the day a can went into the bought shaker, once `targetOrders` customers have been served in
 * all (counted from the stats: customers also collect paint by themselves since 4.4), e.g.
 * `PLAYTEST_MIDGAME=1 PLAYTEST_PARAMS='&day=5&cash=4000' PLAYTEST_PREFIX=47 \
 *   node scripts/playtest-seats.mjs http://localhost:5310/ 1-2 4 75`.
 *
 * Restocking (5.10): the warehouse is open from day 1 and production draws on the front
 * supplies (6 cans, a few of each sheen, an 8 oz canister per ingredient on each mixer). The host
 * fetches what an item needs from the warehouse first: a case of cans or of a sheen (unloaded at
 * the can or sheen supply) or a cartridge (installed on the mixer); the debug Restock button only
 * matters once the warehouse runs low. The guest, when it has nothing to deliver, carries a case
 * of cans to the front whenever the can supply is at its low mark (`<prefix>-guest-*` shots).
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
// Mid game (4.7): buy the warehouse and a shaker, place it there, and use it.
const midgame = process.env.PLAYTEST_MIDGAME === '1'
/** The bought shaker's station id, once built. */
let boughtShaker = null
/** The day the bought shaker went to work, once a can has been put in it. */
let boughtUsedOn = 0
let shopped = false
let arranged = false
/** Customers served (lifetime) at the last results. */
let servedAtResults = 0
const deadline = Date.now() + Number(process.env.PLAYTEST_MINUTES ?? 9) * 60 * 1000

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
const RECIPE_KEYS = {
  white: 'Digit1',
  yellow: 'Digit2',
  blue: 'Digit3',
  red: 'Digit4',
  black: 'Digit5',
}
const SHEEN_KEYS = {
  matte: 'Digit1',
  semiGloss: 'Digit2',
  eggshell: 'Digit3',
  satin: 'Digit4',
  highGloss: 'Digit5',
}
const SCALE = 1000

async function newPage(ctx, name) {
  const p = await ctx.newPage()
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

/** The state the page draws, trimmed. */
async function frame(page) {
  return page.evaluate(() => {
    const f = window.__hueFrame?.()
    if (!f) return null
    const s = f.current
    return {
      tick: s.tick,
      players: s.players.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        lock: p.mixerLock !== null,
        carrying: p.carrying,
      })),
      // The front supplies (5.10), canisters in ounces by mixer.
      front: {
        emptyCans: s.front.emptyCans,
        sheens: s.front.sheens,
        canisters: Object.fromEntries(
          s.front.canisters.map((c) => [
            c.stationId,
            Object.fromEntries(Object.entries(c.ounces).map(([k, v]) => [k, v / 100])),
          ])
        ),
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
        // Ounces are kept in hundredths (5.4); in ounces here.
        ounces: Object.fromEntries(Object.entries(c.ounces).map(([k, v]) => [k, v / 100])),
        assignment: c.assignment,
        shakeTicks: c.shakeTicks,
      })),
      day: { number: s.day.number, phase: s.day.phase, ticksLeft: s.day.ticksLeft },
      stats: s.stats,
      cash: s.cash,
      stock: {
        ...s.stock,
        ounces: Object.fromEntries(Object.entries(s.stock.ounces).map(([k, v]) => [k, v / 100])),
      },
      creditOwed: s.creditOwed,
      newUnlocks: s.day.newUnlocks,
      unlockedColors: s.unlocks.colors.length,
      unlocks: {
        expansions: s.unlocks.expansions,
        sheens: s.unlocks.sheens,
        ingredients: s.unlocks.ingredients,
      },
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

/** Waits for the HUD to show `want` (string or RegExp), then presses `key`. */
async function act(page, want, key, waitMs = 2500) {
  const started = Date.now()
  let h = ''
  while (Date.now() - started < waitMs) {
    h = await hud(page)
    if (typeof want === 'string' ? h.includes(want) : want.test(h)) {
      await page.keyboard.press(key)
      await sleep(120)
      return true
    }
    await sleep(60)
  }
  await page.screenshot({ path: `${dir}/${prefix}-fail-${page.label}.png` })
  throw new Error(`${page.label}: HUD never showed ${want}; it shows: ${h}`)
}

/** Waits for the HUD to show `want`, then holds E until the lid station's can is sealed. */
async function holdToSeal(page, want, lid) {
  const started = Date.now()
  let h = ''
  while (!(typeof want === 'string' ? h.includes(want) : want.test(h))) {
    if (Date.now() - started > 2500)
      throw new Error(`${page.label}: HUD never showed ${want}: ${h}`)
    await sleep(60)
    h = await hud(page)
  }
  await page.keyboard.down('KeyE')
  await sleep(900)
  await shotOnce(page, 'host-hammering')
  await untilState(page, (g) => inSlot(g, lid.id)?.state === 'sealed', 5000, 'sealed lid')
  await page.keyboard.up('KeyE')
  await sleep(100)
}

async function untilState(page, pred, waitMs, what) {
  const started = Date.now()
  while (Date.now() - started < waitMs) {
    const f = await frame(page)
    if (pred(f)) return f
    await sleep(100)
  }
  throw new Error(`${page.label}: timed out waiting for ${what}`)
}

const station = (type) => LAYOUT.stations.find((s) => s.type === type)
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

const COLORS = {}
/** A full can's ounces (`CONFIG.canSizeOunces`), read with the catalog. */
let canSizeOunces = 0
const canOunces = () => canSizeOunces
/**
 * `Can.shakeTicks` when a can is shaken (`shakeTicks(CONFIG)`, 300 at 15 s and 20 ticks a second),
 * read with the catalog. Every shaker counts its progress in a standard shaker's ticks (an express
 * shaker just adds more a tick), so this one number holds for the bought shakers too.
 */
let shakenTicks = 0

async function loadCatalog(page) {
  // Recipes from the color book entries' aria labels would be fragile; read the code table instead.
  const catalog = await page.evaluate(async () => {
    const mod = await import('/src/sim/config.ts')
    return {
      colors: Object.fromEntries(mod.CONFIG.colors.map((c) => [c.code, c.recipe])),
      canSizeOunces: mod.CONFIG.canSizeOunces,
      shakenTicks: mod.shakeTicks(mod.CONFIG),
    }
  })
  Object.assign(COLORS, catalog.colors)
  canSizeOunces = catalog.canSizeOunces
  shakenTicks = catalog.shakenTicks
}

/** The binned can's item goes back on the to-do list, so the host makes it again. */
function restartMakingItem() {
  if (makingItem) startedItems.delete(makingItem)
  makingItem = null
}

/**
 * True if the stock makes this item now: a unit of its sheen (one the picker has a key for) and
 * every ounce of its recipe (with keys for each ingredient), less what's still being poured.
 */
function canMake(f, item) {
  const recipe = COLORS[item.color]
  if (!recipe || !SHEEN_KEYS[item.sheen]) return false
  // 5.10: up front or in the warehouse (a case or a cartridge away).
  if (!(f.stock.sheens[item.sheen] + f.front.sheens[item.sheen] > 0)) return false
  if (f.stock.emptyCans + f.front.emptyCans <= 0) return false
  const canisters = f.front.canisters[station('mixer').id] ?? {}
  return Object.entries(recipe).every(
    ([ing, oz]) =>
      !oz ||
      (RECIPE_KEYS[ing] &&
        ((canisters[ing] ?? 0) >= oz || Math.min(f.stock.ounces[ing] ?? 0, CANISTER_OZ) >= oz))
  )
}

/** A mixer canister's size and the can supply's low mark (`CONFIG.front`, 5.10). */
const CANISTER_OZ = 8
const LOW_CANS = 2

/**
 * Fetches one case or cartridge from the warehouse (5.10): walks to its shelf, takes it (picking
 * it by number in the shelf's picker: the unlocked sheens or ingredients in order), and carries it
 * to the can supply, the sheen supply or the mixer to unload or install it.
 */
async function fetchSupply(page, me, f, product, shotName) {
  const sheen = SHEEN_KEYS[product] !== undefined
  const cans = product === 'emptyCans'
  const shelf = station(cans ? 'canCases' : sheen ? 'sheenCases' : 'cartridgeRack')
  const to = station(cans ? 'canSupply' : sheen ? 'sheenSupply' : 'mixer')
  const what = cans ? 'a case of cans' : sheen ? `a case of ${product}` : `a ${product} cartridge`
  say(`${page.label}: fetching ${what}`)
  await goTo(page, me, workTile(shelf), 30000)
  const take = cans
    ? 'Take a case of empty cans'
    : sheen
      ? 'Take a case of sheen'
      : 'Take a cartridge'
  await act(page, take, 'KeyE')
  if (!cans) {
    const list = sheen ? f.unlocks.sheens : f.unlocks.ingredients
    await page.waitForSelector('.supply-picker', { timeout: 2000 }).catch(() => {})
    await sleep(150)
    await shotOnce(page, `${shotName}-picker`)
    await page.keyboard.press(`Digit${list.indexOf(product) + 1}`)
    await sleep(200)
  }
  await shotOnce(page, `${shotName}-carrying`)
  await goTo(page, me, workTile(to), 30000)
  await shotOnce(page, `${shotName}-prompt`)
  await act(page, cans || sheen ? 'Unload the case' : 'Install the cartridge', 'KeyE')
  await sleep(150)
  await shotOnce(page, `${shotName}-done`)
}

/**
 * What an item needs fetched before it can be started (5.10), or null: a case of cans when the
 * can supply is empty, a case of its sheen when none is up front, or a cartridge for the first
 * ingredient the mixer's canister hasn't enough of.
 */
function missingFor(f, item) {
  if (f.front.emptyCans <= 0) return 'emptyCans'
  if (!(f.front.sheens[item.sheen] > 0)) return item.sheen
  const canisters = f.front.canisters[station('mixer').id] ?? {}
  for (const [ing, oz] of Object.entries(COLORS[item.color])) {
    if (oz && (canisters[ing] ?? 0) < oz - 0.05) return ing
  }
  return null
}

/**
 * Pours a color at the open mixer panel (5.4: hold to pour): holds each ingredient's canister key
 * until the can in the mixer has (about) the recipe's ounces of it, watching the drawn state.
 */
async function pourRecipe(page, code, mixerId) {
  const recipe = COLORS[code]
  for (const ing of ['white', 'yellow', 'blue', 'red', 'black']) {
    const want = recipe[ing] ?? 0
    if (!want) continue
    await page.keyboard.down(RECIPE_KEYS[ing])
    const until = Date.now() + 8000
    while (Date.now() < until) {
      const can = (await frame(page)).cans.find(
        (c) => c.location.kind === 'slot' && c.location.stationId === mixerId
      )
      if (!can || (can.ounces[ing] ?? 0) >= want - 0.05) break
      await sleep(15)
    }
    await page.keyboard.up(RECIPE_KEYS[ing])
    await sleep(120)
  }
}

// ---- Days ------------------------------------------------------------------------------

/** Clicks the day panel's button with this exact label, if it's there and enabled. */
async function clickButton(page, label) {
  return page.evaluate((want) => {
    const b = [...document.querySelectorAll('.day-panel button')].find(
      (e) => e.textContent.trim() === want && !e.disabled
    )
    b?.click()
    return Boolean(b)
  }, label)
}

/** Clicks the day panel's tab with this label. */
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

/** Clicks the enabled button with this aria-label (a prefix if `prefix`). */
async function clickLabelled(page, label, prefix = false) {
  const clicked = await page.evaluate(
    (want, startsWith) => {
      const b = [...document.querySelectorAll('button')].find((e) => {
        const l = e.getAttribute('aria-label') ?? ''
        return !e.disabled && (startsWith ? l.startsWith(want) : l === want)
      })
      b?.click()
      return Boolean(b)
    },
    label,
    prefix
  )
  if (!clicked) throw new Error(`${page.label}: no enabled button "${label}"`)
  await sleep(250)
}

/**
 * Mid game (4.7), once per step: at the results of a day the warehouse is unlocked on, the host
 * adds the warehouse to the shared cart and the guest a shaker (the host's "Next day" buys both);
 * before opening the next day the host moves the bought shaker onto the warehouse floor.
 */
async function midgameStep(host, guest, f) {
  // The debug restock only refills the starting supplies: the guest buys the later sheens and
  // ingredients (up to 8 units of each sheen, 24 oz of each ingredient) in the shared cart.
  let added = 0
  for (const sheen of f.unlocks.sheens) {
    const name = { eggshell: 'Eggshell', satin: 'Satin', highGloss: 'High-Gloss' }[sheen]
    if (!name) continue
    if (!added) await clickTab(guest, 'Sheens')
    for (let n = f.stock.sheens[sheen] ?? 0; n < 8; n++) {
      if (
        !(await clickLabelled(guest, `Add ${name}`).then(
          () => true,
          () => false
        ))
      )
        break
      added += 1
    }
  }
  for (const ing of f.unlocks.ingredients) {
    const name = { red: 'Red', black: 'Black' }[ing]
    if (!name) continue
    await clickTab(guest, 'Ingredients')
    for (let oz = f.stock.ounces[ing] ?? 0; oz < 24; oz += 8) {
      // Ingredient rows are labelled with their package ("Red, 8 oz").
      if (
        !(await clickLabelled(guest, `Add ${name},`, true).then(
          () => true,
          () => false
        ))
      )
        break
      added += 1
    }
  }
  if (added) say(`guest: added ${added} packages of later supplies to the cart`)
  if (f.day.phase === 'results' && !shopped && f.unlocks.expansions.includes('warehouse')) {
    shopped = true
    await clickTab(host, 'Expansion')
    await clickLabelled(host, 'Add Warehouse')
    await shot(host, 'host-cart-warehouse')
    await clickTab(guest, 'Equipment')
    await clickLabelled(guest, 'Add Shaker')
    await sleep(300)
    await shot(guest, 'guest-cart-shaker')
    const cart = await text(host, '.shop-cart')
    say(`shop: host added the warehouse, guest a shaker; cart: ${cart}`)
    await clickTab(host, 'Results').catch(() => {})
  }
  if (f.day.phase === 'beforeOpening' && shopped && !arranged) {
    arranged = true
    const layout = await layoutOf(host)
    const bought = layout.stations.find((s) => s.type === 'shaker' && s.id !== 'shaker-1')
    // The store's east wall is the column of the warehouse's doorway (the first one built; later
    // expansions' doorways are further out); the warehouse floor is east of it.
    const doors = layout.tiles.flatMap((t, i) => (t.area === 'doorway' ? [i % layout.width] : []))
    const wall = Math.min(...doors)
    if (!bought || !doors.length) throw new Error('the warehouse and shaker were not built')
    boughtShaker = bought.id
    say(`built: ${bought.id} at (${bought.x}, ${bought.y}) facing ${bought.facing}; warehouse open`)
    await clickTab(host, 'Arrange')
    await clickLabelled(host, 'Choose Shaker', true)
    // The first tile on the warehouse floor (east of the store's wall) where it fits.
    const spot = await host.evaluate((wall) => {
      const tiles = [...document.querySelectorAll('.arrange-tile')]
        .map((e) => {
          const m = /column (\d+), row (\d+): fits$/.exec(e.getAttribute('aria-label') ?? '')
          return m
            ? { label: e.getAttribute('aria-label'), x: Number(m[1]), y: Number(m[2]) }
            : null
        })
        .filter((t) => t && t.x > wall)
      return tiles[0] ?? null
    }, wall)
    if (!spot) throw new Error('no place for the shaker in the warehouse')
    await shot(host, 'host-arrange-choose')
    await clickLabelled(host, spot.label)
    await sleep(300)
    await shot(host, 'host-arrange-moved')
    const moved = (await layoutOf(host)).stations.find((s) => s.id === boughtShaker)
    say(`host moved ${boughtShaker} to (${moved.x}, ${moved.y}) facing ${moved.facing}`)
    if (moved.x <= wall) throw new Error('the shaker did not move into the warehouse')
    LAYOUT = await layoutOf(host)
  }
}

/**
 * Before opening and at the results: both seats mark ready, then the host confirms. Runs beside
 * the work loops for the whole playtest, screenshotting each phase once per day.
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
          // Stuck (no paint can be made, no cash for supplies): take the supplier credit.
          if (await clickButton(guest, 'Take supplier credit')) {
            say('guest: took the supplier credit')
            await shotOnce(guest, `day${f.day.number}-credit`)
            await sleep(400)
          }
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
      await page.keyboard.up('KeyE').catch(() => {})
    }
  }
}

// ---- Host: production -------------------------------------------------------------------

let stop = false
const startedItems = new Set()
/** The item (`order/index`) the host's can in hands or in the mixer is for, if any. */
let makingItem = null
let hostCans = 0
let hostWalkedOut = false

/** The open one-can order a finished can is exactly right for, if any. */
function oneCanOrderFor(f, can) {
  return f.orders.find(
    (o) =>
      o.status === 'open' &&
      o.items.length === 1 &&
      o.items[0].status !== 'delivered' &&
      o.items[0].sheen === can.sheen &&
      ['white', 'yellow', 'blue', 'red', 'black'].every(
        (i) => Math.abs((COLORS[o.items[0].color]?.[i] ?? 0) - can.ounces[i]) <= 0.75
      )
  )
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
async function throwAway(page, me) {
  await goTo(page, me, workTile(station('disposalBin')))
  await act(page, 'Throw the can away', 'KeyE')
  await act(page, 'Press again to confirm', 'KeyE')
}

async function hostLoop(page) {
  const me = 'p1'
  const mixer = station('mixer'),
    lid = station('lidStation'),
    shaker = station('shaker')
  const canSupply = station('canSupply'),
    sheenSupply = station('sheenSupply')
  const pickup = station('pickupArea')
  /** Every shaker, the bought one first (4.7: the host uses it whenever it's free). */
  const shakers = () =>
    LAYOUT.stations
      .filter((st) => st.type === 'shaker')
      .sort((a, b) => (b.id === boughtShaker) - (a.id === boughtShaker))
  while (!stop) {
    if (!(await waitWorking(page))) continue
    const f = await frame(page)
    // A shaker with no can in it (the bought one first), and one whose can is shaken.
    const freeShaker = shakers().find((st) => !inSlot(f, st.id))
    const shaken = shakers().find((st) => {
      const c = inSlot(f, st.id)
      return c && c.state === 'shaking' && c.shakeTicks >= shakenTicks
    })
    const onLid = inSlot(f, lid.id)
    const inMixer = inSlot(f, mixer.id)
    if (
      f.stock.emptyCans < 2 ||
      f.stock.ounces.white < 8 ||
      f.stock.ounces.yellow < 8 ||
      f.stock.ounces.blue < 8 ||
      // (Only the starting sheens: the debug button doesn't bring later ones.)
      f.stock.sheens.matte < 1 ||
      f.stock.sheens.semiGloss < 1
    ) {
      // 5.10: the debug button refills the warehouse (and the front); fetching is the job.
      say('host: restocking the warehouse (debug button)')
      const [b] = await page.$$('xpath/.//button[contains(., "Restock")]')
      await b?.click()
      await sleep(200)
      continue
    }
    // 0. Left over from a day that ended mid-job (3.7): a can still in hands goes in the
    // shaker if it's sealed and the shaker is free, else in the bin; a can left in the mixer
    // with room (its panel closed at lights out) is taken out with the panel's button and binned.
    const held = f.cans.find((c) => c.location.kind === 'player' && c.location.playerId === me)
    if (held) {
      say(`host: still holding a ${held.state} can from before`)
      if (held.state === 'sealed' && freeShaker) {
        await goTo(page, me, workTile(freeShaker))
        await act(page, 'Put in the shaker', 'KeyE')
      } else {
        await throwAway(page, me)
        restartMakingItem()
      }
      continue
    }
    const poured = inMixer ? Object.values(inMixer.ounces).reduce((a, b) => a + b, 0) : 0
    if (inMixer && poured < canOunces() - 0.75 && !f.players.some((p) => p.lock)) {
      say('host: clearing a can left in the mixer')
      await goTo(page, me, workTile(mixer))
      await act(page, 'Open the mixer panel', 'KeyE')
      await page.waitForSelector('.mixer-panel', { timeout: 3000 })
      const [take] = await page.$$('xpath/.//button[contains(., "Take the can")]')
      await take?.click()
      await sleep(200)
      await throwAway(page, me)
      restartMakingItem()
      continue
    }
    // 1. A shaken can: take it out and set it aside in the pickup area (or, if its customer is
    // already at the desk collecting the rest of their order, hand it straight over).
    if (shaken) {
      await goTo(page, me, workTile(shaken))
      await shotOnce(
        page,
        shaken.id === boughtShaker ? 'host-warehouse-shaker-done' : 'host-shaker-done'
      )
      await act(page, 'Take the can out', 'KeyE')
      // Once per run: walk a one-can order's paint straight out to its customer.
      const held = (await frame(page)).cans.find(
        (c) => c.location.kind === 'player' && c.location.playerId === me
      )
      const walkFor = !hostWalkedOut && held ? oneCanOrderFor(await frame(page), held) : undefined
      if (walkFor) {
        hostWalkedOut = true
        if (await walkOutTo(page, me, walkFor.number)) {
          hostCans += 1
          continue
        }
      }
      let ok = false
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
          ok = true
          break
        }
      }
      if (!ok) {
        // Nobody needs it now (customer left): throw it away.
        say('host: finished can not needed; throwing it away. HUD:', await hud(page))
        await throwAway(page, me)
      }
      hostCans += 1
      continue
    }
    // 2. A sealed can on the lid station and the shaker free: load it.
    if (onLid?.state === 'sealed' && freeShaker) {
      await goTo(page, me, workTile(lid))
      await act(page, 'Take the sealed can', 'KeyE')
      await goTo(page, me, workTile(freeShaker))
      await act(page, 'Put in the shaker', 'KeyE')
      await sleep(400)
      if (freeShaker.id === boughtShaker) {
        const g = await frame(page)
        if (inSlot(g, freeShaker.id) && !boughtUsedOn) {
          boughtUsedOn = g.day.number
          say(
            `host: put a can in the bought shaker ${freeShaker.id} in the warehouse (day ${g.day.number})`
          )
        }
        await shotOnce(page, 'host-warehouse-shaking')
      } else await shotOnce(page, 'host-shaking')
      continue
    }
    // 3. A can left on the lid station part hammered: hold E to finish it.
    if (onLid && onLid.state !== 'sealed') {
      await goTo(page, me, workTile(lid))
      await holdToSeal(page, /Hold to hammer|Put the lid on/, lid)
      continue
    }
    // 4. A full can in the mixer and the lid station free: move it over.
    const full =
      inMixer && Object.values(inMixer.ounces).reduce((a, b) => a + b, 0) >= canOunces() - 0.75
    if (full && !onLid && !f.players.some((p) => p.lock)) {
      await goTo(page, me, workTile(mixer))
      // 5.4: a can with room left reopens the panel (only a brim-full one is picked up), so
      // take it with the panel's button. (5.6: this used to wait for a "Take the can" prompt.)
      await act(page, /Open the mixer panel|Take the can/, 'KeyE')
      const panel = await page.waitForSelector('.mixer-panel', { timeout: 1500 }).catch(() => null)
      if (panel) {
        const [take] = await page.$$('xpath/.//button[contains(., "Take the can")]')
        await take?.click()
        await sleep(200)
      }
      await goTo(page, me, workTile(lid))
      // One hold: the can goes down, gets its lid and is hammered shut.
      await holdToSeal(page, 'Lid it', lid)
      continue
    }
    // 5. An order item no can is on yet: start one.
    const item = f.orders.flatMap((o) =>
      o.items
        .map((it, i) => ({ ...it, order: o.number, index: i }))
        .filter((it) => it.status === 'toDo' && !startedItems.has(`${it.order}/${it.index}`))
        // Orders for paint the stock can't make (out of stock) are left for later.
        .filter((it) => canMake(f, it))
    )[0]
    // 5.10: first fetch from the warehouse what the item needs up front.
    const missing = item && !inMixer ? missingFor(f, item) : null
    if (missing) {
      const kind = missing === 'emptyCans' ? 'cans' : SHEEN_KEYS[missing] ? 'sheen' : 'cartridge'
      await fetchSupply(page, me, f, missing, `host-fetch-${kind}`)
      continue
    }
    if (item && !inMixer) {
      startedItems.add(`${item.order}/${item.index}`)
      makingItem = `${item.order}/${item.index}`
      say(`host: making ${item.color} ${item.sheen} for #${item.order} (item ${item.index + 1})`)
      await goTo(page, me, workTile(canSupply))
      await act(page, 'Take an empty can', 'KeyE')
      await goTo(page, me, workTile(sheenSupply))
      await act(page, 'Choose a sheen', 'KeyE')
      await sleep(150)
      await shotOnce(page, 'host-sheen-picker')
      await page.keyboard.press(SHEEN_KEYS[item.sheen])
      await sleep(150)
      await goTo(page, me, workTile(mixer))
      // One press puts the can in and opens the panel.
      await act(page, 'Put in the mixer', 'KeyE')
      await page.waitForSelector('.mixer-panel', { timeout: 3000 }).catch(() => {})
      await pourRecipe(page, item.color, mixer.id)
      await shotOnce(page, 'host-mixer-panel')
      // Leave it in the mixer (Esc): step 4 takes it to the lid station when that's free.
      await page.keyboard.press('Escape')
      await sleep(250)
      continue
    }
    // Nothing to do: wait by the shaker, out of the guest's way at the desk (3.7: an idle host
    // left behind the pickup area kept the guest from handing a bundle over).
    await goTo(page, me, { x: shaker.x, y: shaker.y + 2 }, 5000).catch(() => false)
    await sleep(150)
  }
}

// ---- Guest: orders and delivery ----------------------------------------------------------

const completed = []
/** Cases of cans the guest carried to the front (5.10). */
let guestRestocks = 0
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
      if (finished()) stop = true
      return true
    }
    await sleep(200)
  }
  say(`guest: customer #${n} didn't come to the desk; walking it out`)
  return false
}

async function guestLoop(page) {
  const me = 'p2'
  const register = station('register')
  const pickup = station('pickupArea')
  while (!stop) {
    if (!(await waitWorking(page))) continue
    const f = await frame(page)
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
        say(`guest: order #${n} is gone (the day ended); leaving its paint`)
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
        `guest: delivered #${n} (${readyOrder.items.map((i) => `${i.color} ${i.sheen}`).join(', ')}): cash ${before} -> ${after.cash}; served ${after.stats.customersServed}, lost ${after.stats.customersLost}`
      )
      completed.push({ order: n, cans: readyOrder.items.length, way: 'walked out' })
      if (readyOrder.items.length > 1) multiCanDone = true
      if (finished()) stop = true
      continue
    }
    // 2. Take the next order when there's room for it (at most 2 open orders).
    const open = f.orders.filter((o) => o.status === 'open').length
    await goTo(page, me, workTile(register))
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
          `guest: took order #${newest.number}: ${newest.items.map((i) => `${i.color} ${i.sheen}`).join(', ')}`
        )
        await shotOnce(
          page,
          newest.items.length > 1 ? 'guest-took-multi-order' : 'guest-took-order'
        )
      }
      continue
    }
    // 2. 5.10: nothing to deliver and the can supply at its low mark: carry a case of cans to
    // the front from the warehouse (unless the host already has one in hand).
    if (
      f.front.emptyCans <= LOW_CANS &&
      f.stock.emptyCans > 0 &&
      !f.players.some((p) => p.carrying === 'emptyCans')
    ) {
      await fetchSupply(page, me, f, 'emptyCans', 'guest-restock')
      guestRestocks += 1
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
LAYOUT = await layoutOf(s1)
await loadCatalog(s1)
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
  JSON.stringify({ day: fh.day, cash: fh.cash, stats: fh.stats, stock: fh.stock })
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
  guestRestocks
)
if (failure) say('FAILED:', failure.message)
await browser.close()
process.exit(failure || !finished() ? 1 : 0)
