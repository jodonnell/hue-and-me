import { lazy, Suspense, useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import { inviteUrl } from '@/src/net'
import type { HostLobby, OnlineLobby } from '@/src/session'
import { APRONS, CONFIG, cleanName, type Apron, type LobbyPlayer } from '@/src/sim'
import { ConnectionDetails } from './ConnectionDetails'
import { useSettingsStore } from './settingsContext'

interface LobbyScreenProps {
  lobby: OnlineLobby | HostLobby
  /** The page address, for the invite link. */
  pageUrl: string
  onLeave: () => void
}

const APRON_LABELS: Record<Apron, string> = { teal: 'Teal apron', orange: 'Orange apron' }

/** Loaded on demand so PixiJS isn't fetched until a game starts. */
const OnlineGameScreen = lazy(() => import('./OnlineGameScreen'))

function isHost(lobby: OnlineLobby | HostLobby): lobby is HostLobby {
  return 'start' in lobby
}

/** The room for both players: code and invite link, names, aprons, ready marks and Start. */
export function LobbyScreen({ lobby, pageUrl, onLeave }: LobbyScreenProps) {
  const view = useSyncExternalStore(lobby.subscribe, lobby.getView)
  const settings = useSettingsStore()
  // The name and apron picked here are remembered for the next lobby (this browser only).
  const setName = (name: string) => {
    lobby.setName(name)
    const cleaned = cleanName(name)
    if (cleaned) settings.update({ playerName: cleaned })
  }
  const pickApron = (apron: Apron | null) => {
    lobby.pickApron(apron)
    if (apron) settings.update({ apron })
  }
  if (view.game) {
    return (
      <Suspense fallback={<p className="loading">Loading the store…</p>}>
        <OnlineGameScreen
          game={view.game}
          view={view}
          onLeave={onLeave}
          onResumeReady={lobby.setResumeReady}
          onRetry={lobby.retry}
          connectionReport={lobby.connectionReport}
          onOpenMenu={lobby.openMenu}
          onCloseMenu={lobby.closeMenu}
          onSave={isHost(lobby) ? lobby.save : undefined}
        />
      </Suspense>
    )
  }
  const title = view.campaign ? 'Continue' : view.role === 'host' ? 'Host Game' : 'Join Game'
  const players = view.lobby?.players ?? []
  const me = players.find((p) => p.id === view.selfId) ?? null
  const partner = players.find((p) => p.id !== view.selfId) ?? null

  let body
  if (view.phase === 'connecting') {
    body = (
      <p role="status">
        {view.role === 'host' ? 'Opening a room…' : `Connecting to room ${view.roomCode ?? ''}…`}
      </p>
    )
  } else if (view.phase === 'ended') {
    body = (
      <p className="form-error" role="alert">
        {view.error ?? 'You left the room.'}
      </p>
    )
  } else if (view.phase === 'started') {
    // The guest waits here for the host's first snapshot.
    body = (
      <>
        <p role="status" className="started-banner">
          Opening the shop…
        </p>
        <PlayerList players={players} selfId={view.selfId} />
      </>
    )
  } else {
    body = (
      <>
        {view.campaign && (
          <p className="campaign-banner">
            Continuing {view.campaign.label}.
            {view.campaign.previousCode &&
              ` Your last room, ${view.campaign.previousCode}, is still in use, so this one has a new code: send it to your partner.`}
          </p>
        )}
        {view.roomCode && view.role === 'host' && (
          <RoomInvite code={view.roomCode} link={inviteUrl(pageUrl, view.roomCode)} />
        )}
        {view.roomCode && view.role === 'guest' && (
          <p>
            In room <strong className="room-code-inline">{view.roomCode}</strong>
          </p>
        )}
        <PlayerList
          players={players}
          selfId={view.selfId}
          waitingFor={view.campaign?.partnerName ?? null}
        />
        {me && (
          <PlayerControls
            me={me}
            partner={partner}
            onName={setName}
            onApron={pickApron}
            onReady={lobby.setReady}
          />
        )}
        {isHost(lobby) && !view.campaign ? (
          <label className="lobby-mode">
            <input
              type="checkbox"
              checked={view.lobby?.tutorial === true}
              onChange={(event) => lobby.setTutorial(event.currentTarget.checked)}
            />{' '}
            Play the tutorial together (a practice store, not saved)
          </label>
        ) : (
          view.lobby?.tutorial && (
            <p className="lobby-mode" role="status">
              The host chose the tutorial: a practice store that isn&apos;t saved.
            </p>
          )
        )}
        {view.notice && (
          <p className="lobby-notice" role="status">
            {view.notice}
          </p>
        )}
        {isHost(lobby) ? (
          <div className="start-row">
            <button
              type="button"
              className="action-button"
              disabled={!view.canStart}
              onClick={() => lobby.start()}
            >
              {view.lobby?.tutorial ? 'Start the tutorial' : 'Start game'}
            </button>
            {!view.canStart && (
              <span className="lobby-hint">
                {partner ? 'Start once you are both ready.' : 'Waiting for your partner to join…'}
              </span>
            )}
          </div>
        ) : (
          <p className="lobby-hint">
            {view.canStart
              ? 'Waiting for the host to start…'
              : 'The host starts once you are both ready.'}
          </p>
        )}
      </>
    )
  }

  return (
    <main className="screen panel-screen">
      <section className="panel lobby" aria-labelledby="screen-title">
        <h1 id="screen-title">{title}</h1>
        <div className="panel-body">
          {body}
          <ConnectionDetails report={lobby.connectionReport} />
        </div>
        <button type="button" className="back-button" onClick={onLeave}>
          {view.phase === 'ended' ? 'Back to menu' : 'Leave room'}
        </button>
      </section>
    </main>
  )
}

function RoomInvite({ code, link }: { code: string; link: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => setCopied(false)
    )
  }
  return (
    <div className="room-invite">
      <p className="room-code-label">Room code</p>
      <p className="room-code" aria-label={`Room code ${code.split('').join(' ')}`}>
        {code}
      </p>
      <p className="invite-row">
        <input className="invite-link" readOnly value={link} aria-label="Invite link" />
        <button type="button" className="small-button" onClick={copy}>
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </p>
      <p className="lobby-hint">Send your partner the code or the link.</p>
    </div>
  )
}

