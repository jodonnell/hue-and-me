import { memo, useEffect, useSyncExternalStore } from 'react'
import { NET_CONFIG } from '@/src/net'
import {
  actionForKey,
  isCancelKey,
  isTyping,
  type KeyBindings,
  type SignalBoard,
} from '@/src/session'
import { QUICK_MESSAGES, type PlayerId, type QuickMessageId } from '@/src/sim'
import { mainKeyLabel } from './prompts'
import { useKeyLayout } from './settingsContext'
import { signalIcon, signalText } from './signalText'

/*
 * Pings and quick messages on screen (the UI spec's cooperation tools): the feed of what both
 * players said lately, and the quick message list. The markers in the store are the renderer's.
 */

/** How often the feed checks for lines whose time is up, in ms. */
const PRUNE_EVERY_MS = 250

interface SignalFeedProps {
  board: SignalBoard
  /** Each player's name (your own lines say "You"). */
  names: Partial<Record<PlayerId, string>>
  /** Each player's apron, for the line's edge (the words say who it is). */
  looks?: Partial<Record<PlayerId, string>>
}

/**
 * The latest pings and quick messages, oldest first, each with its icon and words ("Jacob pinged
 * the shaker"), and why your last one was refused. Lines go once their time is up.
 */
export const SignalFeed = memo(function SignalFeed({ board, names, looks = {} }: SignalFeedProps) {
  const feed = useSyncExternalStore(board.subscribe, board.getFeed)
  const showing = feed.entries.length > 0 || feed.note !== null
  useEffect(() => {
    if (!showing) return
    const timer = setInterval(() => board.prune(), PRUNE_EVERY_MS)
    return () => clearInterval(timer)
  }, [board, showing])
  return (
    <section className="signal-feed" aria-label="Pings and messages">
      <ul role="log" aria-live="polite">
        {feed.entries.map((entry) => (
          <li
            key={entry.id}
            className={`signal-line ${entry.self ? 'signal-self' : 'signal-partner'} apron-${
              looks[entry.from] ?? entry.from
            }`}
          >
            <span className="signal-icon" aria-hidden="true">
              {signalIcon(entry)}
            </span>{' '}
            {signalText(entry, names)}
          </li>
        ))}
      </ul>
      {feed.note && (
        <p className="signal-note" role="status">
          {feed.note}
        </p>
      )}
    </section>
  )
})

/**
 * The message a digit key (number row or pad, with or without Shift) sends, by index; `null` for
 * other keys and for a digit bound to a game action (that key keeps doing its job).
 */
function messageIndex(code: string, bindings: KeyBindings): number | null {
  if (actionForKey(bindings, code) !== null) return null
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  if (!match) return null
  const index = Number(match[1]) - 1
  return index < QUICK_MESSAGES.length ? index : null
}

interface QuickMessageMenuProps {
  bindings: KeyBindings
  onSend: (message: QuickMessageId) => void
  onClose: () => void
  /**
   * Whether messages can be sent (1–8 or a click): while playing, unpaused, with no production
   * panel or menu open.
   */
  active: boolean
  /** Whether Esc closes it: as `active`, but also while paused (like the order list). */
  escActive?: boolean
}

/**
 * The quick message list (the quick message key, G by default): the UI spec's eight messages,
 * numbered. A number key (or a click) sends one and closes the list; the quick message key or Esc
 * closes it. The game goes on while it's open, and you can still walk.
 */
export function QuickMessageMenu({
  bindings,
  onSend,
  onClose,
  active,
  escActive = active,
}: QuickMessageMenuProps) {
  const layout = useKeyLayout()
  useEffect(() => {
    if (!active && !escActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event) || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.defaultPrevented) return
      if (isCancelKey(event.code, bindings)) {
        if (!escActive) return
        event.preventDefault()
        onClose()
        return
      }
      if (!active) return
      const index = messageIndex(event.code, bindings)
      if (index === null) return
      event.preventDefault()
      onSend(QUICK_MESSAGES[index].id)
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, escActive, bindings, onSend, onClose])

  const quickKey = mainKeyLabel(bindings, 'quickMessage', layout)
  const cancelKey = mainKeyLabel(bindings, 'cancel', layout)
  return (
    <section className="quick-messages" aria-label="Quick messages">
      <h2>Quick messages</h2>
      <ol>
        {QUICK_MESSAGES.map((message, index) => (
          <li key={message.id}>
            <button
              type="button"
              className="quick-message-button"
              tabIndex={-1}
              disabled={!active}
              onClick={(event) => {
                // Don't keep focus: Space (a second Interact key) would press it again.
                event.currentTarget.blur()
                onSend(message.id)
                onClose()
              }}
            >
              <kbd>{index + 1}</kbd>
              <span className="signal-icon" aria-hidden="true">
                {message.icon}
              </span>{' '}
              {message.text}
            </button>
          </li>
        ))}
      </ol>
      <p className="quick-messages-hint">
        {quickKey} or {cancelKey} closes. Up to {NET_CONFIG.signalLimit} pings and messages every{' '}
        {NET_CONFIG.signalWindowMs / 1000} s.
      </p>
    </section>
  )
}
