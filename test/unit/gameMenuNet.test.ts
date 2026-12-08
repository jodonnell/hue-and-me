import { NET_CONFIG, createFakeNetwork } from '../../src/net'
import { createSaveStore } from '../../src/save'
import {
  createGuestLobby,
  createHostLobby,
  createKeyboardTracker,
  createRejoinTokens,
  createSettingsStore,
  type HostLobby,
  type OnlineLobby,
  type RejoinTokens,
} from '../../src/session'
import { CONFIG } from '../../src/sim'
import { manualTimers, memoryStorage, scriptedBytes } from './netHelpers'
import { positionOf } from './netGameHelpers'

/*
 * Subtask 2.13: either player's game menu (and Settings opened from it) pauses the game for both,
 * the partner sees why, the game carries on once neither has a menu open, and a guest who drops
 * with its menu open has that menu closed for it.
 */

const CODE = 'MNU234'

function setup() {
  const network = createFakeNetwork()
  const clock = manualTimers()
  const theoTokens = createRejoinTokens(memoryStorage())
  const host = createHostLobby({
    transport: network.transport(),
    name: 'Rosa',
    randomBytes: (() => {
      const spell = scriptedBytes(NET_CONFIG.roomCodeAlphabet, [CODE])
      let first = true
      return (bytes: Uint8Array<ArrayBuffer>) => {
        if (first) spell(bytes)
        else crypto.getRandomValues(bytes)
        first = false
      }
    })(),
    timers: clock.timers,
    now: clock.now,
    onPageHide: () => () => {},
    saves: createSaveStore(memoryStorage()),
    wallClock: () => 0,
  })
  const join = (tokens: RejoinTokens = theoTokens) =>
    createGuestLobby({
      transport: network.transport(),
      roomCode: CODE,
      name: 'Theo',
      timers: clock.timers,
      now: clock.now,
      tokens,
      saves: createSaveStore(memoryStorage()),
      wallClock: () => 0,
    })
  const run = async (ms: number) => {
    await network.flush()
    for (let t = 0; t < ms; t += 10) {
      clock.advance(10)
      await network.flush()
    }
  }
  return { network, clock, host, join, run }
}

async function start(ctx: ReturnType<typeof setup>, host: HostLobby, guest: OnlineLobby) {
  await ctx.network.flush()
  host.setReady(true)
  guest.setReady(true)
  await ctx.network.flush()
  expect(host.start()).toBe(true)
  await ctx.run(100)
  expect(guest.getView().game?.running).toBe(true)
}

const tickOf = (lobby: OnlineLobby) => lobby.getView().game!.getFrame().current.tick

