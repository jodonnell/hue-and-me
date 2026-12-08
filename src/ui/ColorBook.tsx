import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  SETTINGS_CONFIG,
  colorBookEntries,
  isCancelKey,
  isTyping,
  togglePinnedColor,
  type KeyBindings,
  type UnlocksHud,
} from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  formatOunces,
  sheenPremium,
  swatchColor,
  type Ounces,
  type SheenId,
} from '@/src/sim'
import { IngredientSymbol } from './IngredientSymbol'
import { cssColor, ingredientName, mainKeyLabel, sheenName } from './prompts'
import { unlockGroupNote } from './unlockText'
import { useKeyLayout, useSettings, useSettingsStore } from './settingsContext'

/** A recipe as its symbols and ounces, in ingredient order: "3 oz White, 1 oz Blue". */
export function RecipeParts({ ounces, compact = false }: { ounces: Ounces; compact?: boolean }) {
  const parts = INGREDIENT_IDS.filter((id) => ounces[id] > 0)
  return (
    <span className="recipe-parts">
      {parts.map((id) => (
        <span key={id} className="recipe-part">
          <IngredientSymbol ingredient={id} />
          {compact
            ? `${formatOunces(ounces[id])} ${ingredientName(id)}`
            : `${formatOunces(ounces[id])} oz ${ingredientName(id)}`}
        </span>
      ))}
    </span>
  )
}

interface ColorBookProps {
  /** What's unlocked: locked colors are listed after the rest and marked with what unlocks them. */
  unlocks: UnlocksHud
  bindings: KeyBindings
  onClose: () => void
  /**
   * Whether Esc closes the book: while playing with no production panel or host menu open
   * (paused for a dropped connection included).
   */
  escActive: boolean
  /** Whether the search box takes typing: not while a production panel (and its keys) is open. */
  searchEnabled: boolean
}

/**
 * This player's color book (the Mixing spec): every catalog color with its swatch, code, name,
 * ounces per ingredient and price with a chosen sheen; pinned colors first. A local reference
 * only: it doesn't pause the game and never fills in the mixer.
 *
 * Opening it puts the cursor in the search box, so typing searches (and the game ignores those
 * keys). Enter leaves the search box, and the movement and action keys work again with the book
 * still open. The recipe-book key (Tab) or Esc closes it, also from the search box.
 */
