/*
 * Frame-rate check with a crowded store (subtask 5.7): opens a solo game in Chrome with the
 * dev-only `&stress=N` fill (N customers kept in the store, see `stressArrival` in
 * `src/sim/customers.ts`), opens the store, waits until it holds N customers, then walks the
 * player back and forth behind the desk while it records the time between animation frames for a
 * few seconds, once at full speed and once under CPU throttling. It prints one JSON line per run
 * (fps, mean, median, p95, p99 and worst frame in ms, and the share of frames over 20 ms) and
 * exits 1 if any run's p95 frame time is over `PERF_P95_MS` (default 18.5 ms: 60 fps with a
 * little slack for timer jitter).
 *
 * Not part of `pnpm test`. Needs:
 * - a dev server (`pnpm dev`, or `pnpm exec vite --port 5310 --bypass-lock` beside one already
 *   running): `&stress=` is ignored outside `vite dev`;
 * - `puppeteer-core`, installed separately (not a project dependency), e.g. in a scratch folder
 *   with `npm i puppeteer-core`, then copying this script there and running the copy (ES modules
 *   ignore `NODE_PATH`);
 * - Chrome (`CHROME_PATH`, default the macOS app location).
 *
 * Usage: node scripts/perf-stress.mjs [baseUrl] [customers] [seconds] [throttles]
 *   e.g. node scripts/perf-stress.mjs http://localhost:5310/ 30 8 1,4
 * `PERF_PARAMS` adds URL parameters (e.g. `&day=20` for a late-game store); `PERF_SHOT=path.png`
 * saves a screenshot of the crowded store; `PERF_PROFILE=path.cpuprofile` records a CPU profile
 * of the first run (open it in Chrome DevTools' Performance panel); `PERF_HEADFUL=1` shows the
 * window (headless Chrome may draw WebGL in software, which is slower than a real window).
 */
import { writeFileSync } from 'node:fs'
import process from 'node:process'
import puppeteer from 'puppeteer-core'

const base = process.argv[2] ?? 'http://localhost:5173/'
const customers = Number(process.argv[3] ?? 30)
const seconds = Number(process.argv[4] ?? 8)
const throttles = (process.argv[5] ?? '1,4').split(',').map(Number)
const extraParams = process.env.PERF_PARAMS ?? ''
const p95Limit = Number(process.env.PERF_P95_MS ?? 18.5)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: process.env.PERF_HEADFUL === '1' ? false : 'new',
  args: [
    '--window-size=1440,900',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})

/** Clicks the first enabled button whose text starts with `text`; true if there was one. */
const clickText = (page, text) =>
  page.evaluate((t) => {
    const button = [...document.querySelectorAll('button')].find(
      (b) => b.textContent.trim().startsWith(t) && !b.disabled
    )
    button?.click()
    return Boolean(button)
  }, text)

const frame = (page) => page.evaluate(() => window.__hueFrame?.()?.current ?? null)

let failed = false
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  page.on('pageerror', (e) => {
    failed = true
    console.log('pageerror', e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('console error', m.text())
  })
  // Muted, tutorial already seen, motion on (the busier case).
  await page.goto(base)
  await page.evaluate(() =>
    localStorage.setItem(
      'hue-and-me-settings',
      JSON.stringify({ version: 5, muted: true, reducedMotion: 'off', tutorialSeen: true })
    )
  )
  await page.goto(`${base}?solo&stress=${customers}&daylen=600${extraParams}`)
  await page.waitForSelector('.game-host canvas', { timeout: 20000 })
  await sleep(800)
  await clickText(page, 'Ready')
  await sleep(300)
  await clickText(page, 'Open the store')
  const fillDeadline = Date.now() + 60000
  for (;;) {
    const f = await frame(page)
    if (f && f.day.phase === 'open' && f.customers.length >= customers) break
    if (Date.now() > fillDeadline) throw new Error(`store never held ${customers} customers`)
    await sleep(500)
  }
  // A first key press starts the sound engine (an AudioContext, a one-off cost) before measuring.
  await page.keyboard.press('KeyA')
  await sleep(1000)
  if (process.env.PERF_SHOT) await page.screenshot({ path: process.env.PERF_SHOT })

  const cdp = await page.createCDPSession()
  for (const [index, rate] of throttles.entries()) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    const profile = index === 0 ? process.env.PERF_PROFILE : undefined
    if (profile) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.start')
    }
    // Walk left and right along the desk while measuring (a moving player re-sorts each frame).
    let walking = true
    const walker = (async () => {
      let key = 'KeyA'
      while (walking) {
        await page.keyboard.down(key)
        await sleep(900)
        await page.keyboard.up(key)
        key = key === 'KeyA' ? 'KeyD' : 'KeyA'
      }
    })()
    const times = await page.evaluate(
      (ms) =>
        new Promise((resolve) => {
          const gaps = []
          let last = performance.now()
          const start = last
          const step = (t) => {
            gaps.push(t - last)
            last = t
            if (t - start < ms) requestAnimationFrame(step)
            else resolve(gaps)
          }
          requestAnimationFrame(step)
        }),
      seconds * 1000
    )
    walking = false
    await walker
    if (profile) {
      const { profile: data } = await cdp.send('Profiler.stop')
      writeFileSync(profile, JSON.stringify(data))
    }
    times.shift()
    const sorted = [...times].sort((a, b) => a - b)
    const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]
    const mean = times.reduce((a, b) => a + b, 0) / times.length
    const f = await frame(page)
    const result = {
      throttle: rate,
      customers: f?.customers.length ?? null,
      frames: times.length,
      fps: +(1000 / mean).toFixed(1),
      meanMs: +mean.toFixed(2),
      p50Ms: +at(0.5).toFixed(2),
      p95Ms: +at(0.95).toFixed(2),
      p99Ms: +at(0.99).toFixed(2),
      maxMs: +sorted[sorted.length - 1].toFixed(2),
      over20ms: `${((100 * times.filter((t) => t > 20).length) / times.length).toFixed(1)}%`,
    }
    console.log(JSON.stringify(result))
    if (result.p95Ms > p95Limit) failed = true
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
