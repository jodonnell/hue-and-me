/*
 * Speed test for the 3D store (graphics plan, 0.2): draws one fixed, busy store and says how long
 * its frames take, so a change to the drawing can be compared with what was there before. The store
 * has every expansion and shelf, twelve extra machines, a can in every place for one and 24
 * customers, with both players walking about. It's built and run by the game's own rules from a
 * fixed seed, in an empty page served next to the game, so every run draws the same frames.
 *
 * Not part of `pnpm test`. Needs:
 * - a dev server (`pnpm dev`, or `pnpm exec vite --port 5310 --bypass-lock` beside one already
 *   running): the page loads the game's source files from it;
 * - `puppeteer-core`, installed separately (not a project dependency), e.g. in a scratch folder
 *   with `npm i puppeteer-core` and copying this script there;
 * - Chrome (`CHROME_PATH`, default the macOS app location), drawing on a real graphics card.
 *
 * Usage: node scripts/perf-store.mjs [baseUrl] [runs]
 *   e.g. node scripts/perf-store.mjs http://localhost:5310/ 8
 * `PERF_ONLY=2x` (or `midday`, `quality 0`, ...) runs only the cases whose name has that in it;
 * `PERF_SHOTS=folder` (it must exist) saves a screenshot of each case. The same code gives one of
 * two pictures, alike but for soft edges of shadows and reflections: those are drawn in turns
 * (`store3d.ts`), and how long loading took decides whose turn it is. Compare pictures with the same
 * number of `draws`: any difference between those comes from the change.
 *
 * `PERF_WEATHER=storm` sets the weather outside (`clear` unless given); the `before` side of
 * `PERF_AGAINST` stays clear, so the same server given twice shows what a weather costs.
 *
 * `PERF_AGAINST=url` measures a second dev server in turn with the first (its rows end in `before`):
 * **the fair way to judge a change**, with the code as it was in another worktree, since how busy the
 * computer is sways figures from different times more than most changes do.
 *
 * First table: each case's frames drawn one after another, not waiting for the screen. A screen
 * shows a frame every 16.7 ms however little work it was, so times between frames hide the cost
 * until it's too late; these don't. The cases take turns, `runs` times over, drawing the same frames.
 * Figures are the middle run's, with the lowest and highest in brackets; a difference that's small
 * next to those is noise.
 * - `card`: the graphics card's own work per frame. **Compare this one.** On a Mac it's what the
 *   system charged to this Chrome, so another program drawing at the same time sways it by a tenth
 *   or two, not severalfold. (Elsewhere it's a WebGL timer's, which counts the others in full.)
 * - `script`: the game's own JavaScript per frame, up to handing the drawing over.
 * - `frame`, `95%`, `slowest`: start to finish, the card's work included: the middle, 95th percentile
 *   and slowest frame. They grow with whatever else the computer is doing.
 * - `draws`, `triangles`: how much one frame asks for, the same on any computer, busy or not.
 *
 * Second table: the same store left to run on the screen's clock with the automatic quality, as in
 * the game: the times between frames, and the quality steps it went through.
 */
import { execSync } from 'node:child_process'
import process from 'node:process'
import puppeteer from 'puppeteer-core'

const base = new URL(process.argv[2] ?? 'http://localhost:5173/').href
const runs = Number(process.argv[3] ?? 8)
const only = process.env.PERF_ONLY ?? ''
const shots = process.env.PERF_SHOTS
const weather = process.env.PERF_WEATHER ?? 'clear'
const against = process.env.PERF_AGAINST && new URL(process.env.PERF_AGAINST).href

const VIEW = { width: 1440, height: 900 }
/** Steps of `QUALITY_STEPS` per pixel ratio (at 1x the first three are the same picture). */
const QUALITIES = { 1: [0, 3, 4], 2: [0, 2, 4] }
const TIMES = ['midday', 'closing']
/** Frames measured per run. */
const FRAMES = 60
/** Seconds watched per case with the automatic quality. */
const WATCH_SECONDS = 30
/** Above this share of the card taken by other programs, the times are marked as doubtful. */
const BUSY_PERCENT = 15

