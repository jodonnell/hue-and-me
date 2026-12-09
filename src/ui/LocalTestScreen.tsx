import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { GameViewOptions } from '@/src/render'
import { createKeyboardInput, createLocalGame, selectArrangeOptions } from '@/src/session'
import {
  CONFIG,
  type Config,
  type DayStep,
  type MachineMove,
  type ProductId,
  type QuickMessageId,
  type TutorialCommand,
} from '@/src/sim'
import { ColorBook } from './ColorBook'
import { DayClock, DayPanel, EndDayControl } from './DayPanels'
import { ControlsHelp, GameInfoPanel, GameMenuExtras } from './GameInfoPanel'
import { DayStats, GameHud, ServiceStats } from './HudStats'
import { mainKeyLabel } from './prompts'
import { PlayerHudPanel } from './PlayerHudPanel'
import { ProductionPanels } from './ProductionPanels'
import { SettingsScreen } from './SettingsScreen'
import { OrdersPanel, TicketStrip } from './OrderTickets'
import { useKeyLayout, useSettings } from './settingsContext'
import { ShortcutHints } from './ShortcutHints'
import { QuickMessageMenu, SignalFeed } from './Signals'
import type { CartChangeHandler } from './ShopView'
import { StockWarnings } from './StockWarnings'
import { useGameCanvas } from './useGameCanvas'
import { useGameMusic } from './useGameMusic'
import { useGameSounds } from './useGameSounds'
import { useGameOverlays } from './useGameOverlays'
import { useFocusTrap } from './useFocusTrap'
import { useGameMenuKeys, type MenuView } from './useGameMenu'
import { TutorialCard } from './TutorialCard'
import { useMarkTutorialSeen, useTutorialBook } from './useTutorialBook'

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

/** The debug restock button: in `vite dev`, or with `CONFIG.debug.restock`. */
const SHOW_RESTOCK = import.meta.env.DEV || CONFIG.debug.restock
/** The debug "Spawn customer" button: in `vite dev`, or with `CONFIG.debug.spawnCustomer`. */
const SHOW_SPAWN_CUSTOMER = import.meta.env.DEV || CONFIG.debug.spawnCustomer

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
    }
    return { game, input, options }
  })
  const hud = useSyncExternalStore(game.subscribe, game.getHud)
  const { bindings } = useSettings()
  const layout = useKeyLayout()
  // The color book (Tab) and the order list (Q): play goes on while they're open.
  const overlays = useGameOverlays(hud.tickets)
  const { hostRef, error, zoomedOut, toggleZoom } = useGameCanvas(options, input, overlays.selected)
  useGameSounds(game)
  const claim = useCallback(
    (orderNumber: number, mine: boolean) =>
      game.sendPanel({ kind: 'claimOrder', orderNumber, mine }),
    [game]
  )
  const readyForDay = useCallback(
    (ready: boolean, readyFor: DayStep) => game.sendPanel({ kind: 'dayReady', ready, readyFor }),
    [game]
  )
  const reviewCan = useCallback(
    (canId: string, keep: boolean, day: number) =>
      game.sendPanel({ kind: 'reviewCan', canId, keep, day }),
    [game]
  )
  const changeCart = useCallback<CartChangeHandler>(
    (step, product, pack, delta) =>
      game.sendPanel({ kind: 'cartChange', step, product, pack, delta }),
    [game]
  )
  const restock = useCallback((step: DayStep) => game.sendPanel({ kind: 'restock', step }), [game])
  const arrangeOptions = useCallback(
    (stationId: string) => selectArrangeOptions(game.latestState(), stationId, config),
    [game, config]
  )
  const moveMachine = useCallback(
    (move: MachineMove) => game.sendPanel({ kind: 'moveMachine', move }),
    [game]
  )
  const voteEndDay = useCallback(
    (day: number, vote: boolean) => game.sendPanel({ kind: 'endDay', day, vote }),
    [game]
  )
  const confirmDay = useCallback((readyFor: DayStep | null) => game.confirmDay(readyFor), [game])
  const tutorialCommand = useCallback(
    (command: TutorialCommand) => game.sendPanel({ kind: 'tutorial', command }),
    [game]
  )
  useTutorialBook(game, hud.tutorial, overlays.bookOpen)
  useMarkTutorialSeen(hud.tutorial !== null)
  const ping = useCallback(() => game.sendSignal({ kind: 'ping' }), [game])
  const pingOrder = useCallback(
    (orderNumber: number) => game.sendSignal({ kind: 'pingOrder', orderNumber }),
    [game]
  )
  const pingShortage = useCallback(
    (product: ProductId) => game.sendSignal({ kind: 'pingShortage', product }),
    [game]
  )
  const sendMessage = useCallback(
    (message: QuickMessageId) => game.sendSignal({ kind: 'message', message }),
    [game]
  )
  // The game menu (Esc): local state, pausing the game while it's open.
  const [menuView, setMenuView] = useState<MenuView>('closed')
  const menuOpen = menuView !== 'closed'
  const panelOpen = hud.mixer !== null || hud.sheenPicker !== null || hud.supplyPicker !== null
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
      <GameHud
        topLeft={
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
        topCentre={
          <>
            <DayClock day={hud.day} tutorial={hud.tutorial !== null} />
            <TicketStrip
              tickets={hud.tickets}
              selected={overlays.selected}
              onSelect={overlays.select}
              partnerName={PLAYER_NAMES.p2}
            />
          </>
        }
        topRight={
          <>
            <ServiceStats day={hud.day} />
            {hud.day.endDay && (
              <EndDayControl
                endDay={hud.day.endDay}
                selfName={PLAYER_NAMES.p1}
                partnerName={PLAYER_NAMES.p2}
                solo
                onVote={voteEndDay}
                disabled={menuOpen}
              />
            )}
          </>
        }
        bottomLeft={<PlayerHudPanel name={PLAYER_NAMES.p1} hud={hud} bindings={bindings} />}
        bottomRight={
          <ShortcutHints
            bindings={bindings}
            active={keysActive}
            onRecipeBook={overlays.toggleBook}
            recipeBookOpen={overlays.bookOpen}
            onOrders={overlays.toggleOrders}
            ordersOpen={overlays.ordersOpen}
            onPing={ping}
            onQuickMessage={overlays.toggleQuick}
            quickMessageOpen={overlays.quickOpen}
            tabMovesFocus={hud.day.phase === 'beforeOpening' || hud.day.phase === 'results'}
            onZoom={hud.storeExpanded ? toggleZoom : undefined}
            zoomedOut={zoomedOut}
          >
            {overlays.quickOpen && (
              <QuickMessageMenu
                bindings={bindings}
                onSend={sendMessage}
                onClose={overlays.closeQuick}
                active={keysActive}
              />
            )}
            <div className="hud-alerts">
              <SignalFeed board={game.signals} names={PLAYER_NAMES} />
              <StockWarnings
                warnings={hud.stockWarnings}
                front={hud.frontWarnings}
                onPing={pingShortage}
                pingEnabled={keysActive}
              />
            </div>
          </ShortcutHints>
        }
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
          <div className="pause-actions">
            {/* Resume first, so Enter (or Esc) carries straight on. */}
            <button type="button" className="action-button" autoFocus onClick={closeMenu}>
              Resume
            </button>
            <button type="button" className="action-button" onClick={() => setMenuView('settings')}>
              Settings
            </button>
            <button type="button" className="small-button" onClick={onBack}>
              Back to menu
            </button>
          </div>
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
