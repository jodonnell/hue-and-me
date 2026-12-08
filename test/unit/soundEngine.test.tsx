import { render } from '@testing-library/react'
import {
  SOUND_CONFIG,
  createSettingsStore,
  createSignalChannel,
  type PlayableGame,
  type SoundCueKind,
  type SoundOutput,
} from '@/src/session'
import type { Customer, GameState } from '@/src/sim'
import { SettingsContext } from '@/src/ui/settingsContext'
import { SOUND_ENGINE_CONFIG, createSoundEngine, type EngineContext } from '@/src/ui/soundEngine'
import { SOUND_RECIPES } from '@/src/ui/soundRecipes'
import { useGameSounds } from '@/src/ui/useGameSounds'
import { openGame } from './simHelpers'

/** An audio parameter that keeps its value and records automation. */
function fakeParam(value = 1) {
  return {
    value,
    setValueAtTime(v: number) {
      this.value = v
      return this
    },
    exponentialRampToValueAtTime(v: number) {
      if (!(v > 0)) throw new Error('exponential ramps need a positive target')
      return this
    },
    setTargetAtTime(v: number) {
      this.value = v
      return this
    },
  }
}

/** Enough of a Web Audio context to run the engine and every recipe. */
function fakeContext() {
  const created: string[] = []
  const node = (kind: string, extra: object = {}) => {
    created.push(kind)
    return {
      connect: () => {},
      disconnect: () => {},
      start: () => {},
      stop: () => {},
      ...extra,
    }
  }
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    sampleRate: 8000,
    destination: node('destination'),
    resumed: 0,
    resume() {
      this.resumed++
      this.state = 'running'
      return Promise.resolve()
    },
    createGain: () => node('gain', { gain: fakeParam() }),
    createDynamicsCompressor: () =>
      node('compressor', {
        threshold: fakeParam(),
        knee: fakeParam(),
        ratio: fakeParam(),
        attack: fakeParam(),
        release: fakeParam(),
      }),
    createOscillator: () => node('oscillator', { type: 'sine', frequency: fakeParam(440) }),
    createBufferSource: () => node('noise', { buffer: null, loop: false }),
    createBiquadFilter: () =>
      node('filter', { type: 'lowpass', Q: fakeParam(), frequency: fakeParam(350) }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length)
      return { getChannelData: () => data }
    },
  }
  return { ctx, created }
}

describe('sound engine (Web Audio output)', () => {
  it('makes no audio context before the first gesture, and starts on one', () => {
    const target = new EventTarget()
    const { ctx } = fakeContext()
    const createContext = vi.fn(() => ctx as unknown as EngineContext)
    const recipes: SoundCueKind[] = []
    const engine = createSoundEngine({
      target,
      createContext,
      playRecipe: (_ctx, _out, kind) => {
        recipes.push(kind)
        return 0.1
      },
    })
    engine.setVolume(0.5)
    engine.play('doorBell', 1)
    expect(createContext).not.toHaveBeenCalled()
    expect(engine.running).toBe(false)
    expect(recipes).toEqual([])

    target.dispatchEvent(new Event('keydown'))
    expect(createContext).toHaveBeenCalledTimes(1)
    expect(ctx.resumed).toBe(1)
    expect(engine.running).toBe(true)
    // What was asked for before the gesture isn't played late.
    expect(recipes).toEqual([])
    engine.play('doorBell', 1)
    expect(recipes).toEqual(['doorBell'])

    // Muted or silent: nothing is even built.
    engine.setVolume(0)
    engine.play('sale', 1)
    expect(recipes).toEqual(['doorBell'])

    // Another gesture doesn't make a second context.
    target.dispatchEvent(new Event('pointerdown'))
    expect(createContext).toHaveBeenCalledTimes(1)
    engine.dispose()
  })

  it('caps how many sounds play at once', () => {
    const target = new EventTarget()
    const { ctx } = fakeContext()
    let played = 0
    const engine = createSoundEngine({
      target,
      createContext: () => ctx as unknown as EngineContext,
      playRecipe: () => {
        played++
        return 1
      },
    })
    target.dispatchEvent(new Event('pointerdown'))
    engine.setVolume(1)
    for (let i = 0; i < SOUND_ENGINE_CONFIG.maxVoices + 5; i++) engine.play('pour', 1)
    expect(played).toBe(SOUND_ENGINE_CONFIG.maxVoices)
    ctx.currentTime = 2
    engine.play('pour', 1)
    expect(played).toBe(SOUND_ENGINE_CONFIG.maxVoices + 1)
    engine.dispose()
  })

  it('stays silent where there is no Web Audio', () => {
    const target = new EventTarget()
    const engine = createSoundEngine({ target, createContext: () => null })
    target.dispatchEvent(new Event('keydown'))
    engine.setVolume(1)
    expect(() => engine.play('sale', 1)).not.toThrow()
    expect(engine.running).toBe(false)
    engine.dispose()
  })

  it('has a short recipe for every sound', () => {
    for (const kind of Object.keys(SOUND_CONFIG.cues) as SoundCueKind[]) {
      const { ctx, created } = fakeContext()
      const length = SOUND_RECIPES[kind]({
        ctx: ctx as unknown as BaseAudioContext,
        out: ctx.destination as unknown as AudioNode,
        t: 0,
      })
      expect(length, kind).toBeGreaterThan(0.02)
      expect(length, kind).toBeLessThanOrEqual(1.2)
      expect(created.length, kind).toBeGreaterThan(2)
    }
  })
})

describe('useGameSounds', () => {
  it('plays a game’s sounds each frame at this browser’s volume', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    let state: GameState = { ...openGame(1), tick: 10 }
    const game = {
      selfId: 'p1',
      latestState: () => state,
      signals: createSignalChannel({ selfId: 'p1', now: () => 0 }).board,
    } as unknown as PlayableGame
    const played: { kind: SoundCueKind; volume: number }[] = []
    const volumes: number[] = []
    const output: SoundOutput = {
      setVolume: (gain) => volumes.push(gain),
      play: (kind, volume) => played.push({ kind, volume }),
    }
    const settings = createSettingsStore(null)
    settings.update({ masterVolume: 100, effectsVolume: 50 })
    function Sounds() {
      useGameSounds(game, output)
      return null
    }
    const { unmount } = render(
      <SettingsContext.Provider value={settings}>
        <Sounds />
      </SettingsContext.Provider>
    )
    const runFrame = () => frames.shift()?.(0)
    const customer: Customer = {
      id: 'customer-1',
      look: 0,
      x: 0,
      y: 0,
      tile: { x: 0, y: 0 },
      facingX: 0,
      facingY: 0,
      moving: false,
      phase: 'queueing',
      patience: 900,
      patienceTotal: 900,
      ordering: null,
      orderNumber: null,
      waitSpot: null,
      collectSpot: null,
      exit: null,
      orderSize: 1,
    }
    state = { ...state, tick: 11, customers: [customer] }
    runFrame()
    expect(played.map((p) => p.kind)).toEqual(['doorBell'])
    expect(volumes).toEqual([0.25])

    settings.update({ muted: true })
    runFrame()
    expect(volumes).toEqual([0.25, 0])
    unmount()
    vi.unstubAllGlobals()
  })
})
