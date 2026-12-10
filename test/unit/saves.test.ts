import { describe, expect, it, vi } from 'vitest'
import { NET_CONFIG, createFakeNetwork, peerIdForRoom } from '../../src/net'
import {
  SAVE_CONFIG,
  createSaveStore,
  decodeSaveCode,
  encodeSaveCode,
  type CampaignSave,
  type SaveStore,
} from '../../src/save'
import {
  createGuestLobby,
  createHostLobby,
  createRejoinTokens,
  type HostLobby,
  type HostGame,
  type OnlineLobby,
  type RejoinTokens,
} from '../../src/session'
import {
  CONFIG,
  contentsOf,
  finishedCanContents,
  materialCost,
  mixedBaseContents,
  type Config,
} from '../../src/sim'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'
import { sampleSave } from './saveHelpers'

/**
 * Save codes being made or read: they run through real (de)compression streams, which finish in
 * their own time, outside the fake clock and network. `settle` waits for them.
 */
const codecWork = vi.hoisted(() => {
  const pending = new Set<Promise<unknown>>()
  return {
    pending,
    track<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
      return (...args: A): Promise<R> => {
        const work = fn(...args)
        pending.add(work)
        const done = () => void pending.delete(work)
        work.then(done, done)
        return work
      }
    },
  }
})

// The real save codes, but a test can make one too long to send (see "saving"); both ways are
// tracked for `settle`.
vi.mock('../../src/save', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/save')>()
  return {
    ...actual,
    encodeSaveCode: vi.fn(codecWork.track(actual.encodeSaveCode)),
    decodeSaveCode: codecWork.track(actual.decodeSaveCode),
  }
})

/*
 * Chunk 1.8: the host's game menu pauses for both, Save keeps the campaign in the host's browser
 * and sends the guest a copy, and Continue reopens a room from a save.
 */

const CODE = 'HUE234'
const TOKEN = 'ab'.repeat(NET_CONFIG.rejoinTokenBytes)
const T0 = Date.UTC(2026, 11, 7, 18, 0)

/** A browser: its own rejoin tokens and saves. */
function browser() {
  const storage = memoryStorage()
  return { storage, tokens: createRejoinTokens(storage), saves: createSaveStore(storage) }
}
type Browser = ReturnType<typeof browser>

/** Spells out the given room codes first, then real random bytes (seeds, tokens, ids). */
function codesThenRandom(codes: string[]) {
  const spell = scriptedBytes(NET_CONFIG.roomCodeAlphabet, codes)
  let left = codes.length
  return (bytes: Uint8Array<ArrayBuffer>) => {
    if (left-- > 0) spell(bytes)
    else crypto.getRandomValues(bytes)
  }
}

function setup() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  let wall = T0
  const host = (
    rosa: Browser,
    options: { resume?: CampaignSave; codes?: string[]; config?: Config } = {}
  ) =>
    createHostLobby({
      config: options.config,
      transport: network.transport(),
      name: 'Rosa',
      randomBytes: codesThenRandom(options.codes ?? [CODE]),
      timers: clock.timers,
      now: clock.now,
      onPageHide: () => () => {},
      saves: rosa.saves,
      wallClock: () => (wall += 1000),
      resume: options.resume,
    })
  const join = (
    b: { tokens: RejoinTokens; saves: SaveStore },
    name = 'Theo',
    code = CODE,
    config?: Config
  ) =>
    createGuestLobby({
      config,
      transport: network.transport(),
      roomCode: code,
      name,
      timers: clock.timers,
      now: clock.now,
      tokens: b.tokens,
      saves: b.saves,
      wallClock: () => wall,
    })
  /**
   * Delivers messages and waits for the save codes being made or read, and for whatever they set
   * off (a code sent on, then read), until neither is left.
   */
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      await network.flush()
      if (codecWork.pending.size === 0) return
      await Promise.allSettled(codecWork.pending)
    }
    throw new Error('Save codes kept coming: never settled.')
  }
  const run = async (ms: number) => {
    await network.flush()
    for (let t = 0; t < ms; t += 10) {
      clock.advance(10)
      await network.flush()
    }
  }
  return { network, clock, host, join, settle, run, setWall: (at: number) => (wall = at) }
}

