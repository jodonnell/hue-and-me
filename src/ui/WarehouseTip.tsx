import type { KeyBindings, KeyLayoutMap } from '@/src/session'
import { CONFIG } from '@/src/sim'
import { mainKeyLabel } from './prompts'
import { useSettings, useSettingsStore } from './settingsContext'

/*
 * The one-time warehouse tip (5.5; 5.10: the warehouse is open from day 1): a small card explains
 * it. Dismissing it is remembered in this browser's settings, so each player sees
 * it once, whichever campaign they're in. It sits on the left, over the shop floor, so it never
 * covers the warehouse (east, on the right) it's about, nor the color book or order list.
 */

export function WarehouseTip({
  unlocked,
  bindings,
  layout,
}: {
  /** The store has its warehouse in this game. */
  unlocked: boolean
  bindings: KeyBindings
  layout: KeyLayoutMap
}) {
  const store = useSettingsStore()
  const { warehouseTipSeen } = useSettings()
  if (!unlocked || warehouseTipSeen) return null
  return (
    <section
      className="tutorial-card warehouse-tip tutorial-left"
      aria-labelledby="warehouse-tip-title"
    >
      <p className="tutorial-step">Tip</p>
      <h2 id="warehouse-tip-title">The warehouse</h2>
      <p>
        Through the door in the east wall: everything you buy lands there. Up front only holds a few
        empty cans and sheens, and each mixer canister holds {CONFIG.front.canisterOunces} oz, so
        fetch a case (or a cartridge) from its shelves when one runs low. Installing a cartridge
        throws away what was left in that canister.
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