interface PlayerListProps {
  players: LobbyPlayer[]
  selfId: string | null
  /** The partner a continued campaign is waiting for, by name. */
  waitingFor?: string | null
}

function PlayerList({ players, selfId, waitingFor = null }: PlayerListProps) {
  return (
    <ul className="lobby-players" aria-label="Players">
      {players.map((player) => (
        <li key={player.id} className={`lobby-player apron-${player.apron ?? 'none'}`}>
          <span className="apron-dot" aria-hidden="true" />
          <span className="lobby-player-name">
            {player.name}
            {player.id === selfId && <span className="you-tag"> (you)</span>}
          </span>
          <span className="lobby-player-apron">
            {player.apron ? APRON_LABELS[player.apron] : 'No apron'}
          </span>
          <span className={player.ready ? 'ready-tag is-ready' : 'ready-tag'}>
            {player.ready ? 'Ready' : 'Not ready'}
          </span>
        </li>
      ))}
      {players.length < 2 && (
        <li className="lobby-player lobby-player-empty">
          {waitingFor ? `Waiting for ${waitingFor}…` : 'Waiting for a partner…'}
        </li>
      )}
    </ul>
  )
}

interface PlayerControlsProps {
  me: LobbyPlayer
  partner: LobbyPlayer | null
  onName: (name: string) => void
  onApron: (apron: Apron | null) => void
  onReady: (ready: boolean) => void
}

function PlayerControls({ me, partner, onName, onApron, onReady }: PlayerControlsProps) {
  return (
    <div className="lobby-controls">
      {/* Remounted when the host confirms a new name, so the field shows the cleaned name. */}
      <NameField key={me.name} name={me.name} onCommit={onName} />
      <fieldset className="apron-picker">
        <legend>Apron</legend>
        {APRONS.map((apron) => {
          const wearing = me.apron === apron
          const taken = partner?.apron === apron
          return (
            <button
              key={apron}
              type="button"
              className={`apron-button apron-${apron}`}
              aria-pressed={wearing}
              disabled={taken}
              title={wearing ? 'Take it off (lets your partner have it)' : undefined}
              onClick={() => onApron(wearing ? null : apron)}
            >
              {APRON_LABELS[apron]}
              {taken && <span className="apron-taken"> (partner)</span>}
            </button>
          )
        })}
      </fieldset>
      <button
        type="button"
        className={me.ready ? 'action-button ready-button is-ready' : 'action-button ready-button'}
        aria-pressed={me.ready}
        onClick={() => onReady(!me.ready)}
      >
        {me.ready ? 'Ready!' : 'Ready up'}
      </button>
    </div>
  )
}

function NameField({ name, onCommit }: { name: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(name)
  const id = useId()
  const commit = () => {
    if (!draft.trim()) setDraft(name)
    else if (draft !== name) onCommit(draft)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    commit()
  }
  return (
    <form className="name-form" onSubmit={submit}>
      <label htmlFor={id}>Your name</label>
      <input
        id={id}
        value={draft}
        maxLength={CONFIG.nameMaxLength}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        autoComplete="nickname"
        spellCheck={false}
      />
    </form>
  )
}
