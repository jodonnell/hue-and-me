import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { GameViewOptions } from '@/src/render'
import { createKeyboardInput, createLocalGame } from '@/src/session'
import { CONFIG, type Config } from '@/src/sim'
import { ColorBook } from './ColorBook'
import { PlayerHudPanel } from './PlayerHudPanel'
import { ProductionPanels } from './ProductionPanels'
import { MovementKeys } from './MovementKeys'
import { OrdersPanel, TicketStrip } from './OrderTickets'
import { mainKeyLabel, movementKeyGroups } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'
import { ShortcutHints } from './ShortcutHints'
import { SpawnCustomerButton } from './SpawnCustomerButton'
import { useGameCanvas } from './useGameCanvas'
import { useGameOverlays } from './useGameOverlays'

interface LocalTestScreenProps {
  /** Default "Local Test" (the dev menu entry); `?solo` calls it "Solo". */
  title?: string
  /** The game's config (`vite dev` can change the order size). Default `CONFIG`. */
  config?: Config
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
export default function LocalTestScreen({
  title = 'Local Test',
  config = CONFIG,
  onBack,
}: LocalTestScreenProps) {
  // Created once; the effects plug the keyboard in and start and stop the game (twice under
  // StrictMode, which is fine).
  const [{ game, input, options }] = useState(() => {
    const input = createKeyboardInput()
    const game = createLocalGame({ readInput: input.read, config })
    const options: GameViewOptions = { source: game, playerNames: PLAYER_NAMES }
    return { game, input, options }
  })
  const hud = useSyncExternalStore(game.subscribe, game.getHud)
  const { bindings } = useSettings()
  const layout = useKeyLayout()
  // The color book (Tab) and the order list (Q): play goes on while they're open.
  const overlays = useGameOverlays(hud.tickets)
  const { hostRef, error } = useGameCanvas(options, input, overlays.selected)
  const claim = useCallback(
    (orderNumber: number, mine: boolean) =>
      game.sendPanel({ kind: 'claimOrder', orderNumber, mine }),
    [game]
  )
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
        {/* Folded by default: open, this panel covers the pickup area at the desk's west end. */}
        <details className="hud-help">
          {/* Let go of focus, or Space (pick up / place) would fold it again. */}
          <summary onClick={(event) => event.currentTarget.blur()}>Controls</summary>
          <p>
            Walk with <MovementKeys groups={movementKeyGroups(bindings, layout)} />.{' '}
            <kbd>{interactKey}</kbd> takes an empty can, chooses its sheen, opens the mixer, puts a
            lid on (hold it to hammer) or throws a can away; <kbd>{placeKey}</kbd> picks up and puts
            down. Your partner stands still.
          </p>
        </details>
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
      <TicketStrip
        tickets={hud.tickets}
        selected={overlays.selected}
        onSelect={overlays.select}
        partnerName={PLAYER_NAMES.p2}
      />
      <PlayerHudPanel name={PLAYER_NAMES.p1} hud={hud} bindings={bindings} />
      <ProductionPanels hud={hud} game={game} input={input} bindings={bindings} />
      {overlays.bookOpen && (
        <ColorBook
          unlocks={hud.unlocks}
          bindings={bindings}
          onClose={overlays.close}
          escActive={keysActive}
          searchEnabled={!panelOpen}
        />
      )}
      {overlays.ordersOpen && (
        <OrdersPanel
          tickets={hud.tickets}
          selected={overlays.selected}
          onSelect={overlays.select}
          onClaim={claim}
          onClose={overlays.close}
          bindings={bindings}
          partnerName={PLAYER_NAMES.p2}
          escActive={keysActive}
          claimsEnabled={!error}
        />
      )}
      <ShortcutHints
        bindings={bindings}
        active={keysActive}
        onRecipeBook={overlays.toggleBook}
        recipeBookOpen={overlays.bookOpen}
        onOrders={overlays.toggleOrders}
        ordersOpen={overlays.ordersOpen}
      />
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