/** Both players ready, and the game started. */
async function start(ctx: ReturnType<typeof setup>, host: HostLobby, guest: OnlineLobby) {
  await ctx.network.flush()
  host.setReady(true)
  guest.setReady(true)
  await ctx.network.flush()
  expect(host.start()).toBe(true)
  await ctx.run(100)
  expect(guest.getView().game?.running).toBe(true)
}

describe("the host's game menu", () => {
  it('pauses for both, refuses ready marks, and carries on after the countdown once closed', async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const host = ctx.host(rosa)
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)

    host.openMenu()
    await ctx.network.flush()
    const menu = {
      away: [],
      ready: ['p1', 'p2'],
      countdown: null,
      menu: ['p1' as const],
      settings: [],
    }
    expect(host.getView().pause).toEqual(menu)
    expect(guest.getView().pause).toEqual(menu)
    const tick = host.getView().game!.getFrame().current.tick
    guest.setResumeReady(true)
    await ctx.run(1000)
    expect(host.getView().pause).toEqual(menu)
    expect(host.getView().game!.getFrame().current.tick).toBe(tick)

    host.closeMenu()
    await ctx.network.flush()
    expect(guest.getView().pause?.countdown).toBe(CONFIG.resumeCountdownSeconds)
    await ctx.run(CONFIG.resumeCountdownSeconds * 1000)
    expect(host.getView().pause).toBeNull()
    expect(guest.getView().pause).toBeNull()
    await ctx.run(200)
    expect(host.getView().game!.getFrame().current.tick).toBeGreaterThan(tick)
  })

  it('makes a guest who came back while the menu was open press Ready', async () => {
    const ctx = setup()
    const theo = browser()
    const host = ctx.host(browser())
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    host.openMenu()
    const [guestEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    guestEnd.cut()
    guest.leave()
    await ctx.run(NET_CONFIG.linkTimeoutMs + 100)
    const back = ctx.join(theo)
    await ctx.settle()
    expect(host.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: ['p1' as const],
      settings: [],
    })
    host.closeMenu()
    await ctx.network.flush()
    expect(host.getView().pause).toEqual({
      away: [],
      ready: ['p1'],
      countdown: null,
      menu: [],
      settings: [],
    })
    back.setResumeReady(true)
    await ctx.network.flush()
    expect(host.getView().pause?.countdown).toBe(CONFIG.resumeCountdownSeconds)
  })

  it('has nothing to open or save before the game starts', async () => {
    const ctx = setup()
    const host = ctx.host(browser())
    await ctx.network.flush()
    host.openMenu()
    expect(host.getView().pause).toBeNull()
    expect(host.save()).toBe(false)
  })
})

