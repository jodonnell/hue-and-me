import type { KeyBindings, PlayerHud } from '@/src/session'
import { describeCan, hudPrompts } from './prompts'
import { useKeyLayout } from './settingsContext'

interface PlayerHudPanelProps {
  name: string
  hud: PlayerHud
  bindings: KeyBindings
}

/** Bottom-left HUD (the UI spec): the player's name, what they carry and their current prompt. */
export function PlayerHudPanel({ name, hud, bindings }: PlayerHudPanelProps) {
  const prompts = hudPrompts(hud, bindings, useKeyLayout())
  return (
    <section className="player-hud" aria-label="Player status">
      <p className="player-hud-name">{name}</p>
      <p className="player-hud-carrying">
        {hud.carrying ? `Carrying: ${describeCan(hud.carrying)}` : 'Hands free'}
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
