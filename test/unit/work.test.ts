// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BODY, hammerReaches } from '@/src/render/three/acting'
import {
  farSide,
  newPlan,
  planHammering,
  planPouring,
  planTakingOrder,
  pourArmCovers,
} from '@/src/render/three/work'
import { pourStreams } from '@/src/render/effects'
import { rise } from '@/src/render/three/space'
import { LID_CAN } from '@/src/render/artHeights'
import {
  CONFIG,
  POUR_FLOW_FULL,
  interactionPoint,
  withExpansions,
  withMachines,
  type GameState,
  type Station,
} from '@/src/sim'
import { openGame } from './simHelpers'

/* Where a working player's work is, for their pose: which way they face, and with which arm. */

const SCALE = CONFIG.positionScale

/** The way a heading points, on the floor (x east, y south). */
const ahead = (heading: number) => ({ x: Math.sin(heading), y: Math.cos(heading) })

/** Every hand station of `type` in the biggest store, with every machine bought. */
function stationsOf(type: Station['type']): { state: GameState; stations: Station[] } {
  const state = openGame(1)
  const machines = ['mixer', 'mixer', 'mixer', 'lidStation', 'lidStation', 'lidStation'] as const
  const layout = withMachines(withExpansions(state.layout, CONFIG.expansions.length), [
    ...machines,
  ]).layout
  return {
    state: { ...state, layout },
    stations: layout.stations.filter((s) => s.type === type && s.machine !== 'autoLidHammer'),
  }
}

/** Places to stand at a station's working side: snug against it, farther off, and to each end. */
function standings(station: Station, slot: number | null): { x: number; y: number }[] {
  const spot = interactionPoint(station, slot)
  const out = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[station.facing]
  const across = [out[1], out[0]]
  const places: { x: number; y: number }[] = []
  for (const away of [0.32, 0.5, 0.8]) {
    for (const side of [-0.45, -0.2, 0, 0.2, 0.45]) {
      places.push({
        x: spot.x / SCALE + out[0] * away + across[0] * side,
        y: spot.y / SCALE + out[1] * away + across[1] * side,
      })
    }
  }
  return places
}

describe('which arm is further from the camera', () => {
  it('goes by the camera in the south-east', () => {
    // Facing north (their back to it), their left is further; facing south, their right.
    expect(farSide(Math.PI)).toBe('left')
    expect(farSide(0)).toBe('right')
    // Facing east, their left is to the north: further. Facing west, it's their right.
    expect(farSide(Math.PI / 2)).toBe('left')
    expect(farSide(-Math.PI / 2)).toBe('right')
  })
})

describe('hammering', () => {
  const { stations } = stationsOf('lidStation')

  it('faces the lid, the swinging shoulder in line with it, and swings with the nearer arm', () => {
    expect(stations.length).toBeGreaterThan(1)
    for (const station of stations) {
      for (const player of standings(station, 0)) {
        const plan = newPlan()
        planHammering(player, station, 0, plan)
        const { aim, heading } = plan
        const sign = aim.side === 'left' ? 1 : -1
        expect(aim.at.x).toBeCloseTo(sign * BODY.shoulder.x, 6)
        expect(aim.at.z).toBeGreaterThan(0)
        // The arm nearer the camera, so the blow shows.
        const lid = { x: station.x + LID_CAN.u - player.x, y: station.y + LID_CAN.v - player.y }
        expect(aim.side).not.toBe(farSide(Math.atan2(lid.x, lid.y)))
        // Looking at the lid, ahead.
        const facing = ahead(heading)
        expect(facing.x * lid.x + facing.y * lid.y).toBeGreaterThan(0.5 * Math.hypot(lid.x, lid.y))
      }
    }
  })

  it('reaches the lid from in front of the bench, up to half a tile off', () => {
    for (const station of stations) {
      const places = standings(station, 0)
      for (const player of [1, 2, 3, 6, 7, 8].map((i) => places[i])) {
        expect(
          planHammering(player, station, 0.5, newPlan()),
          `${station.id} ${station.facing} ${player.x},${player.y}`
        ).toBe(true)
      }
    }
  })

  it('leaves the hammer be from too far off to reach, or from right on top of the lid', () => {
    const station = stations[0]
    const lid = { x: station.x + LID_CAN.u, y: station.y + LID_CAN.v }
    const plan = newPlan()
    expect(planHammering({ x: lid.x, y: lid.y + 2.5 }, station, 0, plan)).toBe(false)
    expect(hammerReaches(plan.aim)).toBe(false)
    expect(planHammering(lid, station, 0, plan)).toBe(false)
  })

  it('carries the raise through', () => {
    const plan = newPlan()
    planHammering(standings(stations[0], 0)[0], stations[0], 0.7, plan)
    expect(plan.aim.amount).toBe(0.7)
  })
})