describe('saving', () => {
  it("keeps the campaign in the host's browser and sends the guest a copy", async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    // Continue a campaign with a can on the shelf, so there is something to keep.
    const resume = sampleSave({ roomCode: CODE })
    const host = ctx.host(rosa, { resume })
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    host.openMenu()
    expect(host.save()).toBe(true)
    await ctx.settle()

    const [saved] = rosa.saves.list()
    // The shelf's can was saved put away (`stored`, as older saves have it): it comes back as
    // plain finished paint, so it can be sold.
    const shelfCan = { ...resume.campaign.storedCans[0], state: 'finished' as const }
    expect(saved).toEqual({
      ...resume,
      savedAt: T0 + 1000,
      roomCode: CODE,
      // The sample save has no expansions; the store it loads into has its warehouse (5.10).
      campaign: { ...resume.campaign, storedCans: [shelfCan], expansions: 1 },
    })
    // No rejoin token in the save, or its code.
    expect(JSON.stringify(saved)).not.toMatch(/token/i)
    expect(host.getView().saved).toMatchObject({ save: saved, outcome: 'stored', delivered: true })
    const code = host.getView().saved!.code!
    expect(await decodeSaveCode(code)).toEqual({ ok: true, save: saved })

    // The guest's copy: theirs to host next time.
    const copy = { ...saved, selfId: 'p2', fromPartner: true }
    expect(theo.saves.list()).toEqual([copy])
    expect(guest.getView().saved).toEqual({
      save: copy,
      code: null,
      outcome: 'stored',
      delivered: true,
    })

    // Saving again: the same campaign, a later time.
    host.save()
    await ctx.settle()
    expect(rosa.saves.list()).toHaveLength(1)
    expect(rosa.saves.list()[0].savedAt).toBe(T0 + 2000)
    expect(theo.saves.list()[0].savedAt).toBe(T0 + 2000)
  })

  it('starts a new campaign the first time a new game is saved', async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const host = ctx.host(rosa)
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    host.save()
    await ctx.settle()
    const [saved] = rosa.saves.list()
    expect(saved).toMatchObject({
      label: 'Rosa & Theo',
      createdAt: T0 + 1000,
      savedAt: T0 + 1000,
      selfId: 'p1',
      fromPartner: false,
      campaign: {
        players: [
          { id: 'p1', name: 'Rosa', apron: 'teal' },
          { id: 'p2', name: 'Theo', apron: 'orange' },
        ],
        storedCans: [],
      },
    })
    expect(theo.saves.get(saved.id)).toMatchObject({ selfId: 'p2', fromPartner: true })
  })

  it('still saves while the guest is away, and sends the copy once they are back', async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const host = ctx.host(rosa)
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    const [guestEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    guestEnd.cut()
    guest.leave()
    await ctx.run(NET_CONFIG.linkTimeoutMs + 100)
    expect(host.getView().pause?.away).toEqual(['p2'])
    expect(host.save()).toBe(true)
    await ctx.settle()
    expect(rosa.saves.list()).toHaveLength(1)
    expect(theo.saves.list()).toEqual([])
    expect(host.getView().saved).toMatchObject({ outcome: 'stored', delivered: false })

    // Theo reopens the game in the same browser and takes his place back.
    const back = ctx.join(theo)
    await ctx.settle()
    expect(back.getView()).toMatchObject({ phase: 'started', link: 'connected' })
    expect(host.getView().saved?.delivered).toBe(true)
    expect(theo.saves.list()).toEqual([
      { ...rosa.saves.list()[0], selfId: 'p2', fromPartner: true },
    ])
    expect(back.getView().saved?.outcome).toBe('stored')
  })

  it('sends no copy of a save whose code is longer than a guest accepts', async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const host = ctx.host(rosa)
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    const tooLong = 'x'.repeat(NET_CONFIG.maxSaveCodeChars + 1)
    vi.mocked(encodeSaveCode).mockResolvedValueOnce(tooLong)
    expect(host.save()).toBe(true)
    await ctx.settle()
    expect(rosa.saves.list()).toHaveLength(1)
    expect(host.getView().saved).toMatchObject({ code: tooLong, delivered: false })
    expect(theo.saves.list()).toEqual([])
    expect(guest.getView().saved).toBeNull()

    // The next save's code fits: that one is sent.
    host.save()
    await ctx.settle()
    expect(host.getView().saved?.delivered).toBe(true)
    expect(theo.saves.list()).toHaveLength(1)
  })

  it("dates the first save after Continue after the save it continues, whatever the host's clock says", async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const resume = sampleSave({ roomCode: CODE, savedAt: T0 + 86_400_000 })
    const host = ctx.host(rosa, { resume })
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    // Theo already has that save (a copy from last time): the new one must replace it.
    theo.saves.putPartnerCopy({ ...resume, selfId: 'p2' })
    // The host's clock is behind the one that made the save.
    ctx.setWall(resume.savedAt - 60_000)
    host.save()
    await ctx.settle()
    expect(rosa.saves.list()[0].savedAt).toBe(resume.savedAt + 1)
    expect(theo.saves.list()[0].savedAt).toBe(resume.savedAt + 1)
    expect(guest.getView().saved?.outcome).toBe('stored')
  })
})

