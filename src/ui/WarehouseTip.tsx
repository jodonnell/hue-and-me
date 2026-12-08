import type { KeyBindings, KeyLayoutMap } from '@/src/session'
import { mainKeyLabel } from './prompts'
import { useSettings, useSettingsStore } from './settingsContext'

/*
 * The one-time warehouse tip (5.5): once a campaign's warehouse can be bought (or is), a small
 * card explains it. Dismissing it is remembered in this browser's settings, so each player sees
 * it once, whichever campaign they're in.
 */

export function WarehouseTip({
  unlocked,
  bindings,
  layout,
  left = false,
}: {
  /** Sit on the left (the color book or the order list has the right side). */
  left?: boolean
  /** The warehouse is for sale or owned in this game. */
  unlocked: boolean
  bindings: KeyBindings
  layout: KeyLayoutMap
}) {
  const store = useSettingsStore()
  const { warehouseTipSeen } = useSettings()
  if (!unlocked || warehouseTipSeen) return null
  return (
    <section
      className={`tutorial-card warehouse-tip${left ? ' tutorial-left' : ''}`}
      aria-labelledby="warehouse-tip-title"
    >
      <p className="tutorial-step">Tip</p>
      <h2 id="warehouse-tip-title">The warehouse</h2>
      <p>
        The warehouse is for sale in the shop&apos;s Expansion tab. It opens the door in the east
        wall onto more storage room and floor for machines.
      </p>
      <p>
        Once the store is bigger than the screen, the view follows you;{' '}
        <kbd>{mainKeyLabel(bindings, 'zoom', layout)}</kbd> shows the whole store and back.
      </p>
      <p>Between days, the Arrange tab moves bought machines, also onto the warehouse floor.</p>
      <div className="tutorial-actions">
        <button
          type="button"
          className="small-button"
          onClick={() => store.update({ warehouseTipSeen: true })}
        >
          Got it
        </button>
      </div>
    </section>
  )
}
