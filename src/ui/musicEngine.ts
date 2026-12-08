import {
  createMusicSequencer,
  type MusicMood,
  type MusicNote,
  type MusicSection,
  type MusicSequencer,
} from '@/src/session'
import { playMusicNote } from './musicInstruments'
import { pageSoundEngine, type EngineAudio, type EngineContext } from './soundEngine'

/*
 * The page's music: one player for the whole page, so it carries on from screen to screen (and
 * across a reconnect, when a new game object takes over the same section). Screens say what
 * should play (`setMood`); a lookahead scheduler on the audio clock asks the sequencer (session)
 * for the next notes every `intervalMs` and schedules them `lookahead` seconds ahead, so timer
 * jitter never reaches the beat. It plays through the sound engine's context and limiter, after
 * the first gesture like the effects. While the tab is hidden it stops scheduling and fades out
 * (as the effects go quiet), and picks up at the next bar when the tab comes back. While the game
 * is paused it keeps playing, quieter.
 */

/** Numbers for the music player. */
export const MUSIC_ENGINE_CONFIG = {
  /** How often the scheduler wakes (ms). */
  intervalMs: 25,
  /** How far ahead notes are scheduled (s): more than a wake-up's jitter. */
  lookahead: 0.12,
  /** After a start or a pause in scheduling, the first notes come this far ahead (s). */
  startDelay: 0.06,
  /** The music's overall level at full music volume: kept well under the effects. */
  level: 0.5,
  /** Share of the level while the game is paused. */
  pausedShare: 0.4,
  /** Time constants (s) for fading out (lights out, hidden tab), in, and volume changes. */
  fadeOut: 0.35,
  fadeIn: 0.04,
  volumeSmoothing: 0.03,
} as const

export interface MusicPlayerState {
  /** What screens asked for. */
  mood: MusicMood
  /** What's playing (`null`: silent, or no audio yet). */
  section: MusicSection | null
  paused: boolean
  /** The music volume (`musicGain`). */
  volume: number
  /** Whether the audio is running and the tab visible. */
  audible: boolean
}

export interface MusicPlayer {
  /** What should play: changes at the next bar line; the same mood again changes nothing. */
  setMood(mood: MusicMood): void
  /** The game is paused: keep playing, quieter. */
  setPaused(paused: boolean): void
  /** The music's loudness (0..1, `musicGain`); 0 silences it. */
  setVolume(gain: number): void
  /** Starts playing through `audio` (the sound engine's, once it exists). */
  attach(audio: EngineAudio): void
  /** Schedules what's due (the timer calls it; tests call it directly). */
  pump(): void
  readonly state: MusicPlayerState
  /** Stops the timer and lets the audio go (tests, dev reloads). */
  dispose(): void
}

export interface MusicPlayerOptions {
  /** Runs `tick` every `ms`; returns a function that stops it. */
  every?: (tick: () => void, ms: number) => () => void
  /** Whether the page is hidden. */
  hidden?: () => boolean
  /** Plays a note (the instruments; tests pass a recorder). */
  playNote?: (ctx: EngineContext, out: AudioNode, note: MusicNote) => void
}

const defaultEvery = (tick: () => void, ms: number) => {
  const id = setInterval(tick, ms)
  return () => clearInterval(id)
}