describe('autosave at the end of every day', () => {
  /** A short day with no customers: 2 s open, 1 s after hours. */
  const SHORT: Config = {
    ...CONFIG,
    days: { ...CONFIG.days, openSeconds: 2, afterHoursSeconds: 1, lightsOutSeconds: 1 },
    customers: { ...CONFIG.customers, arrivals: false },
  }

  it('saves once the host confirms the results, sends the guest a copy, and continues at the next day', async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    // Sky Blue on the shelf, White on the counter, and a part-mixed can in the mixer.
    const partMixed = {
      ...mixedBaseContents('matte'),
      state: 'mixing' as const,
      ounces: { white: 100, yellow: 0, blue: 0, red: 0, black: 0 },
    }
    const resume = sampleSave({
      roomCode: CODE,
      campaign: {
        ...sampleSave().campaign,
        storedCans: [
          ...sampleSave().campaign.storedCans,
          { stationId: 'front-counter', slot: 0, ...finishedCanContents('WHT-01', 'matte') },
          { stationId: 'mixer-1', slot: 0, ...partMixed, cost: materialCost(partMixed) },
        ],
        stats: { ...sampleSave().campaign.stats, sales: 300 },
      },
    })
    const host = ctx.host(rosa, { resume, config: SHORT })
    await ctx.network.flush()
    const guest = ctx.join(theo, 'Theo', CODE, SHORT)
    await start(ctx, host, guest)
    const hostGame = host.getView().game as HostGame
    const guestGame = guest.getView().game!
    const bothReady = async (step: 'open' | 'next') => {
      const day = hostGame.state.day.number
      for (const game of [hostGame, guestGame]) {
        game.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day, step } })
      }
      await ctx.run(300)
    }
    await bothReady('open')
    expect(hostGame.confirmDay()).toBeNull()
    await ctx.run((3 + 2 + 1 + 2) * 1000)
    expect(hostGame.state.day.phase).toBe('results')
    // Saved as soon as the results appear, with the review as it starts (the counter's White
    // moved to the free shelf slot, the mixer's can kept), so leaving here keeps the day.
    await ctx.settle()
    const atResults = rosa.saves.list()[0]
    expect(atResults.campaign.day).toBe(2)
    expect(atResults.campaign.storedCans.map((c) => [c.stationId, c.slot])).toEqual([
      ['shelf-1', 1],
      ['shelf-1', 0],
      ['mixer-1', 0],
    ])
    expect(theo.saves.list()).toHaveLength(1)
    // ...and nothing changed in the running game.
    expect(hostGame.state.cans).toHaveLength(3)

    // The guest throws the mixer's can away; the counter's White moves to the free shelf slot.
    guestGame.sendPanel({ kind: 'reviewCan', day: 1, canId: 'can-3', keep: false })
    await ctx.run(300)
    await bothReady('next')
    expect(hostGame.confirmDay()).toBeNull()
    await ctx.settle()

    const [saved] = rosa.saves.list()
    expect(saved.campaign.day).toBe(2)
    // The confirmed review replaced the first save: one save, the final marks.
    expect(rosa.saves.list()).toHaveLength(1)
    expect(saved.savedAt).toBeGreaterThan(atResults.savedAt)
    expect(saved.campaign.storedCans.map((c) => [c.stationId, c.slot, c.state])).toEqual([
      ['shelf-1', 1, 'finished'],
      ['shelf-1', 0, 'finished'],
    ])
    // A second confirm is refused (day 2 waits for its own ready marks): no further save.
    expect(hostGame.confirmDay()).toBe('Both players must be ready.')
    await ctx.settle()
    expect(rosa.saves.list()[0].savedAt).toBe(saved.savedAt)
    // The mixer's can thrown away is waste.
    expect(saved.campaign.stats).toMatchObject({ sales: 300, waste: materialCost(partMixed) })
    expect(host.getView().saved).toMatchObject({ outcome: 'stored', delivered: true })
    expect(theo.saves.list()).toEqual([{ ...saved, selfId: 'p2', fromPartner: true }])

    // Continuing loads day 2's before opening with the shelf restored and the totals kept.
    host.leave()
    guest.leave()
    const ctx2 = setup()
    const again = ctx2.host(rosa, { resume: rosa.saves.list()[0], config: SHORT })
    await ctx2.network.flush()
    const back = ctx2.join(theo, 'Theo', CODE, SHORT)
    await start(ctx2, again, back)
    const restored = (again.getView().game as HostGame).state
    expect(restored.day).toMatchObject({ number: 2, phase: 'beforeOpening' })
    expect(restored.stats).toMatchObject({ sales: 300, waste: materialCost(partMixed) })
    expect(restored.cans.map((c) => c.location)).toEqual([
      { kind: 'slot', stationId: 'shelf-1', slot: 1 },
      { kind: 'slot', stationId: 'shelf-1', slot: 0 },
    ])
  })
})

