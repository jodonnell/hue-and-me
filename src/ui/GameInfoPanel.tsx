import { memo, type ReactNode } from 'react'
import type { KeyBindings, KeyLayoutMap } from '@/src/session'
import { MovementKeys } from './MovementKeys'
import { SpawnCustomerButton } from './SpawnCustomerButton'
import { keyLabel, mainKeyLabel, movementKeyGroups } from './prompts'
import { useSettings, useSettingsStore } from './settingsContext'

interface GameInfoPanelProps {
  /** The panel's heading ("Room ABC234", "Solo"); the minimized button shows it too. */
  title: string
  /** The heading's id (the panel is labelled by it). */
  titleId: string
  /** Something worth knowing while playing, shown even while minimized (or `null`). */
  notice?: string | null
  /** Shown first, minimized or not (the day, cash and revenue). */
  header?: ReactNode
  children: ReactNode
}

/**
 * The in-game info panel, top left under the day, cash and revenue (`header`): room code and
 * the Menu button (6.2: the controls help, Back to menu and the debug buttons are in the game
 * menu, `GameMenuExtras`, so the panel fits its box without scrolling). It can be minimized to a small button showing just its title, and
 * restored; the choice is kept in this browser's settings (`infoPanelMinimized`). Its buttons let go of focus when clicked, since Space (a
 * second Interact key) would otherwise press them again.
 */
export function GameInfoPanel({
  title,
  titleId,
  notice = null,
  header = null,
  children,
}: GameInfoPanelProps) {
  const store = useSettingsStore()
  const { infoPanelMinimized } = useSettings()
  const setMinimized = (minimized: boolean) => store.update({ infoPanelMinimized: minimized })
  const status = notice && (
    <p className="online-notice" role="status">
      {notice}
    </p>
  )

  if (infoPanelMinimized) {
    return (
      <section className="local-test-hud info-panel-minimized" aria-label="Game info">
        {header}
        <button
          type="button"
          className="info-panel-toggle"
          aria-expanded={false}
          title="Show the info panel"
          onClick={(event) => {
            event.currentTarget.blur()
            setMinimized(false)
          }}
        >
          <span className="info-panel-title">{title}</span>
          <span aria-hidden="true"> ▸</span>
          <span className="visually-hidden"> (show info)</span>
        </button>
        {status}
      </section>
    )
  }
  return (
    <section className="local-test-hud" aria-labelledby={titleId}>
      {header}
      <div className="info-panel-head">
        <h1 id={titleId}>{title}</h1>
        <button
          type="button"
          className="info-panel-toggle info-panel-minimize"
          aria-expanded={true}
          aria-label="Minimize the info panel"
          title="Minimize"
          onClick={(event) => {
            event.currentTarget.blur()
            setMinimized(true)
          }}
        >
          <span aria-hidden="true">–</span>
        </button>
      </div>
      {status}
      {children}
    </section>
  )
}

/**
 * The controls help: how to walk, and that Interact (with its second key, if any) does
 * everything. Folded by default: open, it covers the pickup area at the desk's west end.
 */
export const ControlsHelp = memo(function ControlsHelp({
  bindings,
  layout,
  extra,
}: {
  bindings: KeyBindings
  layout: KeyLayoutMap
  /** Said after the rest (e.g. "Your partner stands still."). */
  extra?: string
}) {
  const interactKeys = bindings.interact.map((code) => keyLabel(code, layout))
  const zoomKey = mainKeyLabel(bindings, 'zoom', layout)
  const pingKey = mainKeyLabel(bindings, 'ping', layout)
  const quickKey = mainKeyLabel(bindings, 'quickMessage', layout)
  return (
    <details className="hud-help">
      {/* Let go of focus, or Space (a second Interact key) would fold it again. */}
      <summary onClick={(event) => event.currentTarget.blur()}>Controls</summary>
      <p>
        Walk with <MovementKeys groups={movementKeyGroups(bindings, layout)} />. Interact (
        {interactKeys.map((label, index) => (
          <span key={index}>
            {index > 0 && ' or '}
            <kbd>{label}</kbd>
          </span>
        ))}
        ) does everything: take a can, choose its sheen, put cans down and pick them up, use the
        mixer, lid station and shaker, take orders, hand paint to customers, and throw a can away
        (press twice). Hold it at the lid station to lid and hammer in one go. It also carries a
        case or a cartridge from the warehouse shelves to the front supplies and the mixers. The
        store is bigger than the screen, so the view follows you; <kbd>{zoomKey}</kbd> shows the
        whole store and back. <kbd>{pingKey}</kbd> pings what you face (or your spot) for your
        partner; <kbd>{quickKey}</kbd> opens quick messages, sent with 1–8.
        {extra ? ` ${extra}` : ''}
      </p>
    </details>
  )
})

/**
 * What the game menu holds besides Resume, Settings, Save and Leave (6.2: moved out of the
 * top-left info panel so it fits its box): the controls help, and in `vite dev` (or with the
 * debug flags) the debug buttons.
 */
export function GameMenuExtras({
  controls,
  onRestock,
  onSpawnCustomer,
}: {
  controls: ReactNode
  onRestock?: () => void
  onSpawnCustomer?: () => string | null
}) {
  return (
    <div className="game-menu-extras">
      {controls}
      {(onRestock || onSpawnCustomer) && (
        <div className="hud-buttons game-menu-debug">
          {onRestock && (
            <button type="button" className="small-button" onClick={onRestock}>
              Restock (debug)
            </button>
          )}
          {onSpawnCustomer && <SpawnCustomerButton onSpawn={onSpawnCustomer} />}
        </div>
      )}
    </div>
  )
}
