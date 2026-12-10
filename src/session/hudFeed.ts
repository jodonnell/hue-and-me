import type { Config, GameState, PlayerId } from '@/src/sim'
import type { PlayableGame } from './gameFrame'
import { selectPlayerHud, shareHud } from './hud'
import { createProductionPanels, type ProductionPanels } from './panels'
import { createNotifier } from './viewStore'

/** The HUD half of a game: what local, host and guest games share. */
export interface HudFeed extends Pick<
  PlayableGame,
  'getHud' | 'subscribe' | 'sendPanel' | 'setPour' | 'closeSupplyPicker'
> {
  /** The production panels whose state the HUD shows. */
  readonly panels: ProductionPanels
  /** Reads the HUD again and tells the listeners if anything on it changed. */
  update(): void
}

/**
 * The controlled player's HUD, read from `state()` (the state this browser acts on) and the
 * production panels, kept as the same object until something on it changes.
 */
export function createHudFeed({
  selfId,
  config,
  state,
}: {
  selfId: PlayerId
  config: Config
  state: () => GameState
}): HudFeed {
  const listeners = createNotifier()
  const select = () =>
    selectPlayerHud(state(), selfId, config, {
      supplyPickerFor: panels.supplyPickerFor,
      notice: panels.notice,
      moveWaiting: panels.moveWaiting,
      moveRefusal: panels.moveRefusal,
    })
  const update = () => {
    const next = shareHud(hud, select())
    if (next === hud) return
    hud = next
    listeners.emit()
  }
  const panels = createProductionPanels({ selfId, config, onChange: update })
  let hud = select()
  return {
    panels,
    update,
    getHud: () => hud,
    subscribe: (listener) => listeners.add(listener),
    sendPanel: (command) => panels.send(command),
    setPour: (ingredient) => panels.setPour(ingredient),
    closeSupplyPicker: () => panels.closeSupplyPicker(),
  }
}
