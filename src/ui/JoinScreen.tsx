import { useId, useState, type FormEvent } from 'react'
import { NET_CONFIG, parseRoomCode } from '@/src/net'

interface JoinScreenProps {
  /** A code from an invite link, filled in for the player. */
  initialCode?: string
  onJoin: (code: string) => void
  onBack: () => void
}

/** Join Game: type (or confirm) the partner's room code. */
export function JoinScreen({ initialCode = '', onJoin, onBack }: JoinScreenProps) {
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseRoomCode(code)
    if (!parsed) {
      setError(
        `A room code is ${NET_CONFIG.roomCodeLength} letters and numbers, like the one your partner sees on their screen.`
      )
      return
    }
    onJoin(parsed)
  }

  return (
    <main className="screen panel-screen">
      <section className="panel" aria-labelledby="screen-title">
        <h1 id="screen-title">Join Game</h1>
        <form className="panel-body join-form" onSubmit={submit} noValidate>
          <label htmlFor={inputId}>Room code</label>
          <div className="join-row">
            <input
              id={inputId}
              className="code-input"
              value={code}
              onChange={(event) => {
                setCode(event.target.value)
                setError(null)
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={16}
              placeholder="ABC234"
              autoFocus
              aria-invalid={error !== null}
              aria-describedby={error ? `${inputId}-error` : undefined}
            />
            <button type="submit" className="action-button">
              Join
            </button>
          </div>
          {error && (
            <p id={`${inputId}-error`} className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>
        <button type="button" className="back-button" onClick={onBack}>
          Back to menu
        </button>
      </section>
    </main>
  )
}
