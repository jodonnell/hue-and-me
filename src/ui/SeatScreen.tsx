import { lazy, Suspense, useSyncExternalStore } from 'react'
import type { SeatSession } from '@/src/session'
import type { Config } from '@/src/sim'
import { StoreLoading } from './StoreLoading'

interface SeatScreenProps {
  session: SeatSession
  /** The config the seats play with (`vite dev` can change it). Default `CONFIG`. */
  config?: Config
  onLeave: () => void
}

/** Loaded on demand so PixiJS isn't fetched until a game starts. */
const OnlineGameScreen = lazy(() => import('./OnlineGameScreen'))

/**
 * A `?seat=` tab: says what it's waiting for until the game runs, then shows the game. Names,
 * aprons, ready marks and the start are done for the players (see `createSeatSession`).
 */
export function SeatScreen({ session, config, onLeave }: SeatScreenProps) {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  const game = view.room?.game
  if (view.phase === 'playing' && view.room && game) {
    const room = session.room()
    // Both seats have the game menu (Esc); seat 1 hosts, so it also has Save.
    return (
      <Suspense fallback={<StoreLoading />}>
        <OnlineGameScreen
          game={game}
          config={config}
          view={view.room}
          onLeave={onLeave}
          onOpenMenu={room?.openMenu}
          onCloseMenu={room?.closeMenu}
          onSave={room && 'start' in room ? room.save : undefined}
        />
      </Suspense>
    )
  }
  const other = view.seat === 1 ? 2 : 1
  const how = view.net === 'peer' ? 'PeerJS' : 'this browser'
  return (
    <main className="screen panel-screen">
      <section className="panel lobby" aria-labelledby="screen-title">
        <h1 id="screen-title">Seat {view.seat}</h1>
        <div className="panel-body">
          {view.phase === 'failed' ? (
            <>
              <p className="form-error" role="alert">
                {view.message}
              </p>
              <button type="button" className="action-button" onClick={session.retry}>
                Try again
              </button>
            </>
          ) : (
            <>
              <p role="status">{view.message ?? 'Getting ready…'}</p>
              <p className="lobby-hint">
                {view.seat === 1 ? 'Hosting' : 'Joining'} over {how}. Open{' '}
                <code>?seat={other}</code>
                {view.net === 'peer' && <code>&amp;net=peer</code>} in another tab of this browser;
                the game starts once both are open.
              </p>
            </>
          )}
        </div>
        <button type="button" className="back-button" onClick={onLeave}>
          Back to menu
        </button>
      </section>
    </main>
  )
}
