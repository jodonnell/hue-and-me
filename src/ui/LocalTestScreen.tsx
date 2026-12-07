import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { mountGameView } from '@/src/render'
import {
  DEFAULT_KEY_BINDINGS,
  createKeyboardInput,
  createKeyboardTracker,
  createLocalGame,
} from '@/src/session'
import { PlayerHudPanel } from './PlayerHudPanel'
import { keyLabel } from './prompts'

interface LocalTestScreenProps {
  onBack: () => void
}

const PLAYER_NAMES = { p1: 'You', p2: 'Partner' }

/**
 * Dev-only: runs the simulation in this browser with one keyboard-controlled player, so
 * rendering, movement and carrying can be tried without networking. Loaded lazily, so PixiJS
 * stays out of the menu (and out of jsdom tests).
 */
export default function LocalTestScreen({ onBack }: LocalTestScreenProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  // Created once; the effect plugs the keyboard in and starts and stops the game (twice under
  // StrictMode, which is fine).
  const [{ game, input }] = useState(() => {
    const input = createKeyboardInput()
    return { game: createLocalGame({ readInput: input.read }), input }
  })
  const hud = useSyncExternalStore(game.subscribe, game.getHud)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const keyboard = createKeyboardTracker(window)
    input.plug(keyboard)
    const view = mountGameView(host, { source: game, playerNames: PLAYER_NAMES })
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
      input.plug(null)
    }
  }, [game, input])

  const interactKey = keyLabel(DEFAULT_KEY_BINDINGS.interact[0])
  const placeKey = keyLabel(DEFAULT_KEY_BINDINGS.pickUpPlace[0])

  return (
    <main className="local-test">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      <section className="local-test-hud" aria-labelledby="local-test-title">
        <h1 id="local-test-title">Local Test</h1>
        <p>
          Walk with WASD or the arrow keys. {interactKey} takes a can from the base supply or throws
          one away; {placeKey} picks up and puts down. Your partner stands still.
        </p>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
      <PlayerHudPanel name={PLAYER_NAMES.p1} hud={hud} bindings={DEFAULT_KEY_BINDINGS} />
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
