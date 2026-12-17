import { DECOR_PLACES, LAMP_SPACING, entranceDoorways, planLamps } from '@/src/render'
import {
  AMBIENCE,
  AMBIENCE_EASE_MS,
  doorOpenings,
  easeAmbience,
  windowOpenings,
} from '@/src/render/lighting'
import { DOOR_LEAF } from '@/src/render/storeDecor'
import { CONFIG, createStoreLayout, expansionRows, tileAt } from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)

describe('wall lamps', () => {
  it('hang on back wall tiles with floor in front, spaced along the wall, never under the sign or a plant', () => {
    const lamps = planLamps(layout)
    // (9.2: four in the starting store, the west wall's lamp over the window gone with it moved.)
    expect(lamps.length).toBeGreaterThanOrEqual(4)
    for (const lamp of lamps) {
      const [wx, wy, fx, fy] =
        lamp.face === 'south' ? [lamp.along, 0, lamp.along, 1] : [0, lamp.along, 1, lamp.along]
      expect(tileAt(layout, wx, wy)?.kind).toBe('wall')
      expect(tileAt(layout, fx, fy)?.kind).toBe('floor')
      for (const place of DECOR_PLACES) {
        if (place.kind !== 'storeSign' && place.kind !== 'hangingPlant') continue
        const width = place.kind === 'storeSign' ? 2 : 1
        const covered =
          place.face === lamp.face && lamp.along >= place.along && lamp.along < place.along + width
        expect(covered).toBe(false)
      }
    }
    const north = lamps.filter((l) => l.face === 'south').map((l) => l.along)
    for (let i = 1; i < north.length; i++) {
      expect((north[i] - north[i - 1]) % LAMP_SPACING).toBe(0)
    }
  })

  it('reach new walls as the store grows', () => {
    const grown = createStoreLayout({ ...CONFIG.store, rows: expansionRows(4, CONFIG) })
    expect(planLamps(grown).length).toBeGreaterThanOrEqual(planLamps(layout).length)
  })
})

describe('sunlight', () => {
  const door = entranceDoorways(layout)[0]

  it('comes through each shut leaf as one pane of glass, less the sign', () => {
    const openings = doorOpenings(door, 0)
    // The east leaf's whole pane, and the west leaf's pane in four pieces round its plaque.
    expect(openings).toHaveLength(5)
    const top = Math.max(...openings.map((o) => o.z1))
    expect(top).toBe(DOOR_LEAF.glassTop)
    for (const o of openings) {
      expect(o.a0).toBeGreaterThanOrEqual(door.x)
      expect(o.a1).toBeLessThanOrEqual(door.x + door.width)
    }
  })

  it('pours through the gap as the doors slide open, until the whole doorway is lit', () => {
    const open = doorOpenings(door, 1)
    expect(open).toEqual([
      {
        face: 'south',
        at: door.y + DOOR_LEAF.line,
        a0: door.x,
        a1: door.x + door.width,
        z0: 0,
        z1: DOOR_LEAF.height,
      },
    ])
    const half = doorOpenings(door, 0.5)
    const middle = door.x + door.width / 2
    expect(half.some((o) => o.a0 === middle - 0.5 && o.a1 === middle + 0.5)).toBe(true)
  })
})

describe('windows', () => {
  it('let light in through four panes each, on the west wall', () => {
    const panes = windowOpenings(layout)
    expect(panes.length).toBeGreaterThan(0)
    expect(panes.length % 4).toBe(0)
    for (const pane of panes) {
      expect(pane.face).toBe('east')
    }
  })
})

describe('the light through the day', () => {
  it('is brightest while open, dims after hours and goes dark with the lamps off at lights out', () => {
    expect(AMBIENCE.open.brightness).toBeGreaterThan(AMBIENCE.afterHours.brightness)
    expect(AMBIENCE.afterHours.brightness).toBeGreaterThan(AMBIENCE.lightsOut.brightness)
    expect(AMBIENCE.lightsOut.lamps).toBe(0)
    expect(AMBIENCE.lightsOut.sun).toBe(0)
  })

  it('eases from one phase to the next, or jumps with reduced motion', () => {
    const from = AMBIENCE.open
    const to = AMBIENCE.lightsOut
    const step = easeAmbience(from, to, AMBIENCE_EASE_MS, false)
    expect(step.brightness).toBeLessThan(from.brightness)
    expect(step.brightness).toBeGreaterThan(to.brightness)
    // About two thirds of the way after one ease time.
    const share = (from.brightness - step.brightness) / (from.brightness - to.brightness)
    expect(share).toBeCloseTo(1 - Math.exp(-1), 5)
    expect(easeAmbience(from, to, 16, true)).toEqual(to)
  })
})
