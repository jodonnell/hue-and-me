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
    const counting = { away: [], ready: ['p1' as const, 'p2' as const], countdown: 2, menu: false }
    expect(pauseForAway(null, 'p2')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: false,
    })
    expect(pauseForAway(counting, 'p2')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: false,
    })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p1')).toEqual({
      away: ['p1', 'p2'],
      ready: [],
      countdown: null,
      menu: false,
    })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p2').away).toEqual(['p2'])
  })

  it('stay paused when the player is back, with nobody ready', () => {
    expect(pauseForReturn(pauseForAway(null, 'p2'), 'p2')).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: false,
    })
    expect(pauseForReturn(null, 'p2')).toEqual({
      away: [],
      ready: [],
      countdown: null,
      menu: false,
    })
  })

  it('count down once both are ready, and play on when it runs out', () => {
    let pause: PauseState | null = pauseForReturn(pauseForAway(null, 'p2'), 'p2')
    pause = setPauseReady(pause, 'p2', true)
    expect(pause).toEqual({ away: [], ready: ['p2'], countdown: null, menu: false })
    pause = setPauseReady(pause, 'p1', true)
    expect(pause).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: CONFIG.resumeCountdownSeconds,
      menu: false,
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
      menu: false,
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
    const menu = pauseForMenu(null)
    // Both were playing: both count as ready.
    expect(menu).toEqual({ away: [], ready: ['p1', 'p2'], countdown: null, menu: true })
    expect(pauseForMenu(menu)).toBe(menu)
    // Nobody can mark ready while it is open.
    expect(setPauseReady(menu, 'p2', true)).toBe(menu)
    expect(closePauseMenu(menu, 'p1')).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: CONFIG.resumeCountdownSeconds,
      menu: false,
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
    expect(pauseForMenu(counting)).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: null,
      menu: true,
    })
    const dropped = pauseForAway(pauseForMenu(null), 'p2')
    expect(dropped).toEqual({ away: ['p2'], ready: [], countdown: null, menu: true })
    const back = pauseForReturn(dropped, 'p2')
    expect(back.menu).toBe(true)
    // Closed while the partner is away: still paused, waiting for them.
    expect(closePauseMenu(dropped, 'p1')).toEqual({
      away: ['p2'],
      ready: [],
      countdown: null,
      menu: false,
    })
  })

  it('make a partner who came back while the menu was open press Ready', () => {
    const back = pauseForReturn(pauseForAway(pauseForMenu(null), 'p2'), 'p2')
    const closed = closePauseMenu(back, 'p1')
    expect(closed).toEqual({ away: [], ready: ['p1'], countdown: null, menu: false })
    expect(setPauseReady(closed, 'p2', true)?.countdown).toBe(CONFIG.resumeCountdownSeconds)
    // Opened while a returned partner still hadn't said they were ready: they still must.
    const waiting = pauseForReturn(pauseForAway(null, 'p2'), 'p2')
    expect(pauseForMenu(waiting).ready).toEqual([])
    expect(closePauseMenu(pauseForMenu(waiting), 'p1')?.ready).toEqual(['p1'])
  })
})