describe('leaving at the results', () => {
  /** A short day with two one-can customers nobody serves. */
  const BUSY: Config = {
    ...CONFIG,
    days: {
      ...CONFIG.days,
      openSeconds: 6,
      afterHoursSeconds: 1,
      lightsOutSeconds: 1,
      firstArrivalSeconds: 1,
      demand: [{ fromDay: 1, cans: { min: 2, max: 2 } }],
    },
  }

  it("keeps the day: Continue resumes at the next day with the day's totals", async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const host = ctx.host(rosa, { resume: sampleSave({ roomCode: CODE }), config: BUSY })
    await ctx.network.flush()
    const guest = ctx.join(theo, 'Theo', CODE, BUSY)
    await start(ctx, host, guest)
    const hostGame = host.getView().game as HostGame
    for (const game of [hostGame, guest.getView().game!]) {
      game.sendPanel({ kind: 'dayReady', ready: true, readyFor: { day: 1, step: 'open' } })
    }
    await ctx.run(300)
    expect(hostGame.confirmDay()).toBeNull()
    await ctx.run((3 + 6 + 1 + 2) * 1000)
    expect(hostGame.state.day.phase).toBe('results')
    expect(hostGame.state.stats.customersLost).toBe(2)
    await ctx.settle()
    // The host leaves without confirming the results.
    host.leave()
    guest.leave()

    const [saved] = rosa.saves.list()
    expect(saved.campaign).toMatchObject({ day: 2, stats: { customersLost: 2 } })
    expect(theo.saves.list()[0].campaign.day).toBe(2)
    const ctx2 = setup()
    const again = ctx2.host(rosa, { resume: saved, config: BUSY })
    await ctx2.network.flush()
    await start(ctx2, again, ctx2.join(theo, 'Theo', CODE, BUSY))
    const restored = (again.getView().game as HostGame).state
    expect(restored.day).toMatchObject({ number: 2, phase: 'beforeOpening' })
    expect(restored.stats.customersLost).toBe(2)
    expect(restored.cans).toHaveLength(1)
  })
})

