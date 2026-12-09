import {
  DECOR_PLACES,
  LAMP_SPACING,
  entranceDoorways,
  planLamps,
  screenToWorld,
} from '@/src/render'
import { planLampLights, planSunPatches, planWallShade } from '@/src/render/lighting'
import { CONFIG, createStoreLayout, expansionRows, tileAt } from '@/src/sim'

const layout = createStoreLayout(CONFIG.store)

describe('wall lamps', () => {
  it('hang on back wall tiles with floor in front, spaced along the wall, never under the sign or a plant', () => {
    const lamps = planLamps(layout)
    expect(lamps.length).toBeGreaterThan(4)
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

  it('cast light on their wall and on the floor in front of it', () => {
    const lamps = planLamps(layout)
    const lights = planLampLights(layout)
    expect(lights).toHaveLength(lamps.length)
    lights.forEach((light, i) => {
      const floor = screenToWorld(light.floor.x, light.floor.y)
      const lamp = lamps[i]
      if (lamp.face === 'south') expect(floor.y).toBeGreaterThan(1)
      else expect(floor.x).toBeGreaterThan(1)
      // The wall glow is above the floor point under it.
      expect(light.wall.y).toBeLessThan(light.floor.y)
    })
  })
})

describe('sunlight', () => {
  it('falls inside the store, north of each front doorway', () => {
    const patches = planSunPatches(layout)
    const doors = entranceDoorways(layout)
    expect(patches.length).toBeGreaterThan(0)
    const doorY = doors[0].y
    for (const patch of patches) {
      for (let i = 0; i < patch.length; i += 2) {
        const p = screenToWorld(patch[i], patch[i + 1])
        expect(p.y).toBeLessThanOrEqual(doorY + 1e-9)
        const tile = tileAt(layout, Math.floor(p.x), Math.floor(p.y))
        expect(tile?.kind).not.toBe('wall')
      }
    }
  })
})

describe('the shadow at the foot of the tall walls', () => {
  it('lines every floor tile against the north or west wall', () => {
    const strips = planWallShade(layout)
    for (const strip of strips) {
      const wall = strip.face === 'south' ? tileAt(layout, strip.x, 0) : tileAt(layout, 0, strip.y)
      expect(wall?.kind).toBe('wall')
      expect(tileAt(layout, strip.x, strip.y)?.kind).not.toBe('wall')
    }
    expect(strips.some((s) => s.face === 'south')).toBe(true)
    expect(strips.some((s) => s.face === 'east')).toBe(true)
  })
})
