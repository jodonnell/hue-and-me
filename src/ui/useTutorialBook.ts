import { useEffect, useRef } from 'react'
import type { PlayableGame, TutorialHud } from '@/src/session'
import { useSettingsStore } from './settingsContext'

/** How often the book press is sent again until the sim counts it (ms). */
const RESEND_MS = 1000

/**
 * Tells the sim when this player opens their color book at the tutorial's color book step (the
 * book is local, so the sim can't see it). Once the book has been opened at that step, the press
 * is sent again every second until this player shows as done, so a press lost on the way (a
 * pause, a dropped input) can't leave the step waiting for ever.
 */
export function useTutorialBook(
  game: Pick<PlayableGame, 'sendPanel'>,
  tutorial: TutorialHud | null,
  bookOpen: boolean
): void {
  const pending =
    tutorial !== null &&
    tutorial.step === 'colorBook' &&
    tutorial.selfTakesPart &&
    !tutorial.selfDone
  const bookRef = useRef(bookOpen)
  const openedRef = useRef(false)
  useEffect(() => {
    bookRef.current = bookOpen
  }, [bookOpen])
  useEffect(() => {
    if (!pending) {
      openedRef.current = false
      return
    }
    const send = () => {
      if (bookRef.current) openedRef.current = true
      if (openedRef.current) {
        game.sendPanel({ kind: 'tutorial', command: { kind: 'book', step: 'colorBook' } })
      }
    }
    send()
    const timer = window.setInterval(send, RESEND_MS)
    return () => window.clearInterval(timer)
  }, [game, pending, bookOpen])
}

/**
 * Remembers in this browser's settings that the tutorial was played (whichever way it started:
 * the main menu, a lobby, `?tutorial`), so the main menu stops suggesting it.
 */
export function useMarkTutorialSeen(playing: boolean): void {
  const store = useSettingsStore()
  useEffect(() => {
    if (playing && !store.get().tutorialSeen) store.update({ tutorialSeen: true })
  }, [store, playing])
}
