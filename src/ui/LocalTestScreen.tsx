import { useEffect, useRef, useState } from 'react'
import { mountGameView } from '@/src/render'
import { createKeyboardTracker, createLocalGame, screenDirectionToInput } from '@/src/session'

interface LocalTestScreenProps {
  onBack: () => void
}

/**
 * Dev-only: runs the simulation in this browser with one keyboard-controlled player, so
 * rendering and movement can be tried without networking. Loaded lazily, so PixiJS stays out of
 * the menu (and out of jsdom tests).
 */
export default function LocalTestScreen({ onBack }: LocalTestScreenProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const keyboard = createKeyboardTracker(window)
    const game = createLocalGame({
      readInput: () => {
        const { x, y } = keyboard.direction()
        return screenDirectionToInput(x, y)
      },
    })
    const view = mountGameView(host, {
      source: game,
      playerNames: { p1: 'You', p2: 'Partner' },
    })
    let active = true
    view.ready.catch((reason: unknown) => {
      if (!active) return
      const detail = reason instanceof Error ? reason.message : String(reason)
      setError(`The game view could not start (${detail}). WebGL may be unavailable.`)
    })
    game.start()
    return () => {
      active = false
      view.destroy()
      game.stop()
      keyboard.dispose()
    }
  }, [])

  return (
    <main className="local-test">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      <section className="local-test-hud" aria-labelledby="local-test-title">
        <h1 id="local-test-title">Local Test</h1>
        <p>Walk with WASD or the arrow keys. Your partner stands still.</p>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
