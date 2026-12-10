// @vitest-environment node
import {
  CONFIG,
  closePauseMenu,
  countDownPause,
  pauseForAway,
  pauseForMenu,
  pauseForReturn,
  setPauseReady,
  type PauseState,
} from '../../src/sim'

describe('pause rules', () => {
  it('pause when a player goes away, taking every ready mark off', () => {
    const counting = {
      away: [],
      ready: ['p1' as const, 'p2' as const],
      countdown: 2,
      menu: [],
      settings: [],
    }
    expect(pauseForAway(null, 'p2')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(pauseForAway(counting, 'p2')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p1')).toEqual({
      away: ['p1', 'p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p2').away).toEqual(['p2'])
  })

  it('stay paused when the player is back, with nobody ready', () => {
    expect(pauseForReturn(pauseForAway(null, 'p2'), 'p2')).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
    expect(pauseForReturn(null, 'p2')).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
  })

  it('count down once both are ready, and play on when it runs out', () => {
    let pause: PauseState | null = pauseForReturn(pauseForAway(null, 'p2'), 'p2')
    pause = setPauseReady(pause, 'p2', true)
    expect(pause).toEqual({ away: [], ready: ['p2'], countdown: null, menu: [], settings: [] })
    pause = setPauseReady(pause, 'p1', true)
    expect(pause).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: CONFIG.resumeCountdownSeconds,
      menu: [],
      settings: [],
    })
    for (let left = CONFIG.resumeCountdownSeconds - 1; left > 0; left--) {
      pause = countDownPause(pause)
      expect(pause?.countdown).toBe(left)
    }
    expect(countDownPause(pause)).toBeNull()
  })

  it('stop the countdown when a mark comes off', () => {
    const counting = setPauseReady(
      setPauseReady(pauseForReturn(null, 'p1'), 'p1', true),
      'p2',
      true
    )
    expect(counting?.countdown).not.toBeNull()
    expect(setPauseReady(counting, 'p2', false)).toEqual({
      away: [],
      ready: ['p1'],
      countdown: null,
      menu: [],
      settings: [],
    })
  })

  it('ignore ready marks while anyone is away, and when nothing is paused', () => {
    const away = pauseForAway(null, 'p2')
    expect(setPauseReady(away, 'p1', true)).toBe(away)
    expect(setPauseReady(null, 'p1', true)).toBeNull()
    const waiting = pauseForReturn(away, 'p2')
    expect(setPauseReady(waiting, 'p1', false)).toBe(waiting)
    expect(countDownPause(waiting)).toBe(waiting)
    expect(countDownPause(null)).toBeNull()
  })

  it('play on at once with no countdown configured', () => {
    const config = { ...CONFIG, resumeCountdownSeconds: 0 }
    const one = setPauseReady(pauseForReturn(null, 'p1'), 'p1', true, config)
    expect(setPauseReady(one, 'p2', true, config)).toBeNull()
  })

  it("pause for the host's menu, and count down at once when it closes", () => {
    const menu = pauseForMenu(null, 'p1')
    // Both were playing: both count as ready.
    expect(menu).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: null,
      menu: ['p1' as const],
      settings: [],
    })
    expect(pauseForMenu(menu, 'p1')).toBe(menu)
    // Nobody can mark ready while it is open.
    expect(setPauseReady(menu, 'p2', true)).toBe(menu)
    expect(closePauseMenu(menu, 'p1')).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: CONFIG.resumeCountdownSeconds,
      menu: [],
      settings: [],
    })
    expect(closePauseMenu(menu, 'p1', { ...CONFIG, resumeCountdownSeconds: 0 })).toBeNull()
    // Closing a menu that isn't open changes nothing.
    const away = pauseForAway(null, 'p2')
    expect(closePauseMenu(away, 'p1')).toBe(away)
    expect(closePauseMenu(null, 'p1')).toBeNull()
  })

  it('stop a countdown when the menu opens, and keep the menu through a drop', () => {
    const counting = setPauseReady(
      setPauseReady(pauseForReturn(null, 'p1'), 'p1', true),
      'p2',
      true
    )
    expect(pauseForMenu(counting, 'p1')).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: null,
      menu: ['p1' as const],
      settings: [],
    })
    const dropped = pauseForAway(pauseForMenu(null, 'p1'), 'p2')
    expect(dropped).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: ['p1' as const],
      settings: [],
    })
    const back = pauseForReturn(dropped, 'p2')
    expect(back.menu).toEqual(['p1'])
    // Closed while the partner is away: still paused, waiting for them.
    expect(closePauseMenu(dropped, 'p1')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: [],
      settings: [],
    })
  })

  it('make a partner who came back while the menu was open press Ready', () => {
    const back = pauseForReturn(pauseForAway(pauseForMenu(null, 'p1'), 'p2'), 'p2')
    const closed = closePauseMenu(back, 'p1')
    expect(closed).toEqual({ away: [], ready: ['p1'], countdown: null, menu: [], settings: [] })
    expect(setPauseReady(closed, 'p2', true)?.countdown).toBe(CONFIG.resumeCountdownSeconds)
    // Opened while a returned partner still hadn't said they were ready: they still must.
    const waiting = pauseForReturn(pauseForAway(null, 'p2'), 'p2')
    expect(pauseForMenu(waiting, 'p1').ready).toEqual([])
    expect(closePauseMenu(pauseForMenu(waiting, 'p1'), 'p1')?.ready).toEqual(['p1'])
  })

  it("pause for either player's menu, and carry on only once both are closed", () => {
    const guestMenu = pauseForMenu(null, 'p2')
    expect(guestMenu).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: null,
      menu: ['p2'],
      settings: [],
    })
    // Moving to Settings and back only changes the reason.
    const inSettings = pauseForMenu(guestMenu, 'p2', 'settings')
    expect(inSettings).toEqual({ ...guestMenu, settings: ['p2'] })
    expect(pauseForMenu(inSettings, 'p2', 'settings')).toBe(inSettings)
    expect(pauseForMenu(inSettings, 'p2')).toEqual(guestMenu)
    // The host opens its menu too; the ready marks stay.
    const both = pauseForMenu(inSettings, 'p1')
    expect(both).toEqual({ ...inSettings, menu: ['p1', 'p2'] })
    // One closes: still paused for the other's menu.
    const hostLeft = closePauseMenu(both, 'p2')
    expect(hostLeft).toEqual({ ...guestMenu, menu: ['p1'], settings: [] })
    expect(closePauseMenu(hostLeft, 'p2')).toBe(hostLeft)
    expect(closePauseMenu(hostLeft, 'p1')?.countdown).toBe(CONFIG.resumeCountdownSeconds)
  })

  it("end the pause a player asked for when they drop, and ignore an away player's menu", () => {
    const both = pauseForMenu(pauseForMenu(null, 'p1'), 'p2', 'settings')
    const dropped = pauseForAway(both, 'p2')
    expect(dropped).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: ['p1'],
      settings: [],
    })
    expect(pauseForMenu(dropped, 'p2')).toBe(dropped)
    // A guest whose own menu was the only one: the drop's pause is all that's left.
    expect(pauseForAway(pauseForMenu(null, 'p2'), 'p2').menu).toEqual([])
  })
})
