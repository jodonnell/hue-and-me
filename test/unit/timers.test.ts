// @vitest-environment node
import { createBackgroundTimers, realTimers } from '../../src/session/timers'

/** A stand-in Worker that runs the timer protocol with fake timers on the "worker" side. */
class FakeWorker {
  static last: FakeWorker | null = null
  onmessage: ((event: MessageEvent<number>) => void) | null = null
  onerror: (() => void) | null = null
  terminated = false
  private readonly timeouts = new Map<number, ReturnType<typeof setTimeout>>()

  constructor() {
    FakeWorker.last = this
  }

  postMessage([kind, id, ms]: [string, number, number]) {
    if (kind === 'set') {
      this.timeouts.set(
        id,
        setTimeout(() => this.onmessage?.({ data: id } as MessageEvent<number>), ms)
      )
    } else {
      clearTimeout(this.timeouts.get(id))
    }
  }

  terminate() {
    this.terminated = true
  }
}

describe('background timers', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('fall back to plain timers without workers', () => {
    vi.stubGlobal('Worker', undefined)
    expect(createBackgroundTimers()).toBe(realTimers)
  })

  it('run callbacks through a worker, and cancel them', () => {
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:timers' })
    const timers = createBackgroundTimers()
    const fired: string[] = []
    timers.setTimeout(() => fired.push('a'), 50)
    const cancel = timers.setTimeout(() => fired.push('b'), 60)
    cancel()
    vi.advanceTimersByTime(100)
    expect(fired).toEqual(['a'])
  })

  it('carry on with plain timers if the worker fails', () => {
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:timers' })
    const timers = createBackgroundTimers()
    const fired: string[] = []
    timers.setTimeout(() => fired.push('pending'), 1000)
    FakeWorker.last?.onerror?.()
    expect(FakeWorker.last?.terminated).toBe(true)
    timers.setTimeout(() => fired.push('later'), 10)
    vi.advanceTimersByTime(20)
    expect(fired).toEqual(['pending', 'later'])
  })
})
