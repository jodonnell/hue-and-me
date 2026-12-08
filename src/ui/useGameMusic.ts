import { useEffect } from 'react'
import { musicMood, type PlayableGame } from '@/src/session'
import { pageMusic, type MusicPlayer } from './musicEngine'

/**
 * Sets the page's music from `game` while the component is mounted: each animation frame, the
 * section for the game's newest state (`musicMood`: the day's phase and timer, the same on both
 * screens), quieter while `paused`. When the screen goes (back to the menus) the calm section
 * returns. A new game object (a reconnect) in the same phase changes nothing, so the music
 * carries on. `game` is `null` once the game is over (the room ended): calm again. `player`
 * defaults to the page's.
 */
export function useGameMusic(game: PlayableGame | null, paused: boolean, player?: MusicPlayer) {
  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return
    const music = player ?? pageMusic()
    if (!game) {
      music.setMood('calm')
      return
    }
    let frame = 0
    const step = () => {
      frame = requestAnimationFrame(step)
      try {
        music.setMood(musicMood(game.latestState()))
      } catch (error) {
        if (import.meta.env.DEV) console.error('Music frame failed', error)
      }
    }
    step()
    return () => {
      cancelAnimationFrame(frame)
      music.setMood('calm')
    }
  }, [game, player])

  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return
    const music = player ?? pageMusic()
    music.setPaused(paused)
    return () => music.setPaused(false)
  }, [paused, player])
}