describe("the guest's game menu", () => {
  it('pauses both, shows Settings as the reason, and carries on once neither menu is open', async () => {
    const ctx = setup()
    const { host } = ctx
    await ctx.network.flush()
    const guest = ctx.join()
    await start(ctx, host, guest)

    guest.openMenu()
    await ctx.network.flush()
    const menu = { away: [], ready: ['p1', 'p2'], countdown: null, menu: ['p2'], settings: [] }
    expect(host.getView().pause).toEqual(menu)
    expect(guest.getView().pause).toEqual(menu)
    const tick = tickOf(host)
    await ctx.run(500)
    expect(tickOf(host)).toBe(tick)

    // Settings is the reason the host sees.
    guest.openMenu('settings')
    await ctx.network.flush()
    expect(host.getView().pause).toEqual({ ...menu, settings: ['p2'] })
    guest.openMenu('menu')
    await ctx.network.flush()
    expect(host.getView().pause).toEqual(menu)

    // The host opens its own menu too: both must close theirs.
    host.openMenu('settings')
    await ctx.network.flush()
    expect(guest.getView().pause).toEqual({ ...menu, menu: ['p1', 'p2'], settings: ['p1'] })
    guest.closeMenu()
    await ctx.network.flush()
    expect(guest.getView().pause).toEqual({ ...menu, menu: ['p1'], settings: ['p1'] })
    await ctx.run(CONFIG.resumeCountdownSeconds * 1000 + 100)
    expect(tickOf(host)).toBe(tick)
    // Ready marks can't carry on past an open menu.
    guest.setResumeReady(true)
    await ctx.network.flush()
    expect(host.getView().pause?.menu).toEqual(['p1'])

    host.closeMenu()
    await ctx.network.flush()
    expect(guest.getView().pause?.countdown).toBe(CONFIG.resumeCountdownSeconds)
    await ctx.run(CONFIG.resumeCountdownSeconds * 1000)
    expect(host.getView().pause).toBeNull()
    expect(guest.getView().pause).toBeNull()
    await ctx.run(200)
    expect(tickOf(host)).toBeGreaterThan(tick)
  })

  it('closes the menu of a guest who drops, so their return needs Ready like any drop', async () => {
    const ctx = setup()
    const { host } = ctx
    await ctx.network.flush()
    const guest = ctx.join()
    await start(ctx, host, guest)
    guest.openMenu('settings')
    await ctx.network.flush()
    expect(host.getView().pause?.menu).toEqual(['p2'])

    const [guestEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    guestEnd.cut()
    guest.leave()
    await ctx.run(NET_CONFIG.linkTimeoutMs + 100)
    // The pause the guest asked for ended; the drop's pause took over.
    expect(host.getView().pause).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })

    const back = ctx.join()
    await ctx.run(200)
    expect(host.getView().pause).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    host.setResumeReady(true)
    back.setResumeReady(true)
    await ctx.network.flush()
    expect(host.getView().pause?.countdown).toBe(CONFIG.resumeCountdownSeconds)
  })

  it('is ignored by the host before the game starts', async () => {
    const ctx = setup()
    await ctx.network.flush()
    ctx.join()
    await ctx.network.flush()
    expect(ctx.host.getView().phase).toBe('lobby')
    // Sent raw, past the guest's own check: the host still ignores it in the lobby.
    const [guestEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    guestEnd.send(JSON.stringify({ t: 'menu', screen: 'menu' }))
    guestEnd.send(JSON.stringify({ t: 'menu', screen: 'settings' }))
    await ctx.network.flush()
    expect(ctx.host.getView().pause).toBeNull()
    expect(ctx.host.getView().phase).toBe('lobby')
  })

  it("forgets the guest's own menu when its link drops, so it doesn't flash back on rejoin", async () => {
    const ctx = setup()
    const { host } = ctx
    await ctx.network.flush()
    const guest = ctx.join()
    await start(ctx, host, guest)
    guest.openMenu('settings')
    await ctx.network.flush()
    expect(guest.getView().pause?.settings).toEqual(['p2'])

    const seen: { menu: string[]; link: string }[] = []
    guest.subscribe(() => {
      const view = guest.getView()
      if (view.pause) seen.push({ menu: view.pause.menu, link: view.link })
    })
    const [guestEnd] = ctx.network.connections().find(([g, h]) => g.open && h.open)!
    guestEnd.cut()
    // It notices, tries again and gets back in; its menu never shows meanwhile.
    await ctx.run(NET_CONFIG.linkTimeoutMs * 3)
    expect(seen.some((entry) => entry.link === 'reconnecting')).toBe(true)
    expect(guest.getView().link).toBe('connected')
    expect(guest.getView().pause).toMatchObject({ menu: [], settings: [] })
    expect(seen.every((entry) => !entry.menu.includes('p2'))).toBe(true)
  })

  it('applies a key changed in Settings to the guest’s player as soon as the game carries on', async () => {
    const ctx = setup()
    const { host } = ctx
    await ctx.network.flush()
    const guest = ctx.join()
    await start(ctx, host, guest)
    // The guest's keyboard reads this browser's settings on every key, like the game screen's.
    const settings = createSettingsStore(memoryStorage())
    const keys = new EventTarget()
    const tracker = createKeyboardTracker(keys, () => settings.get().bindings, null)
    guest.getView().game!.input.plug(tracker)
    const p2 = () => positionOf(host.getView().game!.getFrame().current, 'p2')
    const key = (type: 'keydown' | 'keyup', code: string) =>
      keys.dispatchEvent(new KeyboardEvent(type, { code }))

    // KeyI isn't a movement key yet.
    const before = p2()
    key('keydown', 'KeyI')
    await ctx.run(300)
    key('keyup', 'KeyI')
    expect(p2()).toEqual(before)

    guest.openMenu('settings')
    await ctx.network.flush()
    settings.update({ bindings: { ...settings.get().bindings, moveUp: ['KeyI'] } })
    guest.closeMenu()
    await ctx.run(CONFIG.resumeCountdownSeconds * 1000 + 100)
    expect(host.getView().pause).toBeNull()

    key('keydown', 'KeyI')
    await ctx.run(300)
    key('keyup', 'KeyI')
    expect(p2()).not.toEqual(before)
    tracker.dispose()
  })
})