export function ColorBook({
  unlocks,
  bindings,
  onClose,
  escActive,
  searchEnabled,
}: ColorBookProps) {
  const layout = useKeyLayout()
  const store = useSettingsStore()
  const { pinnedColors } = useSettings()
  const [search, setSearch] = useState('')
  const [sheen, setSheen] = useState<SheenId>(unlocks.sheens[0] ?? CONFIG.sheens[0].id)
  const [pinNote, setPinNote] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const bookRef = useRef<HTMLElement>(null)
  const searchId = useId()

  const entries = colorBookEntries({
    search,
    unlockedColors: unlocks.colors,
    pins: pinnedColors,
    sheen,
  })

  // The cursor starts in the search box; closing gives the keys back to the game.
  useEffect(() => {
    if (searchEnabled) searchRef.current?.focus()
    const book = bookRef.current
    return () => {
      const active = document.activeElement
      if (active instanceof HTMLElement && book?.contains(active)) active.blur()
    }
    // Only when the book opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Esc closes the book (before the host's menu would open; that screen leaves Esc to the book),
  // also while the game is paused for a dropped connection. In the search box only Esc itself
  // does: a second Cancel key may be a letter or Backspace, which edit the search.
  useEffect(() => {
    if (!escActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      // One Esc closes one thing: skip it if another overlay already took it.
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.defaultPrevented || !isCancelKey(event.code, bindings)) return
      if (isTyping(event) && event.code !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [escActive, bindings, onClose])

  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Enter') {
      // Back to the game, with the book still open.
      event.preventDefault()
      event.currentTarget.blur()
      return
    }
    // The book's key closes it from the search box too, unless it types a character there.
    if (bindings.recipeBook.includes(event.code) && event.key.length !== 1) {
      event.preventDefault()
      if (!event.repeat) onClose()
    }
  }

  const togglePin = (code: string) => {
    const result = togglePinnedColor(pinnedColors, code)
    if (result.ok) {
      store.update({ pinnedColors: result.pins })
      setPinNote(null)
    } else if (result.reason === 'full') {
      setPinNote(`Up to ${SETTINGS_CONFIG.maxPinnedColors} pins: unpin one first.`)
    }
  }

  const bookKey = mainKeyLabel(bindings, 'recipeBook', layout)
  const cancelKey = mainKeyLabel(bindings, 'cancel', layout)

  return (
    <aside ref={bookRef} className="color-book" aria-label="Color book">
      <div className="color-book-header">
        <h2>Color book</h2>
        <button
          type="button"
          className="small-button"
          onClick={(event) => {
            event.currentTarget.blur()
            onClose()
          }}
        >
          Close ({bookKey})
        </button>
      </div>
      <label className="color-book-search-label" htmlFor={searchId}>
        Search by code or name
      </label>
      <input
        ref={searchRef}
        id={searchId}
        className="color-book-search"
        type="search"
        autoComplete="off"
        spellCheck={false}
        placeholder="e.g. BLU-02 or sky"
        value={search}
        disabled={!searchEnabled}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={onSearchKeyDown}
      />
      <p className="color-book-hint">
        Enter leaves the search so you can walk; {bookKey} or {cancelKey} closes the book. The game
        doesn&apos;t stop while it&apos;s open.
      </p>
      <fieldset className="color-book-sheens">
        <legend>Prices with</legend>
        {CONFIG.sheens.map(({ id }) => {
          const locked = !unlocks.sheens.includes(id)
          return (
            <button
              key={id}
              type="button"
              className="sheen-choice"
              aria-pressed={sheen === id}
              onClick={(event) => {
                event.currentTarget.blur()
                setSheen(id)
              }}
            >
              {sheenName(id)} +${sheenPremium(id)}
              {locked && <span className="locked-note"> (locked)</span>}
            </button>
          )
        })}
      </fieldset>
      <p className="color-book-count" aria-live="polite">
        {entries.length === 0
          ? 'No colors match that search.'
          : `${entries.length} of ${CONFIG.colors.length} colors · ${pinnedColors.length}/${SETTINGS_CONFIG.maxPinnedColors} pinned`}
      </p>
      {pinNote && (
        <p className="color-book-note" role="status">
          {pinNote}
        </p>
      )}
      <ul className="color-book-list">
        {entries.map((entry) => {
          const { code, name } = entry.color
          return (
            <li
              key={code}
              className={`color-entry${entry.unlocked ? '' : ' is-locked'}${entry.pinned ? ' is-pinned' : ''}`}
            >
              <span
                className="color-swatch"
                style={{ background: cssColor(swatchColor(entry.ounces)) }}
                aria-hidden="true"
              />
              <span className="color-entry-body">
                <span className="color-entry-title">
                  <strong className="color-code">{code}</strong> {name}
                </span>
                <RecipeParts ounces={entry.ounces} />
                {!entry.unlocked && (
                  <span className="locked-note">Locked · {unlockGroupNote(entry.unlockGroup)}</span>
                )}
              </span>
              <span className="color-price">${entry.price}</span>
              <button
                type="button"
                className="pin-button"
                aria-pressed={entry.pinned}
                aria-label={`${entry.pinned ? 'Unpin' : 'Pin'} ${code} ${name}`}
                onClick={(event) => {
                  event.currentTarget.blur()
                  togglePin(code)
                }}
              >
                {entry.pinned ? 'Unpin' : 'Pin'}
              </button>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
