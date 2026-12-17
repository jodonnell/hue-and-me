import { Group } from 'three'
import type { Figures, PasserFigure, PasserInput } from './characters'
import { PASSERS, newPassers, passerLook, passersAt, type PasserLook } from './passersBy'
import type { Season } from './seasons'
import { headingOf } from './space'
import type { Weather } from './weather'

/*
 * The passers-by on the far pavement (7.4 of the characters plan), drawn: `PASSERS.most` figures made
 * with the store, each dressed again for whoever it is now (`passersBy.ts` says who walks where).
 */

export interface PasserViewsInput {
  /** The game's time (ms, by its ticks), which who walks where goes by, so both screens agree. */
  gameMs: number
  seed: number
  /** The store's size, in tiles. */
  width: number
  height: number
  season: Season
  weather: Weather
  deltaMs: number
  /** Whether they're drawn at all: not with reduced motion or in high contrast. */
  shown: boolean
}

export interface PasserViews {
  group: Group
  /** Returns how many are walking past (in view or not). */
  update(input: PasserViewsInput): number
  /**
   * Shows them all for the next few frames, dressed in everything, out of sight past the end of the
   * street, so all they're drawn with is made while the store loads.
   */
  warm(width: number, height: number): void
  destroy(): void
}

/** Each figure, who it is now (`Passer.key`, or `null`), and the day it's dressed for. */
interface Walker {
  figure: PasserFigure
  key: number | null
  dressed: { key: number; seed: number; season: Season | null; weather: Weather | null }
  x: number
}

/** How long a warm-up lasts (frames): enough for the reflections and shadows to take their turns. */
const WARM_FRAMES = 4

/** Dressed in everything at once, for the warm-up: hats and all, an umbrella up. */
const EVERYTHING: PasserLook = {
  build: { tall: 1, wide: 1 },
  skin: 0xffffff,
  hair: 'bob',
  hairColor: 0xffffff,
  shirt: 0xffffff,
  trousers: 0xffffff,
  hat: 'woolly',
  hatColor: 0xffffff,
  top: 'raincoat',
  topColor: 0xffffff,
  scarf: 0xffffff,
  umbrella: 0xffffff,
  sunglasses: true,
}

export function createPasserViews(figures: Figures): PasserViews {
  const group = new Group()
  const walkers: Walker[] = Array.from({ length: PASSERS.most }, () => {
    const figure = figures.passerBy()
    figure.group.visible = false
    group.add(figure.group)
    return { figure, key: null, dressed: { key: 0, seed: 0, season: null, weather: null }, x: 0 }
  })
  const passers = newPassers()
  /** Filled in for each figure, so nothing is made each frame. */
  const step: PasserInput = { x: 0, y: 0, heading: 0, moved: 0, deltaMs: 0 }
  let warming = 0
  return {
    group,
    update({ gameMs, seed, width, height, season, weather, deltaMs, shown }) {
      if (warming > 0) {
        warming--
        return 0
      }
      group.visible = shown
      const count = shown ? passersAt(gameMs, seed, width, height, passers) : 0
      for (const walker of walkers) {
        let found = false
        for (let i = 0; i < count; i++) found ||= passers[i].key === walker.key
        if (!found) walker.key = null
      }
      for (let i = 0; i < count; i++) {
        const passer = passers[i]
        let walker: Walker | null = null
        for (const w of walkers) if (w.key === passer.key) walker = w
        const fresh = walker === null
        for (const w of walkers) if (walker === null && w.key === null) walker = w
        if (walker === null) continue
        walker.key = passer.key
        // (Dressed again only when someone new comes, or the day's weather or season changes.)
        const { dressed } = walker
        if (
          fresh ||
          dressed.key !== passer.key ||
          dressed.seed !== seed ||
          dressed.season !== season ||
          dressed.weather !== weather
        ) {
          Object.assign(dressed, { key: passer.key, seed, season, weather })
          walker.figure.dress(passerLook(passer.key, seed, season, weather))
        }
        step.x = passer.x
        step.y = passer.y
        step.heading = headingOf(passer.ahead, 0)
        step.moved = fresh ? 0 : Math.abs(passer.x - walker.x)
        step.deltaMs = deltaMs
        walker.x = passer.x
        walker.figure.update(step)
      }
      for (const walker of walkers) walker.figure.group.visible = walker.key !== null
      return count
    },
    warm(width, height) {
      warming = WARM_FRAMES
      group.visible = true
      walkers.forEach((walker, i) => {
        walker.key = null
        walker.dressed.season = null
        walker.figure.dress(EVERYTHING)
        walker.figure.group.visible = true
        step.x = width / 2 - PASSERS.half - i
        step.y = height + PASSERS.lanes.east
        step.heading = headingOf(1, 0)
        step.moved = 0.1
        step.deltaMs = 16
        walker.figure.update(step)
      })
    },
    destroy() {
      for (const { figure } of walkers) figure.destroy()
      group.removeFromParent()
    },
  }
}
