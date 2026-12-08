import { act, render } from '@testing-library/react'
import {
  barNotes,
  barSeconds,
  createSettingsStore,
  musicGain,
  type MusicNote,
  type MusicVoice,
  type PlayableGame,
} from '@/src/session'
import { CONFIG, secondsToTicks, type DayPhase, type GameState } from '@/src/sim'
import App from '@/src/App'
import { MUSIC_ENGINE_CONFIG, createMusicPlayer, pageMusic } from '@/src/ui/musicEngine'
import { playMusicNote } from '@/src/ui/musicInstruments'
import type { EngineAudio } from '@/src/ui/soundEngine'
import { useGameMusic } from '@/src/ui/useGameMusic'
import { openGame } from './simHelpers'

/** An audio parameter that records where it's headed. */
function fakeParam(value = 1) {
  return {
    value,
    targets: [] as { target: number; constant: number }[],
    setValueAtTime(v: number) {
      this.value = v
      return this
    },
    linearRampToValueAtTime(v: number) {
      this.value = v
      return this
    },
    exponentialRampToValueAtTime(v: number) {
      if (!(v > 0)) throw new Error('exponential ramps need a positive target')
      this.value = v
      return this
    },
    setTargetAtTime(target: number, _at: number, constant: number) {
      this.targets.push({ target, constant })
      this.value = target
      return this
    },
  }
}

/** Enough of a Web Audio context for the player and every instrument. */
function fakeContext() {
  const created: string[] = []
  const node = <T extends object>(kind: string, extra: T = {} as T) => {
    created.push(kind)
    return { connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {}, ...extra }
  }
  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 8000,
    destination: node('destination'),
    resume: () => Promise.resolve(),
    createGain: () => node('gain', { gain: fakeParam() }),
    createDynamicsCompressor: () => node('compressor'),
    createOscillator: () =>
      node('oscillator', { type: 'sine', frequency: fakeParam(440), onended: null }),
    createBufferSource: () => node('noise', { buffer: null, loop: false, onended: null }),
    createBiquadFilter: () =>
      node('filter', { type: 'lowpass', Q: fakeParam(), frequency: fakeParam(350) }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { getChannelData: () => data }
    },
  }
  return { ctx, created }
}

/** A player on a fake context, its timer run by hand, recording the notes it plays. */
function testPlayer({ hidden = (): boolean => false } = {}) {
  const { ctx } = fakeContext()
  const notes: MusicNote[] = []
  let timer: (() => void) | null = null
  const player = createMusicPlayer({
    every: (tick) => {
      timer = tick
      return () => {
        timer = null
      }
    },
    hidden,
    playNote: (_ctx, _out, note) => notes.push(note),
  })
  const bus = ctx.createGain()
  const attach = () => player.attach({ ctx, bus } as unknown as EngineAudio)
  /** Runs the scheduler every 25 ms of audio time up to `seconds`. */
  const runTo = (seconds: number) => {
    while (ctx.currentTime < seconds) {
      ctx.currentTime = Math.round((ctx.currentTime + 0.025) * 1000) / 1000
      timer?.()
    }
  }
  return { ctx, notes, player, attach, runTo, timerRunning: () => timer !== null }
}

/** The music's own gain node: the first gain the player made after the test's bus. */
function musicOut(ctx: ReturnType<typeof fakeContext>['ctx']) {
  const gains: ReturnType<typeof fakeParam>[] = []
  const original = ctx.createGain
  ctx.createGain = () => {
    const made = original()
    gains.push(made.gain)
    return made
  }
  return () => gains[0]
}

const key = (n: MusicNote) => `${n.at.toFixed(6)}:${n.voice}:${n.midi}`