export function createMusicPlayer({
  every = defaultEvery,
  hidden = () => false,
  playNote = (ctx, out, note) => playMusicNote(ctx as unknown as BaseAudioContext, out, note),
}: MusicPlayerOptions = {}): MusicPlayer {
  const sequencer: MusicSequencer = createMusicSequencer()
  let mood: MusicMood = 'silent'
  let paused = false
  let volume = 0
  let audio: { ctx: EngineContext; out: GainNode } | null = null
  let stopTimer: (() => void) | null = null
  /** Notes are scheduled up to here (context seconds). */
  let scheduledUntil = 0
  let level: number | null = null
  let audible = false

  const audibleNow = () => !!audio && audio.ctx.state === 'running' && !hidden()

  const applyLevel = () => {
    if (!audio) return
    const quiet = !audible || mood === 'silent'
    const target = quiet
      ? 0
      : volume * MUSIC_ENGINE_CONFIG.level * (paused ? MUSIC_ENGINE_CONFIG.pausedShare : 1)
    if (target === level) return
    const { fadeOut, fadeIn, volumeSmoothing } = MUSIC_ENGINE_CONFIG
    const constant = quiet ? fadeOut : level === 0 || level === null ? fadeIn : volumeSmoothing
    audio.out.gain.setTargetAtTime(target, audio.ctx.currentTime, constant)
    level = target
  }

  const schedule = () => {
    if (!audio) return
    audible = audibleNow()
    applyLevel()
    if (!audible) return
    const { ctx, out } = audio
    const now = ctx.currentTime
    // Carry on from where the last notes ended; from silence or after a gap, start just ahead.
    const carryOn = sequencer.section !== null && scheduledUntil >= now
    const from = carryOn ? scheduledUntil : now + MUSIC_ENGINE_CONFIG.startDelay
    const until = now + MUSIC_ENGINE_CONFIG.lookahead
    if (until <= from) return
    const notes = sequencer.schedule(from, until)
    scheduledUntil = until
    // Muted: the music keeps time silently, so unmuting carries on where it would be.
    if (level === 0) return
    for (const note of notes) {
      try {
        playNote(ctx, out, note)
      } catch {
        // One bad note never stops the music.
      }
    }
  }

  const pump = () => {
    try {
      schedule()
    } catch (error) {
      // One bad wake-up never stops the music.
      if (import.meta.env.DEV) console.error('Music scheduling failed', error)
    }
  }

  return {
    setMood(next) {
      if (next === mood) return
      mood = next
      sequencer.want(next)
      applyLevel()
    },
    setPaused(next) {
      if (next === paused) return
      paused = next
      applyLevel()
    },
    setVolume(gain) {
      volume = Math.max(0, gain)
      applyLevel()
    },
    attach({ ctx, bus }) {
      if (audio) return
      const out = ctx.createGain()
      out.gain.value = 0
      out.connect(bus)
      audio = { ctx, out }
      level = 0
      stopTimer = every(pump, MUSIC_ENGINE_CONFIG.intervalMs)
      pump()
    },
    pump,
    get state() {
      return { mood, section: sequencer.section, paused, volume, audible }
    },
    dispose() {
      stopTimer?.()
      stopTimer = null
      audio?.out.disconnect()
    },
  }
}

let page: MusicPlayer | null = null

type MusicWindow = Window & {
  __hueMusic?: () => MusicPlayerState
  /** `vite dev` only: notes played so far, per instrument (no ears in a browser script). */
  __hueMusicNotes?: Partial<Record<MusicNote['voice'], number>>
}

/**
 * The page's music player, made on first use: calm until a game screen says otherwise, and
 * starting with the sound engine on the first gesture. The app makes it at start.
 */
export function pageMusic(): MusicPlayer {
  if (!page) {
    const automation = window as MusicWindow
    const counts: MusicWindow['__hueMusicNotes'] = {}
    const player = createMusicPlayer({
      hidden: () => document.visibilityState === 'hidden',
      playNote: (ctx, out, note) => {
        if (import.meta.env.DEV) counts[note.voice] = (counts[note.voice] ?? 0) + 1
        playMusicNote(ctx as unknown as BaseAudioContext, out, note)
      },
    })
    player.setMood('calm')
    pageSoundEngine().whenAudio((audio) => player.attach(audio))
    // Fade out at once when the tab is hidden, and pick up when it's back.
    const onVisibility = () => player.pump()
    document.addEventListener('visibilitychange', onVisibility)
    if (import.meta.env.DEV) {
      automation.__hueMusic = () => player.state
      automation.__hueMusicNotes = counts
    }
    page = player
    // `vite dev` reloads: the old player stops rather than play on beside the new one.
    import.meta.hot?.dispose(() => {
      player.dispose()
      document.removeEventListener('visibilitychange', onVisibility)
      page = null
    })
  }
  return page
}
