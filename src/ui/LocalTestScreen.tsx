import { useEffect, useState, useSyncExternalStore } from 'react'
import type { GameViewOptions } from '@/src/render'
import { createKeyboardInput, createLocalGame } from '@/src/session'
import { PlayerHudPanel } from './PlayerHudPanel'
import { mainKeyLabel, movementKeysText } from './prompts'
import { useSettings } from './settingsContext'
import { ShortcutHints } from './ShortcutHints'
import { useGameCanvas } from './useGameCanvas'

interface LocalTestScreenProps {
  /** Default "Local Test" (the dev menu entry); `?solo` calls it "Solo". */
  title?: string
  onBack: () => void
}

const PLAYER_NAMES = { p1: 'You', p2: 'Partner' }

/**
 * Runs the simulation in this browser with one keyboard-controlled player, so rendering,
 * movement and carrying can be tried without networking: the dev menu's Local Test, and `?solo`
 * in every build. Loaded lazily, so PixiJS stays out of the menu (and out of jsdom tests).
 */
export default function LocalTestScreen({ title = 'Local Test', onBack }: LocalTestScreenProps) {
  // Created once; the effects plug the keyboard in and start and stop the game (twice under
  // StrictMode, which is fine).
  const [{ game, input, options }] = useState(() => {
    const input = createKeyboardInput()
    const game = createLocalGame({ readInput: input.read })
    const options: GameViewOptions = { source: game, playerNames: PLAYER_NAMES }
    return { game, input, options }
  })
  const hud = useSyncExternalStore(game.subscribe, game.getHud)
  const { bindings } = useSettings()
  const { hostRef, error } = useGameCanvas(options, input)

  useEffect(() => {
    game.start()
    return () => game.stop()
  }, [game])

  const interactKey = mainKeyLabel(bindings, 'interact')
  const placeKey = mainKeyLabel(bindings, 'pickUpPlace')

  return (
    <main className="local-test">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      <section className="local-test-hud" aria-labelledby="local-test-title">
        <h1 id="local-test-title">{title}</h1>
        <p>
          Walk with {movementKeysText(bindings)}. {interactKey} takes an empty can from the can
          supply or throws one away; {placeKey} picks up and puts down. Your partner stands still.
        </p>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
      <PlayerHudPanel name={PLAYER_NAMES.p1} hud={hud} bindings={bindings} />
      <ShortcutHints bindings={bindings} active={!error} />
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
