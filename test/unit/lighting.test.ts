import {
  DECOR_PLACES,
  LAMP_SPACING,
  entranceDoorways,
  planLamps,
  screenToWorld,
} from '@/src/render'
import {
  AMBIENCE,
  AMBIENCE_EASE_MS,
  doorOpenings,
  easeAmbience,
  gradeMatrix,
  planLampLights,
  planWallShade,
  sunPatch,
  sunShaft,
  windowOpenings,
  convexHull,
} from '@/src/render/lighting'
import { DOOR_LEAF } from '@/src/render/storeDecor'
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

  it('falls inside the store, north of the doorway', () => {
    for (const openness of [0, 0.5, 1]) {
      const patches = doorOpenings(door, openness).map(sunPatch)
      expect(patches.length).toBeGreaterThan(0)
      for (const patch of patches) {
        for (let i = 0; i < patch.length; i += 2) {
          const p = screenToWorld(patch[i], patch[i + 1])
          expect(p.y).toBeLessThanOrEqual(door.y + DOOR_LEAF.line + 1e-9)
          // Inside the room it lands on floor (on the doorway's own row the ledge covers it).
          if (p.y >= door.y) continue
          const tile = tileAt(layout, Math.floor(p.x), Math.floor(p.y))
          expect(tile?.kind).not.toBe('wall')
        }
      }
    }
  })
})

describe('windows', () => {
  it('let light in through four panes each, thrown east into the store', () => {
    const panes = windowOpenings(layout)
    expect(panes.length).toBeGreaterThan(0)
    expect(panes.length % 4).toBe(0)
    for (const pane of panes) {
      expect(pane.face).toBe('east')
      const patch = sunPatch(pane)
      for (let i = 0; i < patch.length; i += 2) {
        const p = screenToWorld(patch[i], patch[i + 1])
        expect(p.x).toBeGreaterThan(1)
        expect(tileAt(layout, Math.floor(p.x), Math.floor(p.y))?.kind).not.toBe('wall')
      }
    }
  })

  it('show a shaft of light from the glass to the floor that holds both', () => {
    const pane = windowOpenings(layout)[0]
    const shaft = sunShaft(pane)
    const patch = sunPatch(pane)
    const xs = shaft.filter((_, i) => i % 2 === 0)
    for (let i = 0; i < patch.length; i += 2) {
      expect(patch[i]).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-9)
      expect(patch[i]).toBeLessThanOrEqual(Math.max(...xs) + 1e-9)
    }
  })
})

describe('convexHull', () => {
  it('keeps the corners and drops points inside', () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
      { x: 2, y: 2 },
    ])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual({ x: 2, y: 2 })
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

  it('grades the colour channels by brightness and warmth', () => {
    const m = gradeMatrix(AMBIENCE.open)
    expect(m).toHaveLength(20)
    expect(m[0]).toBeCloseTo(AMBIENCE.open.red)
    expect(m[12]).toBeCloseTo(AMBIENCE.open.blue)
    expect(m[18]).toBe(1)
  })
})
