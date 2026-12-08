import type { MachineKind } from './types'

/*
 * The machines' canonical order (the shop's), in a module with no other imports so every part of
 * the sim (unlocks, cans, equipment) and the codec and save format list machines the same way.
 */

/**
 * Every machine, in shop order (the worktable and supply rack, sold once the warehouse is bought,
 * come last so the others keep their indexes).
 */
export const MACHINE_KINDS: readonly MachineKind[] = [
  'shaker',
  'expressShaker',
  'dualShaker',
  'mixer',
  'advancedMixer',
  'lidStation',
  'autoLidHammer',
  'worktable',
  'supplyRack',
]