/**
 * Runs in the page before anything else: puts its animation frames in the script's hands, and notes
 * its WebGL contexts.
 */
function takeOver() {
  const perf = { contexts: [], clock: 0, driven: false, onFrame: null }
  window.perf = perf
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const context = getContext.call(this, kind, ...rest)
    if (kind === 'webgl2' && context && !perf.contexts.includes(context)) {
      perf.contexts.push(context)
    }
    return context
  }
  const onScreen = window.requestAnimationFrame.bind(window)
  let waiting = new Map()
  let id = 0
  window.requestAnimationFrame = (callback) => {
    waiting.set(++id, callback)
    return id
  }
  window.cancelAnimationFrame = (which) => waiting.delete(which)
  const run = () => {
    const due = waiting
    waiting = new Map()
    for (const callback of due.values()) callback(perf.clock)
  }
  perf.nextFrame = () => {
    perf.clock += 1000 / 60
    run()
  }
  const loop = (now) => {
    if (!perf.driven) {
      perf.clock = Math.max(perf.clock, now)
      run()
      perf.onFrame?.(now)
    }
    onScreen(loop)
  }
  onScreen(loop)
}

/** Runs in the page: builds the busy store and opens the game's view on it. */
async function openStore(weather) {
  const sim = await import('/src/sim/index.ts')
  const { mountGameView } = await import('/src/render/index.ts')
  const { perf } = window
  const config = { ...sim.CONFIG, debug: { ...sim.CONFIG.debug, stressCustomers: 24 } }
  const openTicks = sim.openTicks(config)

  const game = sim.createGame(7, config)
  const shelves = config.storage.shelves.map(({ id }) => ({
    id,
    slots: config.storage.upgradedSlots,
  }))
  const { layout } = sim.withMachines(
    sim.withShelves(sim.withExpansions(game.layout, config.expansions.length), shelves),
    [
      ...['advancedMixer', 'autoLidHammer', 'expressShaker', 'dualShaker', 'dualShaker', 'mixer'],
      ...['lidStation', 'shaker', 'worktable', 'supplyRack', 'supplyRack', 'worktable'],
    ]
  )
  let state = { ...game, layout, day: { ...game.day, phase: 'open', ticksLeft: openTicks } }

  // The players walk round in squares, one opposite the other.
  const inputs = (tick) => {
    const side = Math.floor(tick / 18)
    const along = (turn) => ({
      moveX: [1, 0, -1, 0][(side + turn) % 4],
      moveY: [0, 1, 0, -1][(side + turn) % 4],
    })
    return { p1: along(0), p2: along(2) }
  }
  let tick = 0
  const next = () => (state = sim.tick(state, inputs(tick++), config))
  // Long enough for the customers to have come in.
  while (tick < 1600) next()

  // A can in every place for one, and in the players' hands.
  const paints = ['white', 'yellow', 'blue', 'red', 'black']
  const none = Object.fromEntries(paints.map((paint) => [paint, 0]))
  const sheens = ['matte', 'satin', 'gloss']
  const working = {
    baseStation: 'base',
    mixer: 'mixing',
    lidStation: 'looseLid',
    shaker: 'shaking',
  }
  const places = [
    ...layout.stations.flatMap((station) =>
      Array.from({ length: station.slots }, (_, slot) => ({
        state: working[station.type] ?? (slot % 4 === 3 ? 'mixing' : 'finished'),
        location: { kind: 'slot', stationId: station.id, slot },
      }))
    ),
    ...state.players.map(({ id }) => ({
      state: 'mixing',
      location: { kind: 'player', playerId: id },
    })),
  ]
  const cans = places.map((place, i) => ({
    ...place,
    id: `can-${i + 1}`,
    assignment: null,
    sheen: place.state === 'base' ? null : sheens[i % sheens.length],
    ounces: place.state === 'base' ? none : { ...none, [paints[i % paints.length]]: 400 },
    water: 200,
    resin: 200,
    scoops: 1,
    hammerTicks: 0,
    shakeTicks: 40,
    cost: 3,
  }))

  // What's drawn: the next few seconds over and over, with the clock stopped.
  const story = Array.from({ length: 120 }, () => ({ ...next(), cans }))
  const at = (ticksLeft) => story.map((s) => ({ ...s, day: { ...s.day, ticksLeft } }))
  const stories = {
    midday: at(Math.round(openTicks / 2)),
    closing: at(Math.round(openTicks / 50)),
  }
  perf.shown = { time: 'midday', quality: 0, still: false }
  let start = 0
  perf.restart = () => (start = perf.clock)
  const getFrame = () => {
    const now = Math.max(0, perf.clock - start) / (1000 / config.tickRate)
    const states = stories[perf.shown.time]
    const i = Math.floor(now) % (states.length - 1)
    return { previous: states[i], current: states[i + 1], alpha: now % 1 }
  }

  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;inset:0;overflow:hidden'
  document.body.append(host)
  await mountGameView(host, {
    config,
    weather,
    source: { getFrame },
    quality: () => perf.shown.quality,
    reducedMotion: () => perf.shown.still,
  }).ready
  // The store's canvas is the one that says its quality, once it has drawn.
  perf.contexts = perf.contexts.filter((c) => c.canvas.isConnected)
  for (let i = 0; i < 200 && !perf.store; i++) {
    perf.store = perf.contexts.find((c) => 'quality' in c.canvas.dataset)
    if (!perf.store) await new Promise((done) => setTimeout(done, 50))
  }
  if (!perf.store) throw new Error('The 3D store did not start')
  const name = perf.store.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL
  return {
    card: name ? perf.store.getParameter(name) : 'unknown',
    stations: layout.stations.length,
    cans: cans.length,
    customers: state.customers.length,
  }
}

