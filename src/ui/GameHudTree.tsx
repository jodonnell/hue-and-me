import type { ReactNode } from 'react'
import type { KeyBindings, PlayerHud, SignalBoard } from '@/src/session'
import type { Apron, PlayerId } from '@/src/sim'
import { DayClock, EndDayControl } from './DayPanels'
import { GameHud, ServiceStats } from './HudStats'
import { TicketStrip } from './OrderTickets'
import { PlayerHudPanel } from './PlayerHudPanel'
import { ShortcutHints } from './ShortcutHints'
import { QuickMessageMenu, SignalFeed } from './Signals'
import { StockWarnings } from './StockWarnings'
import type { GameHandlers } from './useGameHandlers'
import type { useGameOverlays } from './useGameOverlays'

/** The HUD's color book and order list (`useGameOverlays`). */
type GameOverlays = ReturnType<typeof useGameOverlays>

/**
 * The game screens' HUD (local play and online): the info panel (`infoPanel`, the screen's own),
 * the day clock and tickets, the service stats and End day, this player's panel, and the shortcut
 * hints with the quick messages, the signal feed and the stock warnings. While not `running` (the
 * online room isn't playing), only the info panel, this player's panel and the hints show.
 */
export function GameHudTree({
  hud,
  bindings,
  overlays,
  handlers,
  running,
  infoPanel,
  selfName,
  partnerName,
  solo,
  apron,
  endDayDisabled,
  keysActive,
  quickActive,
  quickEscActive,
  signals,
  feedNames,
  feedLooks,
  toggleZoom,
  zoomedOut,
}: {
  hud: PlayerHud
  bindings: KeyBindings
  overlays: GameOverlays
  handlers: Pick<GameHandlers, 'voteEndDay' | 'ping' | 'sendMessage' | 'pingShortage'>
  running: boolean
  infoPanel: ReactNode
  selfName: string
  partnerName: string
  /** Playing alone (see `EndDayControl`). */
  solo?: boolean
  apron?: Apron
  endDayDisabled: boolean
  /** The keys are taking input: the shortcut hints and pinging a shortage. */
  keysActive: boolean
  /** Whether the quick message list sends. */
  quickActive: boolean
  /** Whether Esc closes the quick message list (see `QuickMessageMenu`). */
  quickEscActive?: boolean
  signals: SignalBoard
  feedNames: Partial<Record<PlayerId, string>>
  feedLooks?: Partial<Record<PlayerId, string>>
  toggleZoom: () => void
  zoomedOut: boolean
}) {
  return (
    <GameHud
      topLeft={infoPanel}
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
                selfName={selfName}
                partnerName={partnerName}
                solo={solo}
                onVote={handlers.voteEndDay}
                disabled={endDayDisabled}
              />
            )}
          </>
        )
      }
      bottomLeft={<PlayerHudPanel name={selfName} apron={apron} hud={hud} bindings={bindings} />}
      bottomRight={
        <ShortcutHints
          bindings={bindings}
          active={keysActive}
          onRecipeBook={overlays.toggleBook}
          recipeBookOpen={overlays.bookOpen}
          onOrders={overlays.toggleOrders}
          ordersOpen={overlays.ordersOpen}
          onPing={handlers.ping}
          onQuickMessage={overlays.toggleQuick}
          quickMessageOpen={overlays.quickOpen}
          tabMovesFocus={hud.day.phase === 'beforeOpening' || hud.day.phase === 'results'}
          onZoom={hud.storeExpanded ? toggleZoom : undefined}
          zoomedOut={zoomedOut}
        >
          {running && overlays.quickOpen && (
            <QuickMessageMenu
              bindings={bindings}
              onSend={handlers.sendMessage}
              onClose={overlays.closeQuick}
              active={quickActive}
              escActive={quickEscActive}
            />
          )}
          {running && (
            <div className="hud-alerts">
              <SignalFeed board={signals} names={feedNames} looks={feedLooks} />
              <StockWarnings
                warnings={hud.stockWarnings}
                front={hud.frontWarnings}
                onPing={handlers.pingShortage}
                pingEnabled={keysActive}
              />
            </div>
          )}
        </ShortcutHints>
      }
    />
  )
}
