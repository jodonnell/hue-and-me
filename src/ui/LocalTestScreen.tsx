import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { GameViewOptions } from '@/src/render'
import { createKeyboardInput, createLocalGame } from '@/src/session'
import { CONFIG } from '@/src/sim'
import { ColorBook } from './ColorBook'
import { PlayerHudPanel } from './PlayerHudPanel'
import { ProductionPanels } from './ProductionPanels'
import { MovementKeys } from './MovementKeys'
import { mainKeyLabel, movementKeyGroups } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'
import { ShortcutHints } from './ShortcutHints'
import { SpawnCustomerButton } from './SpawnCustomerButton'
import { useGameCanvas } from './useGameCanvas'

interface LocalTestScreenProps {
  /** Default "Local Test" (the dev menu entry); `?solo` calls it "Solo". */
  title?: string
  onBack: () => void
}

const PLAYER_NAMES = { p1: 'You', p2: 'Partner' }

/** The debug restock button: in `vite dev`, or with `CONFIG.debug.restock`. */
const SHOW_RESTOCK = import.meta.env.DEV || CONFIG.debug.restock
/** The debug "Spawn customer" button: in `vite dev`, or with `CONFIG.debug.spawnCustomer`. */
const SHOW_SPAWN_CUSTOMER = import.meta.env.DEV || CONFIG.debug.spawnCustomer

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
  const layout = useKeyLayout()
  const { hostRef, error } = useGameCanvas(options, input)
  // The color book (Tab): play goes on while it's open.
  const [bookOpen, setBookOpen] = useState(false)
  const toggleBook = useCallback(() => setBookOpen((open) => !open), [])
  const closeBook = useCallback(() => setBookOpen(false), [])
  const panelOpen = hud.mixer !== null || hud.sheenPicker !== null
  const keysActive = !error && !panelOpen

  useEffect(() => {
    game.start()
    return () => game.stop()
  }, [game])

  const interactKey = mainKeyLabel(bindings, 'interact', layout)
  const placeKey = mainKeyLabel(bindings, 'pickUpPlace', layout)

  return (
    <main className="local-test">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      <section className="local-test-hud" aria-labelledby="local-test-title">
        <h1 id="local-test-title">{title}</h1>
        <p>
          Walk with <MovementKeys groups={movementKeyGroups(bindings, layout)} />.{' '}
          <kbd>{interactKey}</kbd> takes an empty can, chooses its sheen, opens the mixer, puts a
          lid on (hold it to hammer) or throws a can away; <kbd>{placeKey}</kbd> picks up and puts
          down. Your partner stands still.
        </p>
        <div className="hud-buttons">
          {SHOW_RESTOCK && (
            <button type="button" className="small-button" onClick={game.restock}>
              Restock (debug)
            </button>
          )}
          {SHOW_SPAWN_CUSTOMER && <SpawnCustomerButton onSpawn={game.spawnCustomer} />}
          <button type="button" className="back-button" onClick={onBack}>
            Back to menu
          </button>
        </div>
      </section>
      <PlayerHudPanel name={PLAYER_NAMES.p1} hud={hud} bindings={bindings} />
      <ProductionPanels hud={hud} game={game} input={input} bindings={bindings} />
      {bookOpen && (
        <ColorBook
          unlocks={hud.unlocks}
          bindings={bindings}
          onClose={closeBook}
          escActive={keysActive}
          searchEnabled={!panelOpen}
        />
      )}
      <ShortcutHints
        bindings={bindings}
        active={keysActive}
        onRecipeBook={toggleBook}
        recipeBookOpen={bookOpen}
      />
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
