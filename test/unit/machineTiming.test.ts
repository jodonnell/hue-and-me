// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  CONFIG,
  machineHammerSeconds,
  machineSealSeconds,
  machineShakeSeconds,
  type Config,
} from '@/src/sim'

describe('machine timing', () => {
  it("gives a machine's own times from its spec", () => {
    expect(machineShakeSeconds('shaker')).toBe(CONFIG.machines.shaker.shakeSeconds)
    expect(machineShakeSeconds('expressShaker')).toBe(CONFIG.machines.expressShaker.shakeSeconds)
    expect(machineSealSeconds('autoLidHammer')).toBe(CONFIG.machines.autoLidHammer.sealSeconds)
  })

  it('falls back to the standard times for a machine without its own', () => {
    expect(machineShakeSeconds('mixer')).toBe(CONFIG.shakeSeconds)
    expect(machineSealSeconds('lidStation')).toBe(CONFIG.hammerSeconds)
    expect(machineHammerSeconds('worktable')).toBe(CONFIG.hammerSeconds)
  })

  it('reads the config it is given', () => {
    const config: Config = {
      ...CONFIG,
      shakeSeconds: 7,
      hammerSeconds: 4,
      machines: {
        ...CONFIG.machines,
        expressShaker: { ...CONFIG.machines.expressShaker, shakeSeconds: 3 },
        lidStation: { ...CONFIG.machines.lidStation, hammerSeconds: 1.5 },
      },
    }
    expect(machineShakeSeconds('expressShaker', config)).toBe(3)
    expect(machineShakeSeconds('mixer', config)).toBe(7)
    expect(machineHammerSeconds('lidStation', config)).toBe(1.5)
    expect(machineHammerSeconds('worktable', config)).toBe(4)
    expect(machineSealSeconds('lidStation', config)).toBe(4)
  })
})