describe('music player', () => {
  it('plays nothing until the audio exists, then schedules just ahead on the audio clock', () => {
    const t = testPlayer()
    const out = musicOut(t.ctx)
    t.player.setVolume(0.5)
    t.player.setMood('main')
    t.player.pump()
    expect(t.notes).toEqual([])
    expect(t.timerRunning()).toBe(false)

    t.ctx.currentTime = 1
    t.attach()
    expect(t.timerRunning()).toBe(true)
    // The first notes come a moment after now, never in the past or far ahead.
    expect(t.notes[0]?.at).toBeCloseTo(1 + MUSIC_ENGINE_CONFIG.startDelay)
    for (const note of t.notes) {
      expect(note.at).toBeLessThan(1 + MUSIC_ENGINE_CONFIG.lookahead)
    }
    t.runTo(1 + barSeconds('main') * 2)
    const start = 1 + MUSIC_ENGINE_CONFIG.startDelay
    const expected = [
      ...barNotes('main', 0, start),
      ...barNotes('main', 1, start + barSeconds('main')),
    ].filter((n) => n.at < t.ctx.currentTime)
    expect(t.notes.filter((n) => n.at < t.ctx.currentTime).map(key)).toEqual(expected.map(key))
    // Faded in to the music's level at this volume.
    expect(out()?.value).toBeCloseTo(0.5 * MUSIC_ENGINE_CONFIG.level)
  })

  it('follows the volume live, keeps time silently when muted, and quietens while paused', () => {
    const t = testPlayer()
    const out = musicOut(t.ctx)
    t.player.setVolume(0.4)
    t.player.setMood('calm')
    t.attach()
    t.runTo(1)
    expect(out()?.value).toBeCloseTo(0.4 * MUSIC_ENGINE_CONFIG.level)
    t.player.setPaused(true)
    expect(out()?.value).toBeCloseTo(
      0.4 * MUSIC_ENGINE_CONFIG.level * MUSIC_ENGINE_CONFIG.pausedShare
    )
    t.player.setPaused(false)
    const heard = t.notes.length
    t.player.setVolume(musicGain({ masterVolume: 80, musicVolume: 70, muted: true }))
    expect(out()?.value).toBe(0)
    t.runTo(3)
    expect(t.notes).toHaveLength(heard)
    // Unmuted: it carries on in time, not from the start.
    t.player.setVolume(0.4)
    t.runTo(4.5)
    const later = t.notes.slice(heard)
    expect(later.length).toBeGreaterThan(0)
    expect(later[0]?.at).toBeGreaterThan(3)
  })

  it('fades out for lights out and starts the calm section over at the results', () => {
    const t = testPlayer()
    const out = musicOut(t.ctx)
    t.player.setVolume(1)
    t.player.setMood('intense')
    t.attach()
    t.runTo(2)
    t.player.setMood('silent')
    const fade = out()?.targets.at(-1)
    expect(fade).toEqual({ target: 0, constant: MUSIC_ENGINE_CONFIG.fadeOut })
    const count = t.notes.length
    t.runTo(6)
    expect(t.notes).toHaveLength(count)
    expect(t.player.state.section).toBeNull()

    t.player.setMood('calm')
    t.runTo(6 + barSeconds('calm'))
    const calm = t.notes.slice(count)
    // At the next wake-up, a moment ahead: bar one of the calm section.
    expect(calm[0]?.at).toBeGreaterThan(6)
    expect(calm[0]?.at).toBeLessThanOrEqual(6.03 + MUSIC_ENGINE_CONFIG.startDelay)
    expect(calm.map(key).slice(0, 5)).toEqual(
      barNotes('calm', 0, calm[0]?.at ?? 0)
        .map(key)
        .slice(0, 5)
    )
    expect(t.player.state.section).toBe('calm')
    expect(out()?.value).toBeCloseTo(MUSIC_ENGINE_CONFIG.level)
  })

  it('stops scheduling while the tab is hidden and picks up at a bar line', () => {
    let hidden = false
    const t = testPlayer({ hidden: () => hidden })
    const out = musicOut(t.ctx)
    t.player.setVolume(1)
    t.player.setMood('main')
    t.attach()
    t.runTo(3)
    hidden = true
    t.player.pump()
    expect(out()?.targets.at(-1)?.target).toBe(0)
    const count = t.notes.length
    t.runTo(30)
    expect(t.notes).toHaveLength(count)
    hidden = false
    t.runTo(30 + barSeconds('main'))
    const resumed = t.notes.slice(count)
    expect(resumed[0]?.at).toBeGreaterThan(30)
    expect(resumed[0]?.at).toBeLessThan(30.2)
    expect(t.player.state.audible).toBe(true)
  })

  it('plays every instrument on a Web Audio context without errors', () => {
    const voices: MusicVoice[] = ['lead', 'keys', 'bass', 'tick', 'brush', 'kick']
    for (const voice of voices) {
      const { ctx, created } = fakeContext()
      const note = { at: 0.5, voice, midi: voice === 'bass' ? 41 : 69, length: 0.4, level: 0.5 }
      playMusicNote(
        ctx as unknown as BaseAudioContext,
        ctx.destination as unknown as AudioNode,
        note
      )
      expect(created.length, voice).toBeGreaterThan(2)
    }
  })
})

