// @vitest-environment node
import { InstancedMesh, Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ART_HEIGHTS, LID_BOARD, LID_CAN, SHAKER_DIAL } from '@/src/render/artHeights'
import {
  blowsToSeal,
  bulbCount,
  hammerBlowTicks,
  hammerBlows,
  hammerRaise,
} from '@/src/render/machineIcons'
import { worldToScreen } from '@/src/render/iso'
import { FOCUS_MARKER_SIZE, dialSpot, focusMarkerSpot, slotSpot } from '@/src/render/scene'
import { createGauges } from '@/src/render/three/gauges'
import { AUTO_HAMMER } from '@/src/render/three/hammer'
import { TOWARDS_CAMERA } from '@/src/render/three/space'
import { CONFIG, createGame, hammerTicks, withMachines, type Station } from '@/src/sim'
import { openGame } from './simHelpers'

/* The gauges built into the 3D store's machines: the hammer's swing, the bulbs and the dials. */

const BLOW = hammerBlowTicks(CONFIG)

describe('the hammer’s swing', () => {
  it('lands just as each blow counts, when the sparks and the sound come', () => {
    for (let ticks = 0; ticks <= hammerTicks(CONFIG); ticks++) {
      const raise = hammerRaise(ticks, hammerBlows(ticks))
      if (ticks % BLOW === 0) expect(raise).toBe(0)
      else expect(raise).toBeGreaterThan(0)
    }
  })

  it('goes up, then comes down faster and faster', () => {
    const at = (ticks: number) => hammerRaise(ticks, 1)
    const swing = Array.from({ length: 21 }, (_, i) => at(BLOW * (1 + i / 20)))
    const top = swing.indexOf(Math.max(...swing))
    expect(swing[top]).toBe(1)
    for (let i = 1; i <= top; i++) expect(swing[i]).toBeGreaterThanOrEqual(swing[i - 1])
    const falls = swing.slice(top).map((v, i, all) => (i === 0 ? 0 : all[i - 1] - v))
    for (let i = 2; i < falls.length; i++) expect(falls[i]).toBeGreaterThanOrEqual(falls[i - 1])
  })

  it('waits on the lid when drawn ahead of a blow the game hasn’t counted yet', () => {
    // Drawn a tick ahead, at 10, while the game is still at 9: blow 2 hasn't counted.
    expect(hammerRaise(2 * BLOW, 1)).toBe(0)
    expect(hammerRaise(2 * BLOW + 0.5, 1)).toBe(0)
  })

  it('starts the first blow from where the hammer was waiting', () => {
    expect(hammerRaise(0, 0, 0.6)).toBe(0.6)
    expect(hammerRaise(BLOW * 0.4, 0, 0.6)).toBeGreaterThan(0.6)
    expect(hammerRaise(BLOW, 1, 0.6)).toBe(0)
  })
})

describe('the bulbs', () => {
  const station = (machine: Station['machine']) =>
    ({ type: 'lidStation', machine }) as unknown as Station

  it('have one for each blow: hammered by hand, or by the auto-lid hammer', () => {
    expect(blowsToSeal(hammerTicks(CONFIG))).toBe(hammerBlows(hammerTicks(CONFIG)))
    expect(bulbCount(station('lidStation'), CONFIG, undefined)).toBe(10)
    expect(bulbCount(station('autoLidHammer'), CONFIG, undefined)).toBe(12)
    // The last blow may be a short one.
    expect(blowsToSeal(BLOW * 3 + 1)).toBe(4)
  })

  it('stay as many with the lid station hammer upgrade, whose blows only come quicker', () => {
    const { upgrades } = openGame(1)
    expect(bulbCount(station('lidStation'), CONFIG, { ...upgrades, lidHammer: 2 })).toBe(10)
    expect(
      bulbCount(station('autoLidHammer'), CONFIG, { ...upgrades, autoLidTuneUp: 2 })
    ).toBeLessThan(12)
  })
})

