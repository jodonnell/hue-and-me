import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { GameViewOptions } from '@/src/render'
import { createKeyboardInput, createLocalGame } from '@/src/session'
import { CONFIG, type Config, type DayStep } from '@/src/sim'
import { ColorBook } from './ColorBook'
import { DayPanel } from './DayPanels'
import { ControlsHelp, GameInfoPanel, GameMenuExtras } from './GameInfoPanel'
import { GameHudTree } from './GameHudTree'
import { DayStats } from './HudStats'
import { mainKeyLabel } from './prompts'
import { MenuActions } from './PausePanel'
import { ProductionPanels } from './ProductionPanels'
import { SettingsScreen } from './SettingsScreen'
import { OrdersPanel } from './OrderTickets'
import { useKeyLayout, useSettings } from './settingsContext'
import { useGameCanvas } from './useGameCanvas'
import { SHOW_RESTOCK, SHOW_SPAWN_CUSTOMER, useGameHandlers } from './useGameHandlers'
import { useGameMusic } from './useGameMusic'
import { useGameSounds } from './useGameSounds'
import { useGameOverlays } from './useGameOverlays'
import { useFocusTrap } from './useFocusTrap'
import { useGameMenuKeys, type MenuView } from './useGameMenu'
import { TutorialCard } from './TutorialCard'
import { useMarkTutorialSeen, useTutorialBook } from './useTutorialBook'
import { StoreLoading } from './StoreLoading'

interface LocalTestScreenProps {
  /** Default "Local Test" (the dev menu entry); `?solo` calls it "Solo". */
  title?: string
  /** The game's config (`vite dev` can change the order size). Default `CONFIG`. */
  config?: Config
  /** Play the tutorial (5.5) rather than a campaign day. */
  tutorial?: boolean
  onBack: () => void
}

const PLAYER_NAMES = { p1: 'You', p2: 'Partner' }

/**
 * Runs the simulation in this browser with one keyboard-controlled player, so rendering,
 * movement and carrying can be tried without networking: the dev menu's Local Test, and `?solo`
 * in every build. Loaded lazily, so PixiJS stays out of the menu (and out of jsdom tests).
 * Esc opens the same game menu as online play (Resume, Settings, Back to menu), which pauses it.
 */