function dayState(phase: DayPhase, secondsLeft: number | null, tick: number): GameState {
  const game = openGame(1)
  const ticksLeft = secondsLeft === null ? null : secondsToTicks(secondsLeft, CONFIG)
  return { ...game, tick, day: { ...game.day, phase, ticksLeft } }
}

describe('useGameMusic', () => {
  function frames() {
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queue.push(callback)
      return queue.length
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    return () => queue.shift()?.(0)
  }
  afterEach(() => vi.unstubAllGlobals())

  it('starts and stops with the day, and is calm again in the menus', () => {
    const runFrame = frames()
    const t = testPlayer()
    t.player.setVolume(1)
    t.player.setMood('calm')
    t.attach()
    let state = dayState('beforeOpening', null, 10)
    const game = { selfId: 'p1', latestState: () => state } as unknown as PlayableGame
    function Music({ paused }: { paused: boolean }) {
      useGameMusic(game, paused, t.player)
      return null
    }
    const { rerender, unmount } = render(<Music paused={false} />)
    expect(t.player.state.mood).toBe('calm')
    state = dayState('open', 240, 20)
    runFrame()
    expect(t.player.state.mood).toBe('main')
    state = dayState('open', 30, 30)
    runFrame()
    expect(t.player.state.mood).toBe('intense')
    rerender(<Music paused />)
    expect(t.player.state.paused).toBe(true)
    rerender(<Music paused={false} />)
    state = dayState('lightsOut', 6, 40)
    runFrame()
    expect(t.player.state.mood).toBe('silent')
    state = dayState('results', null, 50)
    runFrame()
    expect(t.player.state.mood).toBe('calm')
    state = dayState('open', 200, 60)
    runFrame()
    unmount()
    expect(t.player.state.mood).toBe('calm')
  })

  it('doesn’t restart when a reconnect brings a new game object in the same phase', () => {
    const runFrame = frames()
    const steady = testPlayer()
    const t = testPlayer()
    for (const p of [steady, t]) {
      p.player.setVolume(1)
      p.player.setMood('main')
      p.attach()
    }
    const state = dayState('open', 200, 10)
    const before = { selfId: 'p2', latestState: () => state } as unknown as PlayableGame
    // The new game's first snapshot: the same day a little later.
    const after = {
      selfId: 'p2',
      latestState: () => ({ ...state, tick: 90 }),
    } as unknown as PlayableGame
    function Music({ game }: { game: PlayableGame }) {
      useGameMusic(game, false, t.player)
      return null
    }
    const { rerender, unmount } = render(<Music game={before} />)
    runFrame()
    t.runTo(3)
    steady.runTo(3)
    rerender(<Music game={after} />)
    runFrame()
    t.runTo(10)
    steady.runTo(10)
    expect(t.player.state.section).toBe('main')
    expect(t.notes.map(key)).toEqual(steady.notes.map(key))
    unmount()
  })
})

describe('music in the app', () => {
  it('follows the music volume and mute from Settings, live', () => {
    const settings = createSettingsStore(null)
    const { unmount } = render(<App settings={settings} />)
    const music = pageMusic()
    expect(music.state.volume).toBeCloseTo(musicGain(settings.get()))
    expect(music.state.mood).toBe('calm')
    act(() => settings.update({ musicVolume: 30 }))
    expect(music.state.volume).toBeCloseTo(musicGain(settings.get()))
    act(() => settings.update({ muted: true }))
    expect(music.state.volume).toBe(0)
    unmount()
  })
})

describe('music player stalls', () => {
  it('never schedules a note in the past after a short main-thread stall', () => {
    for (const stall of [0.13, 0.2, 0.25, 0.3]) {
      const t = testPlayer()
      t.player.setVolume(1)
      t.player.setMood('intense')
      t.attach()
      t.runTo(2)
      const late: MusicNote[] = []
      /** One wake-up `step` seconds after the last: its new notes must all be still to come. */
      const wake = (step: number) => {
        t.ctx.currentTime = Math.round((t.ctx.currentTime + step) * 1000) / 1000
        const before = t.notes.length
        t.player.pump()
        late.push(...t.notes.slice(before).filter((n) => n.at < t.ctx.currentTime))
      }
      // The timer doesn't run for `stall` seconds, then carries on.
      wake(stall)
      while (t.ctx.currentTime < 6) wake(0.025)
      expect(late, `stall ${stall}`).toEqual([])
      expect(t.notes.at(-1)?.at).toBeGreaterThan(5.5)
    }
  })
})
