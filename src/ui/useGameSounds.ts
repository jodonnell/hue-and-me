import { useEffect } from 'react'
import {
  createSoundDirector,
  effectsGain,
  type PlayableGame,
  type SoundCueKind,
  type SoundOutput,
} from '@/src/session'
import { useSettingsStore } from './settingsContext'
import { pageSoundEngine } from './soundEngine'

/** `vite dev` only: the sounds played lately, for browser scripts (no ears in a test run). */
export interface SoundLogEntry {
  kind: SoundCueKind
  volume: number
  /** The effects volume then (0 when muted). */
  gain: number
  /** Whether the audio was running (false before the first gesture: nothing was heard). */
  running: boolean
  at: number
}

const SOUND_LOG_SIZE = 200

type SoundWindow = Window & {
  __hueSounds?: SoundLogEntry[]
  __hueAudio?: () => { running: boolean }
}

/**
 * Plays `game`'s sound effects while the component is mounted: each animation frame, the
 * game's newest state and pings board go to a sound director (see `sounds.ts`) at this browser's
 * effects volume (master × effects, silent when muted), read every frame so changes apply at
 * once. `output` defaults to the page's Web Audio engine.
 */
export function useGameSounds(game: PlayableGame, output?: SoundOutput) {
  const settings = useSettingsStore()
  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return
    const engine = output ?? pageSoundEngine()
    let gain = 0
    let sink: SoundOutput = engine
    if (import.meta.env.DEV && !output) {
      const automation = window as SoundWindow
      const log = (automation.__hueSounds ??= [])
      automation.__hueAudio = () => ({ running: pageSoundEngine().running })
      sink = {
        setVolume: (value) => engine.setVolume(value),
        play(kind, volume) {
          log.push({ kind, volume, gain, running: pageSoundEngine().running, at: Date.now() })
          if (log.length > SOUND_LOG_SIZE) log.splice(0, log.length - SOUND_LOG_SIZE)
          engine.play(kind, volume)
        },
      }
    }
    const director = createSoundDirector({ output: sink, selfId: game.selfId })
    let frame = 0
    const step = () => {
      // The next frame first, so one bad frame can't end the sound for good.
      frame = requestAnimationFrame(step)
      try {
        gain = effectsGain(settings.get())
        director.update({
          state: game.latestState(),
          signals: game.signals.getFeed(),
          gain,
          now: performance.now(),
        })
      } catch (error) {
        if (import.meta.env.DEV) console.error('Sound effects frame failed', error)
      }
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [game, output, settings])
}
