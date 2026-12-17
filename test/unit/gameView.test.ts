import { mountGameView } from '@/src/render/gameView'
import { createGame } from '@/src/sim'

/*
 * Pixi needs WebGL, which jsdom lacks, so `pixi.js` is replaced by a stub whose Application
 * starts or fails on command. Only the mount/teardown lifecycle is checked here.
 */
const pixi = vi.hoisted(() => {
  const apps: { destroy: ReturnType<typeof vi.fn>; settle: (error?: Error) => void }[] = []
  class Application {
    destroy = vi.fn()
    canvas = document.createElement('canvas')
    settle: (error?: Error) => void = () => {}
    init() {
      return new Promise<void>((resolve, reject) => {
        this.settle = (error) => (error ? reject(error) : resolve())
        apps.push(this)
      })
    }
  }
  return { apps, Application }
})

vi.mock('pixi.js', () => ({
  Application: pixi.Application,
  Container: class {},
  Graphics: class {},
  Text: class {},
}))

const store3d = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@/src/render/three/store3d', () => ({ createStore3d: store3d.create }))

const source = {
  getFrame: () => {
    const state = createGame(1)
    return { previous: state, current: state, alpha: 1 }
  },
}

describe('mountGameView lifecycle', () => {
  beforeEach(() => {
    pixi.apps.length = 0
  })

  it('destroys a partly started app when init fails, and rejects ready', async () => {
    const host = document.createElement('div')
    const view = mountGameView(host, { source })
    pixi.apps[0].settle(new Error('no WebGL'))
    await expect(view.ready).rejects.toThrow('no WebGL')
    expect(pixi.apps[0].destroy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
    expect(() => view.destroy()).not.toThrow()
  })

  it('destroys the app without mounting a canvas when unmounted during init', async () => {
    const host = document.createElement('div')
    const view = mountGameView(host, { source })
    view.destroy()
    pixi.apps[0].settle()
    await view.ready
    expect(pixi.apps[0].destroy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('frees the app and rejects ready when the 3D store cannot start', async () => {
    store3d.create.mockImplementation(() => {
      throw new Error('no WebGL 2')
    })
    const host = document.createElement('div')
    const view = mountGameView(host, { source })
    pixi.apps[0].settle()
    await expect(view.ready).rejects.toThrow('no WebGL 2')
    expect(pixi.apps[0].destroy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('canvas')).toBeNull()
    expect(() => view.destroy()).not.toThrow()
  })
})