export default function LocalTestScreen({
  title = 'Local Test',
  config = CONFIG,
  tutorial = false,
  onBack,
}: LocalTestScreenProps) {
  // Created once; the effects plug the keyboard in and start and stop the game (twice under
  // StrictMode, which is fine).
  const [{ game, input, options }] = useState(() => {
    const input = createKeyboardInput()
    const game = createLocalGame({ readInput: input.read, config, tutorial })
    const options: GameViewOptions = {
      source: game,
      playerNames: PLAYER_NAMES,
      // Solo: your own pings show, as your confirmation (the idle partner sends none).
      pings: () => game.signals.markers(),
      config,
    }
    return { game, input, options }
  })
  const hud = useSyncExternalStore(game.subscribe, game.getHud)
  const { bindings } = useSettings()
  const layout = useKeyLayout()
  // The color book (Tab) and the order list (Q): play goes on while they're open.
  const overlays = useGameOverlays(hud.tickets)
  const { hostRef, loading, error, zoomedOut, toggleZoom } = useGameCanvas(
    options,
    input,
    overlays.selected
  )
  useGameSounds(game)
  const handlers = useGameHandlers(game, config)
  const {
    claim,
    readyForDay,
    reviewCan,
    changeCart,
    restock,
    arrangeOptions,
    moveMachine,
    tutorialCommand,
    pingOrder,
  } = handlers
  const confirmDay = useCallback((readyFor: DayStep | null) => game.confirmDay(readyFor), [game])
  useTutorialBook(game, hud.tutorial, overlays.bookOpen)
  useMarkTutorialSeen(hud.tutorial !== null)
  // The game menu (Esc): local state, pausing the game while it's open.
  const [menuView, setMenuView] = useState<MenuView>('closed')
  const menuOpen = menuView !== 'closed'
  const panelOpen = hud.mixer !== null || hud.supplyPicker !== null
  const keysActive = !error && !panelOpen && !menuOpen
  const openMenu = useCallback(() => setMenuView('menu'), [])
  const closeMenu = useCallback(() => setMenuView('closed'), [])
  // The menu is a modal: Tab stays inside it.
  const menuRef = useRef<HTMLElement>(null)
  useFocusTrap(menuRef, menuView === 'menu')
  useGameMusic(game, menuOpen)

  useEffect(() => {
    game.start()
    return () => game.stop()
  }, [game])

  useEffect(() => {
    game.setPaused(menuOpen)
  }, [game, menuOpen])

  // Esc opens the menu, goes back from Settings and resumes; a production panel, the color book
  // or the order list takes it first.
  useGameMenuKeys({
    view: menuView,
    canOpen:
      !error && !panelOpen && !overlays.bookOpen && !overlays.ordersOpen && !overlays.quickOpen,
    bindings,
    input,
    onOpen: openMenu,
    onClose: closeMenu,
    onBack: openMenu,
  })

  return (
    <main className="local-test">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      {loading && <StoreLoading />}
      <DayPanel
        day={hud.day}
        selfName={PLAYER_NAMES.p1}
        partnerName={`${PLAYER_NAMES.p2} (stands still)`}
        solo
        confirms
        hostName={PLAYER_NAMES.p1}
        onReady={readyForDay}
        onReview={reviewCan}
        onCartChange={changeCart}
        onRestock={restock}
        onMoveMachine={moveMachine}
        arrangeOptions={arrangeOptions}
        onConfirm={confirmDay}
        disabled={menuOpen}
        tutorial={hud.tutorial !== null}
      />
      <GameHudTree
        hud={hud}
        bindings={bindings}
        overlays={overlays}
        handlers={handlers}
        running
        infoPanel={
          <GameInfoPanel
            title={title}
            titleId="local-test-title"
            header={<DayStats day={hud.day} cash={hud.cash} />}
          >
            {/* The controls, the debug buttons and Back to menu are in the game menu (6.2). */}
            <div className="hud-buttons">
              <button type="button" className="small-button" disabled={menuOpen} onClick={openMenu}>
                Menu ({mainKeyLabel(bindings, 'cancel', layout)})
              </button>
            </div>
          </GameInfoPanel>
        }
        selfName={PLAYER_NAMES.p1}
        partnerName={PLAYER_NAMES.p2}
        solo
        endDayDisabled={menuOpen}
        keysActive={keysActive}
        quickActive={keysActive}
        signals={game.signals}
        feedNames={PLAYER_NAMES}
        toggleZoom={toggleZoom}
        zoomedOut={zoomedOut}
      />
      {hud.tutorial && (
        <TutorialCard
          tutorial={hud.tutorial}
          bindings={bindings}
          layout={layout}
          solo
          host
          partnerName={PLAYER_NAMES.p2}
          onCommand={tutorialCommand}
          onLeave={onBack}
          disabled={menuOpen}
          left={overlays.bookOpen || overlays.ordersOpen}
        />
      )}
      <ProductionPanels
        hud={hud}
        game={game}
        input={input}
        bindings={bindings}
        disabled={menuOpen}
      />
      {overlays.bookOpen && (
        <ColorBook
          unlocks={hud.unlocks}
          bindings={bindings}
          onClose={overlays.close}
          escActive={keysActive}
          searchEnabled={!panelOpen && !menuOpen}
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
          claimsEnabled={!error && !menuOpen}
          onPing={pingOrder}
        />
      )}
      {menuView === 'menu' && (
        <section
          ref={menuRef}
          className="game-notice pause-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="game-menu-title"
        >
          <h2 id="game-menu-title">Game menu</h2>
          <p role="status">The game is paused.</p>
          <MenuActions
            onResume={closeMenu}
            onSettings={() => setMenuView('settings')}
            leaveLabel="Back to menu"
            onLeave={onBack}
          />
          <GameMenuExtras
            controls={
              <ControlsHelp
                bindings={bindings}
                layout={layout}
                extra="Your partner stands still."
              />
            }
            onRestock={SHOW_RESTOCK ? game.restock : undefined}
            onSpawnCustomer={SHOW_SPAWN_CUSTOMER ? game.spawnCustomer : undefined}
          />
        </section>
      )}
      {menuView === 'settings' && <SettingsScreen inGame onBack={openMenu} />}
      {error && (
        <p className="local-test-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
