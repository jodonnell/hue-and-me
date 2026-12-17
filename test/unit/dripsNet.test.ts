// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createDripTracker } from '@/src/render/three/drips'
import { CONFIG, mixedBaseContents, type Can, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame } from './simHelpers'
import { SIMULATION_TIMEOUT_MS } from './simHelpers'

/*
 * The paint dried down the mixers (6.1 of the characters plan) online: a guest counts what it sees
 * poured from the host's states (`RenderFrame.hostState`), not from its own pouring predicted among
 * older snapshots, which falls back and fills again once it lets go, and would count twice.
 */

const TICK_MS = 1000 / CONFIG.tickRate
/** Beside the mixer, where the guest (p2) works it, and out of the way, where the host waits. */
const AT_MIXER = { x: 4500, y: 2400 }
const ASIDE = { x: 5500, y: 4500 }

function mixerCan(): Can {
  return {
    id: 'can-1',
    ...mixedBaseContents('matte'),
    location: { kind: 'slot', stationId: 'mixer-1', slot: 0 },
    assignment: null,
  }
}

function game(): GameState {
  const open = openGame(1)
  return {
    ...open,
    players: open.players.map((p) => ({ ...p, ...(p.id === 'p1' ? ASIDE : AT_MIXER) })),
    cans: [mixerCan()],
    nextCanId: 2,
  }
}

describe('drips on a guest', () => {
  for (const latencyMs of [40, 100]) {
    for (const panel of ['mixerTake', 'mixerCancel'] as const) {
      it(
        `count each pour once (${latencyMs} ms, ${panel})`,
        async () => {
          const pair = await netGamePair({ initialState: game(), conditions: { latencyMs } })
          await pair.run(200)
          pair.guestKeys.press('interact')
          await pair.run(400)
          const guest = createDripTracker()
          const host = createDripTracker()
          const each = () => {
            const frame = pair.guest.getFrame()
            guest.update(frame.hostState ?? frame.current)
            host.update(pair.host.state)
          }
          each()
          const start = pair.host.state.cans[0].ounces.white
          pair.guest.setPour('white')
          await pair.run(TICK_MS * 30, 16, each)
          pair.guest.setPour(null)
          await pair.run(TICK_MS * 3, 16, each)
          pair.guest.sendPanel({ kind: panel })
          await pair.run(1500, 16, each)
          const poured = pair.host.state.cans[0].ounces.white - start
          expect(poured).toBeGreaterThan(0)
          expect(host.poured('mixer-1')).toBe(poured)
          expect(guest.poured('mixer-1')).toBe(poured)
        },
        SIMULATION_TIMEOUT_MS
      )
    }
  }
})
