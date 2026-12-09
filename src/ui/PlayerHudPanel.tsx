import type { KeyBindings, PlayerHud } from '@/src/session'
import { canPaintColor } from '@/src/render/baseLook'
import { carriedName, type Apron } from '@/src/sim'
import { describeCarrying, hudPrompt } from './prompts'
import { useKeyLayout } from './settingsContext'

interface PlayerHudPanelProps {
  name: string
  /** This player's apron (the colour of their name, as in the store). Default teal. */
  apron?: Apron
  hud: PlayerHud
  bindings: KeyBindings
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`
}

/**
 * Bottom-left HUD (the UI spec): the player's name in their apron colour, what they carry (its
 * code, as its tag in the store shows it, with a swatch of its paint) and their current prompt.
 * The panel grows to fit; `hudLayout.ts` models it at its tallest.
 */
export function PlayerHudPanel({ name, apron = 'teal', hud, bindings }: PlayerHudPanelProps) {
  const prompt = hudPrompt(hud, bindings, useKeyLayout())
  const { carrying } = hud
  // 8.3: the whole can's colour, its base included, as its tag in the store shows it.
  const swatch = carrying ? canPaintColor(carrying) : null
  return (
    <section className={`player-hud apron-${apron}`} aria-label="Player status">
      <p className="player-hud-top">
        <span className="apron-dot" aria-hidden="true" />
        <span className="player-hud-name">{name}</span>
      </p>
      <p className="player-hud-carrying">
        {swatch !== null && (
          <span className="carry-swatch" style={{ background: hex(swatch) }} aria-hidden="true" />
        )}
        {carrying
          ? `Carrying: ${describeCarrying(carrying)}`
          : hud.carryingSupply
            ? `Carrying: ${capitalize(carriedName(hud.carryingSupply))}`
            : 'Hands free'}
      </p>
      {hud.notice ? (
        // A refusal (e.g. nothing poured) takes the prompt's place for its few seconds, so the
        // panel is never taller than a prompt makes it.
        <p className="player-hud-notice" role="status">
          {hud.notice}
        </p>
      ) : (
        <p className="player-hud-prompt" aria-live="polite">
          {hud.mixer ? (
            hud.mixer.kind === 'base' ? (
              'At the base station'
            ) : (
              'At the mixer panel'
            )
          ) : hud.supplyPicker ? (
            hud.supplyPicker.kind === 'cartridgeRack' ? (
              'Choosing a cartridge'
            ) : (
              'Choosing resin or powder'
            )
          ) : prompt ? (
            <span className="player-hud-prompt-line">
              {prompt.key && <kbd>{prompt.key}</kbd>} {prompt.text}
            </span>
          ) : (
            <span className="player-hud-idle">Nothing to do here</span>
          )}
        </p>
      )}
    </section>
  )
}
