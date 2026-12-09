import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { CharacterLook, GameViewOptions } from '@/src/render'
import {
  selectArrangeOptions,
  type HostGame,
  type LobbyView,
  type NetGame,
  type SignalRequest,
} from '@/src/session'
import {
  CONFIG,
  DEFAULT_PLAYER_NAMES,
  type DayStep,
  type MachineMove,
  type MenuScreen,
  type PlayerId,
  type ProductId,
  type QuickMessageId,
  type TutorialCommand,
} from '@/src/sim'
import { ColorBook } from './ColorBook'
import { PausePanel } from './PausePanel'
import { savedTime } from './savedTime'
import { PlayerHudPanel } from './PlayerHudPanel'
import { ProductionPanels } from './ProductionPanels'
import { SettingsScreen } from './SettingsScreen'
import { ConnectionDetails } from './ConnectionDetails'
import { DayClock, DayPanel, EndDayControl } from './DayPanels'
import { ControlsHelp, GameInfoPanel, GameMenuExtras } from './GameInfoPanel'
import { DayStats, GameHud, ServiceStats } from './HudStats'
import { OrdersPanel, TicketStrip } from './OrderTickets'
import { mainKeyLabel } from './prompts'
import { useKeyLayout, useSettings } from './settingsContext'
import { ShortcutHints } from './ShortcutHints'
import { QuickMessageMenu, SignalFeed } from './Signals'
import type { CartChangeHandler } from './ShopView'
import { StockWarnings } from './StockWarnings'
import { useGameCanvas } from './useGameCanvas'
import { useGameMusic } from './useGameMusic'
import { useGameSounds } from './useGameSounds'
import { useGameMenuKeys, type MenuView } from './useGameMenu'
import { useGameOverlays } from './useGameOverlays'
import { TutorialCard } from './TutorialCard'
import { useMarkTutorialSeen, useTutorialBook } from './useTutorialBook'

interface OnlineGameScreenProps {
  game: NetGame
  /** The room's view: players' names and aprons, the pause, and any notice or error. */
  view: LobbyView
  onLeave: () => void
  /** While paused: this player is ready to carry on (or not). Omitted where it's automatic. */
  onResumeReady?: (ready: boolean) => void
  /** After the guest gave up getting back in: try again. */
  onRetry?: () => void
  /**
   * This player's game menu (Esc): open it, or move it to Settings (`settings`) and back
   * (`menu`); it pauses the game for both. Without these, no menu.
   */
  onOpenMenu?: (screen?: MenuScreen) => void
  onCloseMenu?: () => void
  /** Saves the campaign from the host's game menu. */
  onSave?: () => void
  /** The connection report, offered when the room has ended. */
  connectionReport?: () => string
}

/** The host's debug restock button: in `vite dev`, or with `CONFIG.debug.restock`. */
const SHOW_RESTOCK = import.meta.env.DEV || CONFIG.debug.restock
/** The debug "Spawn customer" button: in `vite dev`, or with `CONFIG.debug.spawnCustomer`. */
const SHOW_SPAWN_CUSTOMER = import.meta.env.DEV || CONFIG.debug.spawnCustomer

const DEFAULT_LOOKS: Record<PlayerId, CharacterLook> = { p1: 'teal', p2: 'orange' }

/**
 * The store, played online by both players: the renderer draws the game's frames (the host's
 * own state, or the guest's prediction and snapshots), the keyboard drives this player, and the
 * HUD shows what they carry and can do. Loaded lazily, so PixiJS stays out of the menu.
 */