describe("the guest's copies", () => {
  /** A running game, and a way to send the guest anything as the host. */
  async function hostedGame() {
    const ctx = setup()
    const theo = browser()
    const host = ctx.host(browser())
    await ctx.network.flush()
    const guest = ctx.join(theo)
    await start(ctx, host, guest)
    const [, hostEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    const sendCopy = async (save: CampaignSave) => {
      hostEnd.send(JSON.stringify({ t: 'campaignSaved', code: await encodeSaveCode(save) }))
      await ctx.settle()
    }
    return { ctx, theo, guest, sendCopy }
  }

  it('are of one campaign per room: the first one received', async () => {
    const { theo, sendCopy } = await hostedGame()
    const first = sampleSave({ savedAt: T0 - 5000 })
    await sendCopy(first)
    await sendCopy(sampleSave({ id: 'ffffffffffffffff', savedAt: T0 - 4000 }))
    await sendCopy({ ...first, savedAt: T0 - 3000 })
    expect(theo.saves.list().map((s) => [s.id, s.savedAt])).toEqual([[first.id, T0 - 3000]])
  })

  it('are refused when dated well ahead of the guest clock', async () => {
    const { theo, guest, sendCopy } = await hostedGame()
    await sendCopy(sampleSave({ savedAt: T0 + NET_CONFIG.saveCopyClockSlackMs + 60_000 }))
    expect(theo.saves.list()).toEqual([])
    expect(guest.getView().saved).toBeNull()
    // A little ahead (clocks differ) is fine.
    await sendCopy(sampleSave({ savedAt: T0 + 60_000 }))
    expect(theo.saves.list()).toHaveLength(1)
  })

  it("never push the guest's own saves out of a full list", async () => {
    const { theo, guest, sendCopy } = await hostedGame()
    for (let n = 0; n < SAVE_CONFIG.maxCampaigns; n++) {
      theo.saves.put(
        sampleSave({ id: n.toString(16).padStart(16, 'a'), savedAt: T0 - 10_000_000 + n })
      )
    }
    await sendCopy(sampleSave({ savedAt: T0 }))
    expect(theo.saves.list().some((s) => s.fromPartner)).toBe(false)
    expect(guest.getView().saved?.outcome).toBe('evicted')
  })

  it('say when a later save of the campaign was kept instead', async () => {
    const { theo, guest, sendCopy } = await hostedGame()
    const later = sampleSave({ savedAt: T0 })
    theo.saves.put(later)
    await sendCopy(sampleSave({ savedAt: T0 - 1000 }))
    expect(theo.saves.list()).toEqual([later])
    expect(guest.getView().saved?.outcome).toBe('newerKept')
  })
})

describe('continuing a saved campaign', () => {
  it("reopens the room, offers the partner's place to whoever joins, and restores the shelf", async () => {
    const ctx = setup()
    const rosa = browser()
    const theo = browser()
    const resume = sampleSave({
      roomCode: CODE,
      campaign: {
        ...sampleSave().campaign,
        players: [
          { id: 'p1', name: 'Rosa', apron: 'orange' },
          { id: 'p2', name: 'Theo', apron: 'teal' },
        ],
      },
    })
    // A fresh code is spelled out first: it must not be used.
    const host = ctx.host(rosa, { resume, codes: ['NEW234'] })
    await ctx.network.flush()
    expect(host.getView()).toMatchObject({
      phase: 'lobby',
      roomCode: CODE,
      campaign: { label: 'Rosa & Theo', partnerName: 'Theo', previousCode: null },
      lobby: { players: [{ id: 'p1', name: 'Rosa', apron: 'orange', ready: false }] },
    })
    const guest = ctx.join(theo, '')
    await ctx.network.flush()
    expect(host.getView().lobby?.players[1]).toEqual({
      id: 'p2',
      name: 'Theo',
      apron: 'teal',
      ready: false,
    })

    await start(ctx, host, guest)
    const state = host.getView().game!.getFrame().current
    expect(state.cans).toEqual([
      {
        id: 'can-1',
        ...contentsOf(sampleSave().campaign.storedCans[0]),
        // Put away in the save (`stored`): back as plain finished paint, sellable.
        state: 'finished',
        location: { kind: 'slot', stationId: 'shelf-1', slot: 1 },
        assignment: null,
      },
    ])
    expect(guest.getView().game!.getFrame().current.cans).toHaveLength(1)
  })

  it("keeps a joining guest's own name, still offering the partner's apron", async () => {
    const ctx = setup()
    const rosa = browser()
    const host = ctx.host(rosa, { resume: sampleSave({ roomCode: CODE }) })
    await ctx.network.flush()
    ctx.join(browser(), '')
    await ctx.network.flush()
    expect(host.getView().lobby?.players[1]).toMatchObject({ name: 'Theo', apron: 'orange' })
    // A name of their own is kept.
    const other = setup()
    const host2 = other.host(browser(), { resume: sampleSave({ roomCode: CODE }) })
    await other.network.flush()
    other.join(browser(), 'Mia')
    await other.network.flush()
    expect(host2.getView().lobby?.players[1]).toMatchObject({ name: 'Mia', apron: 'orange' })
  })

  it("plays this browser's own character from a partner's copy", async () => {
    const ctx = setup()
    const theo = browser()
    const copy = sampleSave({ selfId: 'p2', fromPartner: true })
    const host = ctx.host(theo, { resume: copy })
    await ctx.network.flush()
    expect(host.getView().lobby?.players).toEqual([
      { id: 'p1', name: 'Theo', apron: 'orange', ready: false },
    ])
    expect(host.getView().campaign?.partnerName).toBe('Rosa')
    const rosa = browser()
    // A token Rosa kept from the old room is no place in this one: she just joins.
    rosa.tokens.set(CODE, TOKEN)
    const guest = ctx.join(rosa, '')
    await ctx.network.flush()
    expect(guest.getView().phase).toBe('lobby')
    expect(rosa.tokens.get(CODE)).not.toBe(TOKEN)
    expect(host.getView().lobby?.players[1]).toMatchObject({ name: 'Rosa', apron: 'teal' })
    await start(ctx, host, guest)
    host.save()
    await ctx.settle()
    // Saved from Theo's side now: he is p1, and the campaign keeps its id.
    expect(theo.saves.list()[0]).toMatchObject({
      id: copy.id,
      selfId: 'p1',
      fromPartner: false,
      campaign: {
        players: [
          { id: 'p1', name: 'Theo', apron: 'orange' },
          { id: 'p2', name: 'Rosa', apron: 'teal' },
        ],
      },
    })
  })

  it('waits for the broker to let go of the room code, trying again', async () => {
    const ctx = setup()
    // The previous tab's room still holds the code.
    const old = createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
      saves: browser().saves,
    })
    await ctx.network.flush()
    const host = ctx.host(browser(), { resume: sampleSave({ roomCode: CODE }), codes: [] })
    await ctx.network.flush()
    expect(host.getView().phase).toBe('connecting')
    old.leave()
    await ctx.run(NET_CONFIG.fixedCodeRetryMs)
    expect(host.getView()).toMatchObject({ phase: 'lobby', roomCode: CODE })
    expect(host.getView().campaign?.previousCode).toBeNull()
  })

  it('takes a new code if the saved one stays taken', async () => {
    const ctx = setup()
    createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
      saves: browser().saves,
    })
    await ctx.network.flush()
    const host = ctx.host(browser(), { resume: sampleSave({ roomCode: CODE }), codes: ['NEW234'] })
    let waited = 0
    for (let i = 1; i < NET_CONFIG.fixedCodeAttempts; i++)
      waited += NET_CONFIG.fixedCodeRetryMs * 2 ** (i - 1)
    await ctx.run(waited - 20)
    expect(host.getView().phase).toBe('connecting')
    await ctx.run(40)
    expect(host.getView()).toMatchObject({
      phase: 'lobby',
      roomCode: 'NEW234',
      campaign: { previousCode: CODE },
    })
    expect(ctx.network.listeningIds()).toContain(peerIdForRoom('NEW234'))
  })

  it('gives up on a code asked for outright, after trying again', async () => {
    const ctx = setup()
    createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
      saves: browser().saves,
    })
    await ctx.network.flush()
    const host = createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
      saves: browser().saves,
    })
    await ctx.run(60_000)
    expect(host.getView()).toMatchObject({ phase: 'ended', connectError: 'idTaken' })
  })

  it('stops waiting for the code when the host leaves', async () => {
    const ctx = setup()
    createHostLobby({
      transport: ctx.network.transport(),
      roomCode: CODE,
      timers: ctx.clock.timers,
      now: ctx.clock.now,
      onPageHide: () => () => {},
      saves: browser().saves,
    })
    await ctx.network.flush()
    const host = ctx.host(browser(), { resume: sampleSave({ roomCode: CODE }) })
    await ctx.network.flush()
    host.leave()
    await ctx.network.flush()
    expect(host.getView().phase).toBe('ended')
    await ctx.run(60_000)
    expect(host.getView().roomCode).toBeNull()
  })
})
