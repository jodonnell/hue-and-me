import type { SoundCueKind, SoundOutput } from '@/src/session'
import { SOUND_RECIPES } from './soundRecipes'

/*
 * The page's sound output: one Web Audio context for the whole page (browsers allow only a few),
 * made and resumed on the player's first pointer or key press (autoplay rules: no context is
 * even created before then, so the browser has nothing to warn about). Sounds asked for before
 * that are dropped, not queued. Every voice goes through the effects volume and a compressor,
 * so several at once never clip.
 */

/** Numbers for the Web Audio output. */
export const SOUND_ENGINE_CONFIG = {
  /** Events that count as the user's first gesture (and resume a context the browser paused). */
  gestures: ['pointerdown', 'keydown', 'touchend', 'mousedown'] as readonly string[],
  /**
   * Overall level: the recipes peak well below full scale (so several can overlap); this lifts
   * them to a comfortable loudness at the default volumes. The compressor catches overlaps.
   */
  level: 2,
  /** The output limiter (dB, ratio, seconds): catches overlapping peaks only. */
  limiter: { threshold: -6, knee: 3, ratio: 8, attack: 0.003, release: 0.15 },
  /** Most sounds playing at once; more are dropped until one ends. */
  maxVoices: 12,
  /** Seconds a volume change takes to settle (no clicks). */
  volumeSmoothing: 0.03,
  /** Seconds ahead a sound is scheduled, so its first envelope point isn't in the past. */
  lookahead: 0.005,
} as const

/** The bit of a Web Audio context the engine uses (a real `AudioContext`, or a test's fake). */
export interface EngineContext {
  readonly state: string
  readonly currentTime: number
  readonly destination: AudioNode
  resume(): Promise<void>
  createGain(): GainNode
  createDynamicsCompressor(): DynamicsCompressorNode
}

/** The page's audio once it exists: the context and the limiter other sounds (music) feed. */
export interface EngineAudio {
  ctx: EngineContext
  bus: AudioNode
}

export interface SoundEngine extends SoundOutput {
  /** Whether the context is running (after the first gesture). */
  readonly running: boolean
  /** Calls `listener` once the context exists (at once if it already does). */
  whenAudio(listener: (audio: EngineAudio) => void): void
  /** Stops listening for gestures (tests). */
  dispose(): void
}

export interface SoundEngineOptions {
  /** Where gestures are listened for (the window). */
  target: EventTarget
  /** Makes the context, or `null` where there's no Web Audio. Called on the first gesture. */
  createContext: () => EngineContext | null
  /** Plays a sound on the context (the recipes; tests pass a recorder). */
  playRecipe?: (ctx: EngineContext, out: AudioNode, kind: SoundCueKind, at: number) => number
}

function recipePlayer(ctx: EngineContext, out: AudioNode, kind: SoundCueKind, at: number) {
  return SOUND_RECIPES[kind]({ ctx: ctx as unknown as BaseAudioContext, out, t: at })
}

export function createSoundEngine({
  target,
  createContext,
  playRecipe = recipePlayer,
}: SoundEngineOptions): SoundEngine {
  let ctx: EngineContext | null = null
  let master: GainNode | null = null
  let volume = 0
  let unavailable = false
  /** When each playing voice ends (context seconds). */
  let voices: number[] = []
  let audio: EngineAudio | null = null
  const waiting: ((audio: EngineAudio) => void)[] = []

  const start = () => {
    if (!ctx && !unavailable) {
      try {
        ctx = createContext()
      } catch {
        ctx = null
      }
      if (!ctx) {
        unavailable = true
        return
      }
      master = ctx.createGain()
      master.gain.value = volume * SOUND_ENGINE_CONFIG.level
      // A limiter rather than a squasher: only peaks from several sounds at once are pulled in,
      // so the sounds keep their levels against each other.
      const compressor = ctx.createDynamicsCompressor()
      const { threshold, knee, ratio, attack, release } = SOUND_ENGINE_CONFIG.limiter
      compressor.threshold.value = threshold
      compressor.knee.value = knee
      compressor.ratio.value = ratio
      compressor.attack.value = attack
      compressor.release.value = release
      master.connect(compressor)
      compressor.connect(ctx.destination)
      const made: EngineAudio = { ctx, bus: compressor }
      audio = made
      for (const listener of waiting.splice(0)) listener(made)
    }
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {})
  }
  const options = { capture: true, passive: true }
  for (const type of SOUND_ENGINE_CONFIG.gestures) target.addEventListener(type, start, options)

  return {
    get running() {
      return ctx?.state === 'running'
    },
    whenAudio(listener) {
      if (audio) listener(audio)
      else waiting.push(listener)
    },
    setVolume(gain) {
      volume = Math.max(0, gain)
      if (ctx && master) {
        const level = volume * SOUND_ENGINE_CONFIG.level
        master.gain.setTargetAtTime(level, ctx.currentTime, SOUND_ENGINE_CONFIG.volumeSmoothing)
      }
    },
    play(kind, loudness) {
      if (!ctx || !master || ctx.state !== 'running' || volume <= 0 || loudness <= 0) return
      const now = ctx.currentTime
      voices = voices.filter((end) => end > now)
      if (voices.length >= SOUND_ENGINE_CONFIG.maxVoices) return
      const voice = ctx.createGain()
      voice.gain.value = loudness
      voice.connect(master)
      const at = now + SOUND_ENGINE_CONFIG.lookahead
      const length = playRecipe(ctx, voice, kind, at)
      voices.push(at + length)
      // Let the voice go once it's over (its own nodes stop by themselves).
      setTimeout(() => voice.disconnect(), (length + 0.25) * 1000)
    },
    dispose() {
      for (const type of SOUND_ENGINE_CONFIG.gestures) {
        target.removeEventListener(type, start, options)
      }
    },
  }
}

let page: SoundEngine | null = null

/**
 * The page's engine, made on first use: listens for the first gesture from then on, so call it
 * early (the app does at start) for the menu click that starts a game to count.
 */
export function pageSoundEngine(): SoundEngine {
  if (!page) {
    page = createSoundEngine({
      target: window,
      createContext: () => {
        const Context =
          window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        return Context ? new Context() : null
      },
    })
  }
  return page
}
