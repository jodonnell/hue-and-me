import type { LobbyView } from '@/src/session'
import { DEFAULT_PLAYER_NAMES, type PlayerId } from '@/src/sim'

interface PausePanelProps {
  view: LobbyView
  selfId: PlayerId
  /** Marks this player ready to carry on (or not). Without it, no button (the seat shortcuts). */
  onResumeReady?: (ready: boolean) => void
  /** Tries again to get back into the game after the guest gave up. */
  onRetry?: () => void
  onLeave: () => void
}

/**
 * Shown over the store while an online game is paused (a player's connection dropped) or the
 * guest has lost its way back: who is missing, who is ready, the countdown, and what to do.
 * Renders nothing while the game runs.
 */
export function PausePanel({ view, selfId, onResumeReady, onRetry, onLeave }: PausePanelProps) {
  const { pause, link } = view
  if (view.phase === 'ended' || (!pause && link === 'connected')) return null
  const players = view.lobby?.players ?? []
  const nameOf = (id: PlayerId) =>
    players.find((p) => p.id === id)?.name ?? DEFAULT_PLAYER_NAMES[id]

  if (link === 'lost') {
    return (
      <section className="game-notice pause-panel" aria-labelledby="pause-title">
        <h2 id="pause-title">Connection lost</h2>
        <p role="alert">{view.notice}</p>
        <div className="pause-actions">
          {onRetry && (
            <button type="button" className="action-button" onClick={onRetry}>
              Try again
            </button>
          )}
          <button type="button" className="small-button" onClick={onLeave}>
            Back to menu
          </button>
        </div>
      </section>
    )
  }

  const away = pause?.away ?? []
  const ready = pause?.ready ?? []
  const meReady = ready.includes(selfId)
  let status: string
  if (link === 'reconnecting' || away.length > 0) {
    status = view.notice ?? `Waiting for ${away.map(nameOf).join(' and ')} to come back…`
  } else if (pause?.countdown != null) {
    status = `Carrying on in ${pause.countdown}…`
  } else if (meReady) {
    status = `Waiting for ${players
      .filter((p) => !ready.includes(p.id))
      .map((p) => p.name)
      .join(' and ')} to be ready…`
  } else {
    status = 'Press Ready when you are both set.'
  }

  return (
    <section className="game-notice pause-panel" aria-labelledby="pause-title">
      <h2 id="pause-title">Paused</h2>
      <p role="status">{status}</p>
      <ul className="lobby-players pause-players" aria-label="Players">
        {players.map((player) => {
          const isAway = away.includes(player.id)
          const isReady = ready.includes(player.id)
          return (
            <li key={player.id} className={`lobby-player apron-${player.apron ?? 'none'}`}>
              <span className="apron-dot" aria-hidden="true" />
              <span className="lobby-player-name">
                {player.name}
                {player.id === selfId && <span className="you-tag"> (you)</span>}
              </span>
              <span className="lobby-player-apron" />
              <span className={isReady ? 'ready-tag is-ready' : 'ready-tag'}>
                {isAway ? 'Disconnected' : isReady ? 'Ready' : 'Not ready'}
              </span>
            </li>
          )
        })}
      </ul>
      {onResumeReady && away.length === 0 && link === 'connected' && (
        <button
          type="button"
          className={meReady ? 'action-button ready-button is-ready' : 'action-button ready-button'}
          aria-pressed={meReady}
          // Ready to go at a key press (Enter), without reaching for the mouse.
          autoFocus
          onClick={() => onResumeReady(!meReady)}
        >
          {meReady ? 'Ready!' : 'Ready'}
        </button>
      )}
    </section>
  )
}
