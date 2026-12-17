// @vitest-environment node
import { canSpots } from '@/src/render/canSpots'
import { CARRIED_STACK_STEP, SLOT_GROUP_SPREAD } from '@/src/render/deliveryViews'
import { worldToScreen } from '@/src/render/iso'
import { slotSpot } from '@/src/render/scene'
import { CONFIG, createStoreLayout, type Can } from '@/src/sim'
import { testCan } from './simHelpers'

/* Where the labels and arrows over the cans go: where the 3D store draws the cans. */
const layout = createStoreLayout(CONFIG.store)
const stations = new Map(layout.stations.map((s) => [s.id, s]))
const shelf = layout.stations.find((s) => s.type === 'shelf')!
const still = new Map()
const noHands = () => undefined

const can = (id: string, location: Can['location']): Can => testCan(id, location)
const onShelf = { kind: 'slot', stationId: shelf.id, slot: 1 } as const
const inHands = { kind: 'player', playerId: 'p1' } as const

describe('canSpots', () => {
  it('stands a can on its slot, and moves it with its station', () => {
    const spot = slotSpot(shelf, 1)
    const at = worldToScreen(spot.x, spot.y, spot.z)
    const cans = [can('a', onShelf)]
    expect(canSpots(cans, still, noHands, stations).get('a')).toEqual(at)
    const shaking = new Map([[shelf.id, { dx: 2, dy: -1, moveStation: true }]])
    expect(canSpots(cans, shaking, noHands, stations).get('a')).toEqual({
      x: at.x + 2,
      y: at.y - 1,
    })
  })

  it('spreads cans sharing a slot, and stacks those in a player’s hands', () => {
    const slots = canSpots([can('a', onShelf), can('b', onShelf)], still, noHands, stations)
    expect(slots.get('b')!.x - slots.get('a')!.x).toBe(SLOT_GROUP_SPREAD)
    const hands = () => ({ x: 100, y: 50 })
    const held = canSpots([can('a', inHands), can('b', inHands)], still, hands, stations)
    expect(held.get('a')).toEqual({ x: 100, y: 50 })
    expect(held.get('b')).toEqual({ x: 100, y: 50 - CARRIED_STACK_STEP })
  })

  it('has no place for a can whose player or station is not there', () => {
    const gone = can('b', { kind: 'slot', stationId: 'gone', slot: 0 })
    expect(canSpots([can('a', inHands), gone], still, noHands, stations).size).toBe(0)
  })
})