/**
 * Runs in the page: gets a case ready to measure, its light and its sizes settled. It starts at
 * `clock`, so whatever moves by the time (leaves, dust) is in the same place whenever it's run.
 */
async function settle({ time, quality, clock }) {
  const { perf } = window
  perf.clock = clock
  Object.assign(perf.shown, { time, quality, still: true })
  perf.driven = true
  perf.finish = () => {
    // Reading a pixel waits until the card has drawn it.
    const pixel = new Uint8Array(4)
    for (const c of perf.contexts) c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, pixel)
  }
  perf.breathe = () =>
    new Promise((done) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = done
      port2.postMessage(0)
    })
  for (let i = 0; i < 12; i++) {
    if (i === 6) perf.shown.still = false
    perf.nextFrame()
    perf.finish()
    await perf.breathe()
  }
  perf.restart()
}

/** Runs in the page: how many draws one frame takes, and of how many triangles. */
function countDraws() {
  const { perf } = window
  let [draws, corners] = [0, 0]
  const note = (gl, count, copies = 1) => {
    draws++
    if (gl === perf.store) corners += count * copies
  }
  // (Put over the context's own methods for this frame only.)
  const counted = {
    drawArrays: (gl, a) => note(gl, a[2]),
    drawElements: (gl, a) => note(gl, a[1]),
    drawArraysInstanced: (gl, a) => note(gl, a[2], a[3]),
    drawElementsInstanced: (gl, a) => note(gl, a[1], a[4]),
  }
  for (const gl of perf.contexts) {
    for (const [name, count] of Object.entries(counted)) {
      const real = gl[name]
      gl[name] = (...args) => {
        count(gl, args)
        return real.apply(gl, args)
      }
    }
  }
  perf.nextFrame()
  for (const gl of perf.contexts) for (const name of Object.keys(counted)) delete gl[name]
  return { draws, triangles: Math.round(corners / 3) }
}

