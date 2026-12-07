import type { LobbyView } from '@/src/session'
import { DEFAULT_PLAYER_NAMES, type PlayerId } from '@/src/sim'
import { SaveExport } from './SaveExport'
import { savedTime } from './savedTime'

interface PausePanelProps {
  view: LobbyView
  selfId: PlayerId
  /** Marks this player ready to carry on (or not). Without it, no button (the seat shortcuts). */
  onResumeReady?: (ready: boolean) => void
  /** Tries again to get back into the game after the guest gave up. */
  onRetry?: () => void
  onLeave: () => void
  /** The host's game menu: carry on (closes it). Without it, no menu (the guest). */
  onCloseMenu?: () => void
  /** The host's game menu: save the campaign. */
  onSave?: () => void
}

/** What the last save in this room means for this player, or `null` if there was none. */
function SavedStatus({ view, host }: { view: LobbyView; host: boolean }) {
  const { saved } = view
  if (!saved) return null
  const when = savedTime(saved.save.savedAt)
  const kept = saved.outcome === 'stored' || saved.outcome === 'alreadySaved'
  if (!host) {
    let text = `The host saved the campaign (${when}). A copy is in your Continue list.`
    if (saved.outcome === 'newerKept') {
      text = `The host saved the campaign (${when}), but your Continue list already has a later save of it, so that one was kept.`
    } else if (saved.outcome === 'evicted') {
      text = `The host saved the campaign (${when}), but your Continue list is full of your own saves, so no copy was kept. Delete one to make room.`
    } else if (!kept) {
      text = `The host saved the campaign (${when}), but this browser couldn't keep a copy.`
    }
    return (
      <p className="save-status" role="status">
        {text}
      </p>
    )
  }
  const partnerAway = (view.pause?.away.length ?? 0) > 0
  const copy = saved.delivered
    ? 'your partner got a copy.'
    : partnerAway
      ? "your partner will get a copy when they're back."
      : 'sending your partner a copy…'
  return (
    <div className="save-status">
      <p role="status">
        {kept
          ? `Saved ${when}. It's in Continue on the main menu; ${copy}`
          : `Couldn't save in this browser (storage is full or blocked). Copy the code to keep it.`}
      </p>
      <SaveExport save={saved.save} code={saved.code} />
    </div>
  )
}

/**
 * Shown over the store while an online game is paused (a player's connection dropped, or the
 * host opened its game menu) or the guest has lost its way back: who is missing, who is ready,
 * the countdown, and what to do. For the host with its menu open: Save, Resume and Leave.
 * Renders nothing while the game runs.
 */
export function PausePanel({
  view,
  selfId,
  onResumeReady,
  onRetry,
  onLeave,
  onCloseMenu,
  onSave,
}: PausePanelProps) {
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
  const menu = pause?.menu === true && link === 'connected'
  const hostMenu = menu && onCloseMenu !== undefined
  const hostName = players.find((p) => p.id !== selfId)?.name ?? 'The host'
  let status: string
  if (hostMenu && away.length > 0) {
    status = view.notice ?? `Waiting for ${away.map(nameOf).join(' and ')} to come back…`
  } else if (hostMenu) {
    status = 'The game is paused for both of you.'
  } else if (link === 'reconnecting' || away.length > 0) {
    status = view.notice ?? `Waiting for ${away.map(nameOf).join(' and ')} to come back…`
  } else if (menu) {
    status = `${hostName} opened the game menu.`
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
      <h2 id="pause-title">{hostMenu ? 'Game menu' : 'Paused'}</h2>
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
      <SavedStatus view={view} host={onCloseMenu !== undefined} />
      {hostMenu && (
        <div className="pause-actions">
          {/* Resume first, so Enter (or Esc) carries straight on. */}
          <button type="button" className="action-button" autoFocus onClick={onCloseMenu}>
            Resume
          </button>
          {onSave && (
            <button type="button" className="action-button" onClick={onSave}>
              Save
            </button>
          )}
          <button type="button" className="small-button" onClick={onLeave}>
            Leave game
          </button>
        </div>
      )}
      {onResumeReady && !menu && away.length === 0 && link === 'connected' && (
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