describe('the dials and the auto-lid hammer', () => {
  const game = openGame(1)

  it('stand behind each can, its own for each of a dual shaker’s', () => {
    const shaker = game.layout.stations.find((s) => s.type === 'shaker')!
    const dual: Station = { ...shaker, width: 2, height: 1, slots: 2, facing: 'south' }
    const turned: Station = { ...dual, width: 1, height: 2, facing: 'west' }
    for (const s of [shaker, dual, turned]) {
      for (let slot = 0; slot < s.slots; slot++) {
        const can = slotSpot(s, slot)
        const dial = dialSpot(s, slot)
        // Further from the camera than the can, so it never stands in front of it...
        const away = new Vector3(can.x - dial.x, 0, can.y - dial.y)
        expect(away.dot(new Vector3(TOWARDS_CAMERA.x, 0, TOWARDS_CAMERA.z))).toBeGreaterThan(0)
        // ...and over its own tile, its face clear of the wall behind.
        expect(dial.x - s.x).toBeGreaterThan(SHAKER_DIAL.radius * 0.8)
        expect(dial.y - s.y).toBeGreaterThan(SHAKER_DIAL.radius * 0.8)
        expect(dial.z).toBe(SHAKER_DIAL.z)
      }
    }
    expect(dialSpot(dual, 1).x - dialSpot(dual, 0).x).toBeCloseTo(1)
    expect(dialSpot(turned, 1).y - dialSpot(turned, 0).y).toBeCloseTo(1)
  })

  it('swing the auto-lid hammer’s head down on the can', () => {
    const { u, v, reach } = AUTO_HAMMER
    expect(Math.hypot(LID_CAN.u - u, LID_CAN.v - v)).toBeCloseTo(reach)
    expect(u).toBeLessThan(0.9)
    expect(v).toBeGreaterThan(0.1)
  })
})

describe('the gauges, built again for a new layout', () => {
  const layout = withMachines(createGame(1).layout, ['dualShaker', 'autoLidHammer']).layout
  const parts = (scene: Scene) => scene.children.filter((c) => c instanceof InstancedMesh)

  it('stay hidden in high contrast', () => {
    const scene = new Scene()
    const gauges = createGauges(scene, CONFIG)
    gauges.build(layout)
    gauges.show(false)
    // An expansion, or machines moved: a new layout, still in high contrast.
    gauges.build(layout)
    expect(parts(scene).length).toBeGreaterThan(0)
    for (const part of parts(scene)) expect(part.visible).toBe(false)
    gauges.show(true)
    gauges.build(layout)
    for (const part of parts(scene)) expect(part.visible).toBe(true)
    gauges.destroy()
  })

  it('free the old faces’ shape each time', () => {
    const scene = new Scene()
    const gauges = createGauges(scene, CONFIG)
    gauges.build(layout)
    const freed: string[] = []
    for (const part of parts(scene)) {
      part.geometry.addEventListener('dispose', () => freed.push(part.geometry.uuid))
    }
    gauges.build(layout)
    // The faces' own copy (the bulbs share theirs, kept for the next layout).
    expect(freed).toHaveLength(1)
    gauges.destroy()
  })
})

describe('the focus marker, with the gauges built in', () => {
  const game = openGame(1)
  const facings = ['north', 'east', 'south', 'west'] as const
  const { height, bob } = FOCUS_MARKER_SIZE
  const screen = ({ x, y, z }: { x: number; y: number; z: number }) => worldToScreen(x, y, z)

  it('points down at a shaker’s dial from over it and its "Paused", at every facing', () => {
    const shaker = game.layout.stations.find((s) => s.type === 'shaker')!
    for (const facing of facings) {
      const sideways = facing === 'east' || facing === 'west'
      for (const slots of [1, 2]) {
        const s: Station = {
          ...shaker,
          facing,
          slots,
          width: sideways ? 1 : slots,
          height: sideways ? slots : 1,
        }
        for (let slot = 0; slot < slots; slot++) {
          const tip = screen(focusMarkerSpot(s, slot, true))
          const dial = dialSpot(s, slot)
          const top = screen({ ...dial, z: dial.z + SHAKER_DIAL.top })
          // Right over it, and over "Paused" (about 24 pixels tall) on the dial's lamp.
          expect(Math.abs(tip.x - top.x)).toBeLessThan(1)
          expect(top.y - tip.y).toBeGreaterThanOrEqual(26)
        }
      }
    }
  })

  it('stays under a lid station’s board, bobbing, and over its can', () => {
    const lid = game.layout.stations.find((s) => s.type === 'lidStation')!
    for (const facing of facings) {
      const s: Station = { ...lid, facing }
      const tip = screen(focusMarkerSpot(s, 0, true))
      const board = screen({ x: s.x + LID_BOARD.u, y: s.y + LID_BOARD.v, z: LID_BOARD.z })
      // The board runs across the screen: its bottom edge is level.
      expect(tip.y - height - bob).toBeGreaterThan(board.y)
      const can = slotSpot(s, 0)
      expect(screen({ ...can, z: can.z + ART_HEIGHTS.can }).y).toBeGreaterThan(tip.y)
    }
  })

  it('stays over the can for the flat gauges of high contrast, which stand higher', () => {
    for (const s of game.layout.stations) {
      const can = slotSpot(s, 0)
      expect(focusMarkerSpot(s, 0, false).z).toBeGreaterThan(can.z + ART_HEIGHTS.can)
      expect(focusMarkerSpot(s, 0, false).x).toBe(can.x)
    }
  })
})