/** Runs in the page: draws `frames` frames one after another, each to the end. */
async function drawFrames({ frames, timed }) {
  const { perf } = window
  const gl = perf.store
  const timer = timed ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null
  const script = []
  const whole = []
  const queries = []
  for (let i = 0; i < frames; i++) {
    const query = timer && gl.createQuery()
    const start = performance.now()
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    perf.nextFrame()
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT)
    script.push(performance.now() - start)
    perf.finish()
    whole.push(performance.now() - start)
    if (query) queries.push(query)
    await perf.breathe()
  }
  const card = []
  for (const query of queries) {
    while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      await new Promise((done) => setTimeout(done, 5))
    }
    card.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
    gl.deleteQuery(query)
  }
  return { script, whole, card }
}

/** Runs in the page: the time between frames, and the quality, left to itself for a while. */
function watchFrames({ time, seconds }) {
  const { perf } = window
  Object.assign(perf.shown, { time, quality: null, still: false })
  perf.driven = false
  return new Promise((done) => {
    const gaps = []
    const steps = []
    let first = null
    let last = null
    perf.onFrame = (now) => {
      first ??= now
      if (last !== null) gaps.push(now - last)
      last = now
      const step = Number(perf.store.canvas.dataset.quality)
      if (steps.at(-1)?.step !== step) steps.push({ step, at: (now - first) / 1000 })
      if (now - first < seconds * 1000) return
      perf.onFrame = null
      done({ gaps, steps })
    }
  })
}

/** The card time each program has used since it started, in ms, by process id (macOS only). */
function cardTimes() {
  if (process.platform !== 'darwin') return null
  const list = execSync('ioreg -r -c AGXDeviceUserClient -l -w 0', { maxBuffer: 2 ** 28 })
  const times = new Map()
  for (const client of list.toString().split('+-o ')) {
    const pid = Number(/"IOUserClientCreator" = "pid (\d+)/.exec(client)?.[1])
    for (const [, ns] of client.matchAll(/"accumulatedGPUTime"=(\d+)/g)) {
      times.set(pid, (times.get(pid) ?? 0) + Number(ns) / 1e6)
    }
  }
  return times.size > 0 ? times : null
}

/** What `pid` used between two `cardTimes`, and what all the others did. */
function cardUse(before, after, pid) {
  let [own, others] = [0, 0]
  for (const [id, ms] of after) {
    const used = Math.max(0, ms - (before.get(id) ?? 0))
    if (id === pid) own += used
    else others += used
  }
  return { own, others }
}

const quantile = (list, q) => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]
}
const median = (list) => quantile(list, 0.5)
const ms = (x) => x.toFixed(1)
/** The middle run's time, and the lowest and highest. */
const spread = (list) => `${ms(median(list))} (${ms(Math.min(...list))}-${ms(Math.max(...list))})`
const WIDTHS = [32, 18, 18, 16, 10, 10, 8, 12]
const row = (cells) =>
  console.log(
    cells
      .map((cell, i) => cell.padEnd(WIDTHS[i]))
      .join('')
      .trimEnd()
  )

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: [
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})

let failed = false
/** The busy store in a page of its own. */
async function open(ratio, server = base, sky = weather) {
  const page = await browser.newPage()
  page.on('pageerror', (error) => {
    failed = true
    console.log('pageerror', error.message)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console error', message.text())
  })
  await page.setViewport({ ...VIEW, deviceScaleFactor: ratio })
  const address = `${server}perf-store.html`
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    if (request.url() !== address) return void request.continue()
    const body = '<!doctype html><link rel="icon" href="data:," /><body></body>'
    void request.respond({ contentType: 'text/html', body })
  })
  await page.evaluateOnNewDocument(takeOver)
  await page.goto(address)
  const store = await page.evaluate(openStore, sky)
  if (/swiftshader|llvmpipe|software/i.test(store.card)) {
    throw new Error(`Chrome is drawing without a graphics card (${store.card})`)
  }
  return { page, store }
}

