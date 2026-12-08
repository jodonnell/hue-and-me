import { act, fireEvent, render, screen } from '@testing-library/react'
import { interpolateCustomers, type RenderFrame } from '@/src/render/interpolate'
import { customerPose } from '@/src/render/scene'
import { createLocalGame } from '@/src/session/localGame'
import { CONFIG, createGame, openStore, type Customer, type GameState } from '@/src/sim'
import { SpawnCustomerButton } from '@/src/ui/SpawnCustomerButton'

const SCALE = CONFIG.positionScale

function customer(patch: Partial<Customer> = {}): Customer {
  return {
    id: 'customer-1',
    look: 1,
    x: 3500,
    y: 8500,
    tile: { x: 3, y: 8 },
    facingX: 0,
    facingY: -1,
    moving: true,
    phase: 'queueing',
    patience: 900,
    patienceTotal: 900,
    ordering: null,
    orderNumber: null,
    waitSpot: null,
    collectSpot: null,
    exit: null,
    orderSize: 1,
    ...patch,
  }
}

function frame(previous: Customer[], current: Customer[], extra: Partial<RenderFrame> = {}) {
  const game = createGame(1)
  const at = (customers: Customer[]): GameState => ({ ...game, customers })
  return { previous: at(previous), current: at(current), alpha: 0.5, ...extra }
}

describe('drawing customers', () => {
  it('places customers between their last two positions', () => {
    const [view] = interpolateCustomers(
      frame([customer({ y: 8500 })], [customer({ y: 8375 })], { alpha: 0.4 })
    )
    expect(view.x).toBeCloseTo(3.5)
    expect(view.y).toBeCloseTo((8500 - 0.4 * 125) / SCALE)
    expect(view.look).toBe(1)
  })

  it('uses the customer alpha when given (the guest draws them like its partner)', () => {
    const [view] = interpolateCustomers(
      frame([customer({ y: 8500 })], [customer({ y: 8000 })], { alpha: 1, customerAlpha: 0 })
    )
    expect(view.y).toBeCloseTo(8.5)
  })

  it('draws a new customer where they are, and snaps long jumps', () => {
    expect(interpolateCustomers(frame([], [customer()]))[0].y).toBeCloseTo(8.5)
    const jumped = interpolateCustomers(frame([customer({ y: 3500 })], [customer({ y: 8500 })]))
    expect(jumped[0].y).toBeCloseTo(8.5)
  })

  it('shows mood, patience share and the order number', () => {
    const views = interpolateCustomers(
      frame(
        [],
        [
          customer({ patience: 900 }),
          customer({ id: 'customer-2', patience: 500, patienceTotal: 1000, orderNumber: 4 }),
          customer({ id: 'customer-3', patience: 300, patienceTotal: 1000 }),
          customer({ id: 'customer-4', patience: 0, patienceTotal: 1000 }),
        ]
      )
    )
    expect(views.map((v) => v.mood)).toEqual(['happy', 'neutral', 'impatient', 'angry'])
    expect(views.map((v) => v.patience)).toEqual([1, 0.5, 0.3, 0])
    expect(views.map((v) => v.orderNumber)).toEqual([null, 4, null, null])
  })

  it('fades customers in as they walk in from outside the store', () => {
    const height = createGame(1).layout.height
    const at = (y: number) => interpolateCustomers(frame([], [customer({ y })]))[0].opacity
    expect(at((height + 0.5) * SCALE)).toBe(0)
    expect(at((height + 0.25) * SCALE)).toBeCloseTo(0.5)
    expect(at(height * SCALE)).toBe(1)
    expect(at(8500)).toBe(1)
  })

  it('has customer art distinct from the aproned players', () => {
    expect(customerPose(2, 0, 1)).toEqual({ key: 'customer/2/front', view: 'front', flip: true })
    expect(customerPose(2, 0, -1).key).toBe('customer/2/back')
  })
})

describe('debug customer spawn', () => {
  it('brings a customer into local play', () => {
    const closed = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      scheduleFrame: () => () => {},
      now: () => 0,
    })
    expect(closed.spawnCustomer()).toBe('The store is closed.')
    const game = createLocalGame({
      readInput: () => ({ moveX: 0, moveY: 0 }),
      scheduleFrame: () => () => {},
      now: () => 0,
      initialState: openStore(createGame(1)),
    })
    expect(game.spawnCustomer()).toBeNull()
    expect(game.getFrame().current.customers).toHaveLength(1)
  })

  it('says why when no customer can come in', () => {
    vi.useFakeTimers()
    try {
      const onSpawn = vi.fn(() => 'The queue is full.')
      render(<SpawnCustomerButton onSpawn={onSpawn} />)
      fireEvent.click(screen.getByRole('button', { name: 'Spawn customer (debug)' }))
      expect(onSpawn).toHaveBeenCalledOnce()
      expect(screen.getByRole('status')).toHaveTextContent('The queue is full.')
      act(() => {
        vi.advanceTimersByTime(3100)
      })
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
