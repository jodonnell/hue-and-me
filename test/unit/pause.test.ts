import {
  CONFIG,
  countDownPause,
  pauseForAway,
  pauseForReturn,
  setPauseReady,
  type PauseState,
} from '../../src/sim'

describe('pause rules', () => {
  it('pause when a player goes away, taking every ready mark off', () => {
    const counting = { away: [], ready: ['p1' as const, 'p2' as const], countdown: 2 }
    expect(pauseForAway(null, 'p2')).toEqual({ away: ['p2'], ready: [], countdown: null })
    expect(pauseForAway(counting, 'p2')).toEqual({ away: ['p2'], ready: [], countdown: null })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p1')).toEqual({
      away: ['p1', 'p2'],
      ready: [],
      countdown: null,
    })
    expect(pauseForAway(pauseForAway(null, 'p2'), 'p2').away).toEqual(['p2'])
  })

  it('stay paused when the player is back, with nobody ready', () => {
    expect(pauseForReturn(pauseForAway(null, 'p2'), 'p2')).toEqual({
      away: [],
      ready: [],
      countdown: null,
    })
    expect(pauseForReturn(null, 'p2')).toEqual({ away: [], ready: [], countdown: null })
  })

  it('count down once both are ready, and play on when it runs out', () => {
    let pause: PauseState | null = pauseForReturn(pauseForAway(null, 'p2'), 'p2')
    pause = setPauseReady(pause, 'p2', true)
    expect(pause).toEqual({ away: [], ready: ['p2'], countdown: null })
    pause = setPauseReady(pause, 'p1', true)
    expect(pause).toEqual({
      away: [],
      ready: ['p1', 'p2'],
      countdown: CONFIG.resumeCountdownSeconds,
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
})
