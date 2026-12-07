import {
  CONFIG,
  matchMix,
  mixerTargetOunces,
  pourAt,
  swatchColor,
  totalOunces,
  type Config,
  type GameState,
} from '@/src/sim'

/*
 * What the icon above each mixer shows (Mixing spec step 2), worked out from sim state alone so it can
 * be tested without PixiJS: once the mixer starts pouring, and while a can with paint sits in it,
 * the color it makes in words (code and name, "Custom mix", or how full it will be) and a swatch
 * for looks. Never the pours a player is still entering: those aren't in the state.
 */

export interface MixerIcon {
  stationId: string
  /** "BLU-02 Sky Blue", "Custom mix" or "2/4 oz". */
  text: string
  /** Display color of the mix (looks only), or `null`. */
  swatch: number | null
  /** True while the mixer is pouring. */
  pouring: boolean
}

/** The icons to draw above mixers, one per mixer with something to show. */
export function mixerIcons(state: GameState, config: Config = CONFIG): MixerIcon[] {
  const icons: MixerIcon[] = []
  for (const station of state.layout.stations) {
    if (station.type !== 'mixer') continue
    const target = mixerTargetOunces(state, station.id, 0)
    if (!target || totalOunces(target) === 0) continue
    const match = matchMix(target, config)
    const text =
      match.kind === 'color'
        ? `${match.color.code} ${match.color.name}`
        : match.kind === 'custom'
          ? 'Custom mix'
          : `${totalOunces(target)}/${config.canSizeOunces} oz`
    icons.push({
      stationId: station.id,
      text,
      swatch: swatchColor(target, config),
      pouring: pourAt(state, station.id, 0) !== undefined,
    })
  }
  return icons
}
