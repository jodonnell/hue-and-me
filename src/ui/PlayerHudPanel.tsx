import type { KeyBindings, PlayerHud } from '@/src/session'
import { describeCan, hudPrompt } from './prompts'

interface PlayerHudPanelProps {
  name: string
  hud: PlayerHud
  bindings: KeyBindings
}

/** Bottom-left HUD (Phase 11): the player's name, what they carry and their current prompt. */
export function PlayerHudPanel({ name, hud, bindings }: PlayerHudPanelProps) {
  const prompt = hudPrompt(hud, bindings)
  return (
    <section className="player-hud" aria-label="Player status">
      <p className="player-hud-name">{name}</p>
      <p className="player-hud-carrying">
        {hud.carrying ? `Carrying: ${describeCan(hud.carrying)}` : 'Hands free'}
      </p>
      <p className="player-hud-prompt" aria-live="polite">
        {prompt ? (
          <>
            <kbd>{prompt.key}</kbd> {prompt.text}
          </>
        ) : (
          <span className="player-hud-idle">Nothing to do here</span>
        )}
      </p>
    </section>
  )
}