describe('pouring', () => {
  const ingredients = [...CONFIG.ingredients.map((i) => i.id), 'water', 'resin']

  /** Everyone pouring at every mixer and base station, from every place to stand. */
  function pours() {
    const all: {
      player: { x: number; y: number }
      stream: ReturnType<typeof pourStreams>[number]
    }[] = []
    for (const type of ['mixer', 'baseStation'] as const) {
      const { state, stations } = stationsOf(type)
      for (const station of stations) {
        for (const ingredient of ingredients) {
          for (const flow of [0.1, 1]) {
            const poured: GameState = {
              ...state,
              unlocks: { ...state.unlocks, ingredients: CONFIG.ingredients.map((i) => i.id) },
              players: state.players.map((p, i) => ({
                ...p,
                mixerLock:
                  i === 0
                    ? {
                        stationId: station.id,
                        slot: 0,
                        canId: 'can-1',
                        pouring: ingredient as never,
                        flow: { level: Math.round(flow * POUR_FLOW_FULL) } as never,
                      }
                    : null,
              })),
            }
            for (const stream of pourStreams(poured)) {
              for (const player of standings(station, 0)) all.push({ player, stream })
            }
          }
        }
      }
    }
    return all
  }

  it('finds pours at mixers facing every way, and at the base station', () => {
    const seen = new Set(pours().map(({ stream }) => stream.stationId))
    expect(seen.size).toBeGreaterThanOrEqual(4)
    expect(seen.has('base-station')).toBe(true)
  })

  it('never puts an arm in front of the can or the stream, at any facing', () => {
    let reaching = 0
    let further = 0
    for (const { player, stream } of pours()) {
      const plan = newPlan()
      planPouring(player, stream, plan)
      expect(pourArmCovers(plan.aim, player, plan.heading, stream)).toBe(false)
      expect(plan.aim.amount).toBe(stream.flow)
      if (plan.aim.reach === 1) reaching++
      if (plan.aim.side === farSide(plan.heading)) further++
    }
    // Most reach all the way, and mostly with the arm on the canister's side.
    const all = pours().length
    expect(reaching).toBeGreaterThan(all * 0.6)
    expect(further).toBeLessThan(all)
  })

  it('uses the arm further from the camera only when the nearer one would hide the stream', () => {
    const counts = { near: 0, shorter: 0, further: 0 }
    for (const { player, stream } of pours()) {
      const plan = newPlan()
      planPouring(player, stream, plan)
      const { aim, heading } = plan
      const near = aim.at.x > 0 ? 'left' : 'right'
      const far = farSide(heading)
      if (aim.side === near && aim.reach === 1) {
        counts.near++
        continue
      }
      // The arm on the canister's side, all the way, would have been in the way.
      expect(pourArmCovers({ ...aim, side: near, reach: 1 }, player, heading, stream)).toBe(true)
      if (aim.side === near) {
        counts.shorter++
        continue
      }
      expect(aim.side).toBe(far)
      expect(pourArmCovers({ ...aim, side: near, reach: 0.75 }, player, heading, stream)).toBe(true)
      counts.further++
    }
    expect(counts.near).toBeGreaterThan(0)
    expect(counts.shorter + counts.further).toBeGreaterThan(0)
  })

  it('faces the can, and looks at it', () => {
    for (const { player, stream } of pours().slice(0, 40)) {
      const plan = newPlan()
      planPouring(player, stream, plan)
      expect(plan.aim.look.x).toBeCloseTo(0, 6)
      expect(plan.aim.look.z).toBeGreaterThan(0)
    }
  })
})

describe('taking an order', () => {
  const state = openGame(1)
  const register = state.layout.stations.find((s) => s.type === 'register')!
  const spot = interactionPoint(register, null)
  const player = { x: spot.x / SCALE, y: spot.y / SCALE - 0.35 }
  const customer = { x: register.x + 0.5, y: register.y + 1.5 }

  it('faces the customer across the register and taps at its keys', () => {
    const plan = newPlan()
    planTakingOrder(player, register, customer, plan)
    const way = ahead(plan.heading)
    const to = { x: customer.x - player.x, y: customer.y - player.y }
    expect((way.x * to.x + way.y * to.y) / Math.hypot(to.x, to.y)).toBeCloseTo(1, 6)
    // The keys are ahead, within an arm's stretch, and the customer's face further on.
    expect(plan.aim.at.z).toBeGreaterThan(0.2)
    expect(Math.hypot(plan.aim.at.x, plan.aim.at.z)).toBeLessThan(0.8)
    expect(plan.aim.look.z).toBeGreaterThan(plan.aim.at.z)
    expect(plan.aim.look.y).toBeCloseTo(rise(BODY.headZ), 6)
    // Square on to the keys: the arm nearer the camera.
    expect(plan.aim.side).toBe(farSide(plan.heading) === 'left' ? 'right' : 'left')
  })

  it('uses the hand on the side of the keys, if they are off to one side', () => {
    const plan = newPlan()
    planTakingOrder(
      { ...player, x: player.x + 0.4 },
      register,
      { ...customer, x: customer.x + 0.4 },
      plan
    )
    expect(plan.aim.at.x).toBeLessThan(-0.08)
    expect(plan.aim.side).toBe('right')
  })

  it('looks at the keys with nobody there', () => {
    const plan = newPlan()
    planTakingOrder(player, register, null, plan)
    expect(plan.aim.look).toEqual(plan.aim.at)
  })
})
