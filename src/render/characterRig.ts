/*
 * How the players and customers move (`three/characters.ts` poses them): timings in ms, sizes in world
 * pixels, angles in radians.
 */
export const RIG_CONFIG = {
  /** One full stride (a step with each foot). */
  strideMs: 560,
  /** How high the body rises over each planted foot. */
  bob: 3.2,
  /** A lifted foot comes this far off the floor. */
  footLift: 4,
  /** Leaning into the walk. */
  lean: 0.07,
  /** How far the head tilts with the stride. */
  headTilt: 0.05,
  /** Time to get into and out of a walk (the stride eases in and out over it). */
  blendMs: 110,
  /** Breathing while standing: one breath, and how far the torso swells with it. */
  breathMs: 2600,
  breath: 0.018,
  /** Picking up, putting down or turning round: a quick squash that springs back. */
  popMs: 220,
  popSquash: 0.1,
}

/** Eases `walk` towards 1 while moving and 0 while standing, over `RIG_CONFIG.blendMs`. */
export function stepBlend(walk: number, moving: boolean, deltaMs: number): number {
  const step = Math.max(0, deltaMs) / RIG_CONFIG.blendMs
  const next = moving ? walk + step : walk - step
  return Math.min(1, Math.max(0, next))
}
