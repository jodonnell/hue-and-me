import type { KeyBindings, PlayerHud } from '@/src/session'
import { describeCarrying, hudPrompts } from './prompts'
import { useKeyLayout } from './settingsContext'

interface PlayerHudPanelProps {
  name: string
  hud: PlayerHud
  bindings: KeyBindings
}

/**
 * Bottom-left HUD (the UI spec): the player's name, the shared cash, what they carry and their
 * current prompt.
 */
export function PlayerHudPanel({ name, hud, bindings }: PlayerHudPanelProps) {
  const prompts = hudPrompts(hud, bindings, useKeyLayout())
  return (
    <section className="player-hud" aria-label="Player status">
      <p className="player-hud-top">
        <span className="player-hud-name">{name}</span>
        <span className="player-hud-cash" aria-label="Shared cash">
          ${hud.cash}
        </span>
      </p>
      <p className="player-hud-carrying">
        {hud.carrying ? `Carrying: ${describeCarrying(hud.carrying)}` : 'Hands free'}
      </p>
      <p className="player-hud-prompt" aria-live="polite">
        {hud.mixer ? (
          'At the mixer panel'
        ) : hud.sheenPicker ? (
          'Choosing a sheen'
        ) : prompts.length > 0 ? (
          prompts.map((prompt, index) => (
            <span key={index} className="player-hud-prompt-line">
              {prompt.key && <kbd>{prompt.key}</kbd>} {prompt.text}
            </span>
          ))
        ) : (
          <span className="player-hud-idle">Nothing to do here</span>
        )}
      </p>
      {hud.notice && (
        <p className="player-hud-notice" role="status">
          {hud.notice}
        </p>
      )}
    </section>
  )
}