export default function OnlineGameScreen({
  game,
  view,
  onLeave,
  onResumeReady,
  onRetry,
  onOpenMenu,
  onCloseMenu,
  onSave,
  connectionReport,
}: OnlineGameScreenProps) {
  const hud = useSyncExternalStore(game.subscribe, game.getHud)
  const { bindings } = useSettings()
  const layout = useKeyLayout()
  const players = view.lobby?.players
  const options = useMemo<GameViewOptions>(() => {
    const playerNames: Partial<Record<PlayerId, string>> = {}
    const looks: Partial<Record<PlayerId, CharacterLook>> = {}
    for (const player of players ?? []) {
      playerNames[player.id] = player.name
      looks[player.id] = player.apron ?? DEFAULT_LOOKS[player.id]
    }
    return {
      source: game,
      playerNames,
      looks,
      localPlayerId: game.selfId,
      pings: () => game.signals.markers(),
    }
  }, [game, players])
  // This player's color book (Tab) and order list (Q): local only, and play goes on while
  // they're open. The selected ticket's customer is highlighted in the store.
  const overlays = useGameOverlays(hud.tickets)
  const { bookOpen, ordersOpen } = overlays
  const { hostRef, error, zoomedOut, toggleZoom } = useGameCanvas(
    options,
    game.input,
    overlays.selected
  )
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
    (stationId: string) => selectArrangeOptions(game.latestState(), stationId),
    [game]
  )
  const moveMachine = useCallback(
    (move: MachineMove) => game.sendPanel({ kind: 'moveMachine', move }),
    [game]
  )
  const voteEndDay = useCallback(
    (day: number, vote: boolean) => game.sendPanel({ kind: 'endDay', day, vote }),
    [game]
  )
  const confirmDay = useCallback(() => {
    game.confirmDay?.()
  }, [game])
  const tutorialCommand = useCallback(
    (command: TutorialCommand) => game.sendPanel({ kind: 'tutorial', command }),
    [game]
  )
  useTutorialBook(game, hud.tutorial, bookOpen)
  useMarkTutorialSeen(hud.tutorial !== null)
  const signal = useCallback((request: SignalRequest) => game.sendSignal(request), [game])
  const ping = useCallback(() => signal({ kind: 'ping' }), [signal])
  const pingOrder = useCallback(
    (orderNumber: number) => signal({ kind: 'pingOrder', orderNumber }),
    [signal]
  )
  const pingShortage = useCallback(
    (product: ProductId) => signal({ kind: 'pingShortage', product }),
    [signal]
  )
  const sendMessage = useCallback(
    (message: QuickMessageId) => signal({ kind: 'message', message }),
    [signal]
  )
  const onRestock = SHOW_RESTOCK && game.role === 'host' ? () => (game as HostGame).restock() : null
  const onSpawnCustomer =
    SHOW_SPAWN_CUSTOMER && game.role === 'host' ? () => (game as HostGame).spawnCustomer() : null

  const me = players?.find((p) => p.id === game.selfId)
  const partner = players?.find((p) => p.id !== game.selfId)
  const partnerName = partner?.name ?? DEFAULT_PLAYER_NAMES[game.selfId === 'p1' ? 'p2' : 'p1']
  const feedNames = options.playerNames ?? {}
  const feedLooks = options.looks ?? {}
  // The room is over: say why. (While paused or getting back in, the pause panel says what's up.)
  const problem = view.phase === 'ended' ? (view.error ?? 'The game has ended.') : null
  const paused = view.pause !== null || view.link !== 'connected'
  // Anything else worth knowing while playing (e.g. the host lost the matchmaking server).
  const notice = !problem && !paused ? view.notice : null
  const running = view.phase === 'started' && !problem
  useGameMusic(problem ? null : game, paused)
  const saveNote = autosaveNote(view, game.role, hud.day.number)
  const hasMenu = onOpenMenu !== undefined && onCloseMenu !== undefined
  // This player's menu, as the host's pause has it (the guest's shows once the host has it).
  const menuView: MenuView =
    !running || !hasMenu || view.link !== 'connected' || !view.pause?.menu.includes(game.selfId)
      ? 'closed'
      : view.pause.settings.includes(game.selfId)
        ? 'settings'
        : 'menu'
  const menuOpen = menuView !== 'closed'
  // The Menu button works (else the info panel offers Leave game itself).
  const menuReachable = hasMenu && running && view.link === 'connected'
  // A production panel is open: Esc closes it instead of opening the menu.
  const panelOpen = hud.mixer !== null || hud.sheenPicker !== null || hud.supplyPicker !== null
  const keysActive = running && !paused && !panelOpen
  const openMenu = useCallback(() => onOpenMenu?.('menu'), [onOpenMenu])
  // The quick message list goes with the game: closed once the room ends.
  const { closeQuick } = overlays
  useEffect(() => {
    if (!running) closeQuick()
  }, [running, closeQuick])
  const openSettings = useCallback(() => onOpenMenu?.('settings'), [onOpenMenu])
  const closeMenu = useCallback(() => onCloseMenu?.(), [onCloseMenu])

  // Esc (the cancel key) opens this player's menu, goes back from Settings, and resumes. A
  // panel that's taking keys (not while paused), the color book or the order list takes it first.
  useGameMenuKeys({
    view: menuView,
    canOpen:
      running &&
      hasMenu &&
      view.link === 'connected' &&
      !(panelOpen && !paused) &&
      !bookOpen &&
      !ordersOpen &&
      !overlays.quickOpen,
    bindings,
    input: game.input,
    onOpen: openMenu,
    onClose: closeMenu,
    onBack: openMenu,
  })

  return (
    <main className="local-test online-game">
      <div ref={hostRef} className="game-host" data-testid="game-host" />
      {running && (
        <DayPanel
          day={hud.day}
          selfName={me?.name ?? DEFAULT_PLAYER_NAMES[game.selfId]}
          partnerName={partnerName}
          confirms={game.role === 'host'}
          hostName={game.role === 'host' ? (me?.name ?? 'the host') : partnerName}
          onReady={readyForDay}
          onReview={reviewCan}
          onCartChange={changeCart}
          onRestock={restock}
          onMoveMachine={moveMachine}
          arrangeOptions={arrangeOptions}
          saveNote={saveNote}
          onConfirm={game.role === 'host' ? confirmDay : null}
          disabled={paused}
          tutorial={hud.tutorial !== null}
        />
      )}
      <GameHud
        topLeft={
          <GameInfoPanel
            title={view.roomCode ? `Room ${view.roomCode}` : 'Playing online'}
            titleId="online-game-title"
            notice={notice}
            header={running && <DayStats day={hud.day} cash={hud.cash} />}
          >
            <p className="hud-partner">With {partner?.name ?? 'your partner'}.</p>
            {/* The controls and the debug buttons are in the game menu (6.2); so is Leave game,
                kept here only while there's no menu to reach it from. */}
            <div className="hud-buttons">
              {menuReachable && (
                <button
                  type="button"
                  className="small-button"
                  disabled={menuOpen}
                  onClick={openMenu}
                >
                  Menu ({mainKeyLabel(bindings, 'cancel', layout)})
                </button>
              )}
              {!menuReachable && (
                <button type="button" className="back-button" onClick={onLeave}>
                  Leave game
                </button>
              )}
            </div>
          </GameInfoPanel>
        }
        topCentre={
          running && (
            <>
              <DayClock day={hud.day} tutorial={hud.tutorial !== null} />
              <TicketStrip
                tickets={hud.tickets}
                selected={overlays.selected}
                onSelect={overlays.select}
                partnerName={partnerName}
              />
            </>
          )
        }
        topRight={
          running && (
            <>
              <ServiceStats day={hud.day} />
              {hud.day.endDay && (
                <EndDayControl
                  endDay={hud.day.endDay}
                  selfName={me?.name ?? DEFAULT_PLAYER_NAMES[game.selfId]}
                  partnerName={partnerName}
                  onVote={voteEndDay}
                  disabled={paused}
                />
              )}
            </>
          )
        }
        bottomLeft={
          <PlayerHudPanel
            name={me?.name ?? DEFAULT_PLAYER_NAMES[game.selfId]}
            apron={me?.apron ?? DEFAULT_LOOKS[game.selfId]}
            hud={hud}
            bindings={bindings}
          />
        }
        bottomRight={
          <ShortcutHints
            bindings={bindings}
            active={keysActive}
            onRecipeBook={overlays.toggleBook}
            recipeBookOpen={bookOpen}
            onOrders={overlays.toggleOrders}
            ordersOpen={ordersOpen}
            onPing={ping}
            onQuickMessage={overlays.toggleQuick}
            quickMessageOpen={overlays.quickOpen}
            tabMovesFocus={hud.day.phase === 'beforeOpening' || hud.day.phase === 'results'}
            onZoom={hud.storeExpanded ? toggleZoom : undefined}
            zoomedOut={zoomedOut}
          >
            {running && overlays.quickOpen && (
              <QuickMessageMenu
                bindings={bindings}
                onSend={sendMessage}
                onClose={overlays.closeQuick}
                active={keysActive && !menuOpen}
                escActive={running && !panelOpen && !menuOpen}
              />
            )}
            {running && (
              <div className="hud-alerts">
                <SignalFeed board={game.signals} names={feedNames} looks={feedLooks} />
                <StockWarnings
                  warnings={hud.stockWarnings}
                  front={hud.frontWarnings}
                  onPing={pingShortage}
                  pingEnabled={keysActive}
                />
              </div>
            )}
          </ShortcutHints>
        }
      />
      {running && hud.tutorial && (
        <TutorialCard
          tutorial={hud.tutorial}
          bindings={bindings}
          layout={layout}
          solo={false}
          host={game.role === 'host'}
          partnerName={partnerName}
          onCommand={tutorialCommand}
          onLeave={onLeave}
          disabled={paused}
          left={bookOpen || ordersOpen}
        />
      )}
      {running && (
        <ProductionPanels
          hud={hud}
          game={game}
          input={game.input}
          bindings={bindings}
          disabled={paused}
        />
      )}
      {running && bookOpen && (
        <ColorBook
          unlocks={hud.unlocks}
          bindings={bindings}
          onClose={overlays.close}
          escActive={running && !panelOpen && !menuOpen}
          searchEnabled={!panelOpen && !menuOpen}
        />
      )}
      {running && ordersOpen && (
        <OrdersPanel
          tickets={hud.tickets}
          selected={overlays.selected}
          onSelect={overlays.select}
          onClaim={claim}
          onClose={overlays.close}
          bindings={bindings}
          partnerName={partnerName}
          escActive={running && !panelOpen && !menuOpen}
          claimsEnabled={!paused}
          onPing={pingOrder}
        />
      )}
      {!problem && !error && menuView !== 'settings' && (
        <PausePanel
          view={view}
          selfId={game.selfId}
          onResumeReady={onResumeReady}
          onRetry={onRetry}
          onLeave={onLeave}
          onCloseMenu={hasMenu ? closeMenu : undefined}
          onOpenSettings={hasMenu ? openSettings : undefined}
          onSave={hud.tutorial ? undefined : onSave}
        >
          <GameMenuExtras
            controls={<ControlsHelp bindings={bindings} layout={layout} />}
            onRestock={onRestock ?? undefined}
            onSpawnCustomer={onSpawnCustomer ?? undefined}
          />
        </PausePanel>
      )}
      {menuView === 'settings' && <SettingsScreen inGame onBack={openMenu} />}
      {(problem || error) && (
        <div className="game-notice" role="alert">
          <p>{problem ?? error}</p>
          {problem && (
            <button type="button" className="action-button" onClick={onLeave}>
              Back to menu
            </button>
          )}
          {problem && connectionReport && <ConnectionDetails report={connectionReport} />}
        </div>
      )}
    </main>
  )
}

/**
 * Before a day opens: what became of the autosave made when the last day ended (a save of this
 * day), or `null` if there isn't one.
 */
function autosaveNote(view: LobbyView, role: NetGame['role'], day: number): string | null {
  const saved = view.saved
  if (!saved || saved.save.campaign.day !== day) return null
  const when = savedTime(saved.save.savedAt)
  const kept = saved.outcome === 'stored' || saved.outcome === 'alreadySaved'
  if (role === 'host') {
    return kept
      ? `Saved (${when}): Continue starts here, at day ${day}.`
      : `The day couldn't be saved in this browser.`
  }
  return kept
    ? `The host saved the campaign (${when}); a copy is in your Continue list.`
    : `The host saved the campaign (${when}), but no copy was kept in this browser.`
}