try {
  const cdp = await browser.target().createCDPSession()
  const gpuProcess = async () =>
    (await cdp.send('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'GPU')?.id
  let cardMs = 0
  let othersMs = 0
  let announced = false

  const servers = [{ address: base, label: '' }]
  if (against) servers.push({ address: against, label: ' before' })
  row(['flat out (ms)', 'card', 'script', 'frame', '95%', 'slowest', 'draws', 'triangles'])
  for (const ratio of [1, 2]) {
    const cases = TIMES.flatMap((time) =>
      QUALITIES[ratio].map((quality) => ({
        name: `${ratio}x ${time} quality ${quality}`,
        time,
        quality,
        sides: servers.map(({ label }) => ({ label, results: [], counts: null })),
      }))
    ).filter(({ name }) => name.includes(only))
    if (cases.length === 0) continue
    const opened = []
    for (const { address, label } of servers) {
      opened.push(await open(ratio, address, label ? 'clear' : weather))
    }
    if (!announced) {
      announced = true
      const { card, stations, cans, customers } = opened[0].store
      console.log(`(${card}; ${stations} stations, ${cans} cans, ${customers} customers)`)
    }
    const pid = await gpuProcess()
    if (!pid) throw new Error('Chrome has no graphics process')
    let clock = 0
    for (let run = 0; run < runs; run++) {
      for (const { name, time, quality, sides } of cases) {
        clock += 1e6
        // Each server goes first every other run.
        const order = sides.map((side, i) => ({ side, page: opened[i].page }))
        if (run % 2 === 1) order.reverse()
        for (const { side, page } of order) {
          await page.bringToFront()
          await page.evaluate(settle, { time, quality, clock })
          if (run === 0) {
            if (shots) await page.screenshot({ path: `${shots}/${name}${side.label}.png` })
            side.counts = await page.evaluate(countDraws)
          }
          const before = cardTimes()
          const from = performance.now()
          const drawn = await page.evaluate(drawFrames, { frames: FRAMES, timed: !before })
          const after = before && cardTimes()
          const use = after && cardUse(before, after, pid)
          if (use) {
            cardMs += performance.now() - from
            othersMs += use.others
          }
          const card = use ? use.own / FRAMES : drawn.card.length > 0 ? median(drawn.card) : NaN
          side.results.push({ ...drawn, card })
        }
      }
    }
    for (const { name, sides } of cases) {
      for (const { label, results, counts } of sides) {
        row([
          name + label,
          spread(results.map((r) => r.card)),
          spread(results.map((r) => median(r.script))),
          ms(median(results.map((r) => median(r.whole)))),
          ms(median(results.map((r) => quantile(r.whole, 0.95)))),
          ms(median(results.map((r) => Math.max(...r.whole)))),
          String(counts.draws),
          String(counts.triangles),
        ])
      }
    }
    for (const { page } of opened) await page.close()
  }

  console.log()
  row(['on screen (ms)', 'between frames', '95%', 'slowest', 'quality (from second)'])
  for (const ratio of [1, 2]) {
    for (const time of TIMES) {
      const name = `${ratio}x ${time} automatic`
      if (!name.includes(only)) continue
      const { page } = await open(ratio)
      const { gaps, steps } = await page.evaluate(watchFrames, { time, seconds: WATCH_SECONDS })
      row([
        name,
        ms(median(gaps)),
        ms(quantile(gaps, 0.95)),
        ms(Math.max(...gaps)),
        steps.map(({ step, at }) => `${step} (${at.toFixed(0)})`).join(' '),
      ])
      await page.close()
    }
  }

  if (cardMs > 0) {
    const percent = Math.round((100 * othersMs) / cardMs)
    console.log(`\nOther programs had the graphics card ${percent}% of the time.`)
    if (percent > BUSY_PERCENT) {
      console.log(
        'That is a lot: go by `card`, not the frame times, and leave small differences be.'
      )
    }
  }
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
