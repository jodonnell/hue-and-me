import { cansForGuestFrame } from '../../src/session/guestGame'
import { emptyCanContents, type Can, type CanLocation } from '../../src/sim'

const can = (id: string, location: CanLocation): Can => ({
  id,
  ...emptyCanContents(),
  location,
  assignment: null,
})
const hands = (playerId: 'p1' | 'p2'): CanLocation => ({ kind: 'player', playerId })
const slot = (n: number): CanLocation => ({ kind: 'slot', stationId: 'front-counter', slot: n })

describe('cans on the guest screen', () => {
  it("draws the partner's cans as of the partner's snapshot", () => {
    const drawn = [can('can-1', hands('p1'))]
    const latest = [can('can-1', slot(0))]
    expect(cansForGuestFrame(drawn, latest, 'p2')).toEqual(drawn)
  })

  it("draws this player's own cans as of the newest snapshot", () => {
    // Picked up (newest) while the older snapshot still had it in a slot.
    expect(cansForGuestFrame([can('can-1', slot(1))], [can('can-1', hands('p2'))], 'p2')).toEqual([
      can('can-1', hands('p2')),
    ])
    // Put down: in the slot at once.
    expect(cansForGuestFrame([can('can-1', hands('p2'))], [can('can-1', slot(1))], 'p2')).toEqual([
      can('can-1', slot(1)),
    ])
    // Taken from the supply: in hand at once.
    expect(cansForGuestFrame([], [can('can-2', hands('p2'))], 'p2')).toEqual([
      can('can-2', hands('p2')),
    ])
    // Thrown away: gone at once.
    expect(cansForGuestFrame([can('can-1', hands('p2'))], [], 'p2')).toEqual([])
  })

  it("never draws two cans in one slot when the player's newest move fills it", () => {
    // The older snapshot still has the partner's can in slot 0, which the partner has since
    // taken; this player has put its own can there.
    const drawn = [can('can-1', slot(0)), can('can-2', hands('p2'))]
    const latest = [can('can-1', hands('p1')), can('can-2', slot(0))]
    expect(cansForGuestFrame(drawn, latest, 'p2')).toEqual([can('can-2', slot(0))])
  })
})
