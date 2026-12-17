import {
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Euler,
} from 'three'
import { CUSTOMER_LOOKS, LOOKS } from '../art/characters'
import type { CharacterLook } from '../artKeys'
import { RIG_CONFIG, stepBlend } from '../characterRig'
import { PALETTE, shade } from '../palette'
import type { WorldSpot } from '../scene'
import {
  BODY,
  HAND_ON_HANDLE,
  atRest,
  createActor,
  fromBody,
  handOf,
  holdOrReach,
  mixStances,
  newReachPlan,
  planReach,
  reachShare,
  type ActingInput,
  type Face,
  type Place,
} from './acting'
import type { Crowd } from './batching'
import { Builder, type Look } from './builder'
import { blinking, headLag, stepStretch } from './liveliness'
import type { Materials } from './materials'
import { rise, turnTowards } from './space'
import { toOwn } from './work'

/*
 * The players and customers in 3D: the same big-headed people as the 2D art (its colours,
 * sizes and stride, `characterRig.ts`), but solid, so they turn to face any of the eight ways they
 * walk. Each is a few jointed parts, posed every frame: the walk and the breathing here, over the pose
 * they're in (`acting.ts`).
 */

/** Sizes in tiles across and world pixels up. */
const SIZE = {
  hip: { x: 0.095, z: 27 },
  shoulder: BODY.shoulder,
  neck: 62,
  head: { z: BODY.headZ, r: 0.305 },
} as const

interface Person {
  shirt: number
  trousers: number
  skin: number
  hair: number
  style: 'short' | 'cap' | 'bun' | 'bald'
  apron: number | null
  stains: readonly number[]
}

const staff = (look: CharacterLook): Person => {
  const { apron, skin, hair, bun } = LOOKS[look]
  const stains =
    look === 'teal'
      ? [PALETTE.pigments[2], PALETTE.pigments[0], PALETTE.whitePaint]
      : [PALETTE.pigments[1], PALETTE.pigments[3], PALETTE.whitePaint]
  const style = bun ? 'bun' : 'short'
  return { shirt: PALETTE.shirt, trousers: PALETTE.trousers, skin, hair, style, apron, stains }
}

const customer = (index: number): Person => ({
  ...CUSTOMER_LOOKS[Math.abs(Math.trunc(index)) % CUSTOMER_LOOKS.length],
  apron: null,
  stains: [],
})

type PartName = 'torso' | 'head' | 'lids' | 'leg' | 'arm'
type PartShapes = Record<PartName, BufferGeometry>

/** The body's outline, hem to collar: [radius, height]. `out` swells it, for the apron. */
const bodyOutline = (out: number) =>
  [
    [0, 20],
    [0.15, 20],
    [0.19, 22.5],
    [0.205, 30],
    [0.205, 42],
    [0.185, 53],
    [0.13, 61],
    [0.07, 65],
    [0, 66],
  ].map(([r, z]) => [r > 0 ? r + out : 0, z] as const)

function buildTorso(b: Builder, p: Person): void {
  b.lathe(0, 0, bodyOutline(0), { color: p.shirt })
  if (p.apron === null) {
    // A collar and a row of buttons, so a plain shirt reads as one.
    b.ring(0, 0, 62, 0.1, 0.022, { color: shade(p.shirt, 0.22) })
    for (const z of [32, 41, 50]) {
      const z0 = z > 48 ? 0.185 : 0.205
      b.ball(0, z0, z, 0.013, { color: shade(p.shirt, 0.4) })
    }
    return
  }
  const cloth: Look = { color: p.apron }
  const front = bodyOutline(0.012)
  b.lathe(0, 0, front.slice(1, 5), cloth, { from: -1.25, sweep: 2.5 })
  b.lathe(0, 0, front.slice(4, 6), cloth, { from: -0.75, sweep: 1.5 })
  // The belt round the waist, tied behind, and the straps over the shoulders.
  b.ring(0, 0, 39, 0.212, 0.014, cloth)
  for (const side of [-1, 1]) {
    b.ball(side * 0.045, -0.225, 39, 0.042, cloth, 0.7)
    b.rod([side * 0.1, 0.165, 53], [side * 0.085, 0, 66], 0.016, cloth)
    b.rod([side * 0.085, 0, 66], [-side * 0.1, -0.2, 41], 0.016, cloth)
  }
  b.box(
    { u0: -0.075, u1: 0.075, v0: 0.19, v1: 0.226, z0: 29, h: 8 },
    {
      color: shade(p.apron, 0.2),
    }
  )
  p.stains.forEach((color, i) => {
    const a = [-0.6, 0.55, 0.28][i]
    const z = [44, 27, 47][i]
    b.ball(Math.sin(a) * 0.208, Math.cos(a) * 0.208, z, [0.03, 0.024, 0.016][i], { color })
  })
}

/** A place on the face, `turn` to its side and `up` from its middle (radians), `out` tiles proud. */
function onFace(turn: number, up: number, out = 0): [number, number, number] {
  const { r, z } = SIZE.head
  const c = Math.cos(up)
  const k = r + out
  return [Math.sin(turn) * c * k, Math.cos(turn) * c * k, z + Math.sin(up) * k * 78 * 0.96]
}

/** Eyelids, shown for a blink: the eyes' shape in skin, with a lash line. */
function buildLids(b: Builder, p: Person): void {
  for (const side of [-1, 1]) {
    const [u, v, z] = onFace(side * 0.3, -0.05, -0.01)
    b.at(new SphereGeometry(0.042, 12, 10).scale(0.95, 1.3, 0.8), u, v, z, { color: p.skin })
    const [lu, lv, lz] = onFace(side * 0.3, -0.08, 0.022)
    b.ball(lu, lv, lz, 0.026, { color: shade(p.skin, 0.65) }, 0.25)
  }
}

function buildHead(b: Builder, p: Person): void {
  const { r, z } = SIZE.head
  const skin: Look = { color: p.skin }
  b.ball(0, 0, z, r, skin, 0.96)
  // The face looks along +z (south).
  for (const side of [-1, 1]) {
    const [eu, ev, ez] = onFace(side * 0.3, -0.05, -0.014)
    b.at(new SphereGeometry(0.036, 12, 10).scale(0.85, 1.3, 0.7), eu, ev, ez, {
      color: PALETTE.ink,
      finish: 'gloss',
    })
    const [gu, gv, gz] = onFace(side * 0.3 + 0.03, 0.02, 0.012)
    b.ball(gu, gv, gz, 0.009, { color: 0xffffff, finish: 'glow' })
    const [cu, cv, cz] = onFace(side * 0.58, -0.3, -0.026)
    b.ball(cu, cv, cz, 0.05, { color: mixCheek(p.skin) }, 0.7)
    const [hu, hv, hz] = [side * r * 0.98, 0.01, z - 2]
    b.ball(hu, hv, hz, 0.05, { color: shade(p.skin, 0.08) })
  }
  const [mu, mv, mz] = onFace(0, -0.27, -0.004)
  const smile = new TorusGeometry(0.045, 0.009, 6, 14, Math.PI * 0.8)
  b.at(smile.rotateZ(Math.PI * 1.1).rotateX(0.25), mu, mv, mz, { color: shade(p.skin, 0.6) })

  const hair: Look = { color: p.style === 'cap' ? p.shirt : p.hair, finish: 'satin' }
  if (p.style === 'bald') return
  // Hair (or a cap) is a dome a little bigger than the head, tipped back off the face.
  const dome = new SphereGeometry(r + 0.018, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56)
  b.at(dome.scale(1, 0.98, 1).rotateX(p.style === 'cap' ? -0.18 : -0.48), 0, 0, z + 1, hair)
  if (p.style === 'cap') {
    const brim = new SphereGeometry(0.2, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.14, 1)
    b.at(brim.rotateX(0.12), 0, r * 0.95, z + 6, { color: shade(p.shirt, 0.25), finish: 'satin' })
    b.ball(0, -0.04, z + 25, 0.025, { color: shade(p.shirt, 0.25) })
    return
  }
  // A sweep of fringe across the forehead.
  for (const [turn, up, size] of [
    [-0.55, 0.52, 0.1],
    [-0.15, 0.62, 0.11],
    [0.3, 0.6, 0.1],
    [0.7, 0.48, 0.085],
  ]) {
    const [u, v, fz] = onFace(turn, up, -0.055)
    b.ball(u, v, fz, size, hair, 0.75)
  }
  if (p.style === 'bun') b.ball(0, -0.06, z + 28, 0.115, hair)
}

const mixCheek = (skin: number) => {
  const blend = (shift: number, to: number) =>
    Math.round(((skin >> shift) & 0xff) * 0.6 + to * 0.4) << shift
  return blend(16, 0xf0) | blend(8, 0x78) | blend(0, 0x70)
}

/** A leg hanging from its hip at the origin, with a shoe. */
function buildLeg(b: Builder, p: Person): void {
  const down = -SIZE.hip.z
  b.rod([0, 0, -3], [0, 0, down + 8], 0.066, { color: p.trousers })
  b.box(
    { u0: -0.07, u1: 0.07, v0: -0.075, v1: 0.125, z0: down, h: 8, r: 0.05 },
    {
      color: PALETTE.ink,
      finish: 'satin',
    }
  )
}

/** An arm hanging from its shoulder at the origin: a sleeve and a hand. */
function buildArm(b: Builder, p: Person): void {
  const hand = -BODY.armPx
  b.rod([0, 0, 0], [0, 0, hand + 6], 0.06, { color: p.shirt })
  b.ball(0, 0, hand, 0.066, { color: p.skin })
}

/** With the pose they're in, and what else acting goes by. */
export interface FigureInput extends ActingInput {
  x: number
  y: number
  /** The way to face (`headingOf`). */
  heading: number
  carrying: boolean
  opacity: number
  timeMs: number
  /** A face to wear in place of the pose's own. */
  face?: Face | null
  /**
   * What they've just picked up or put down, where, and how long ago (`gestures.ts`): the hands
   * follow through from there. Not while they walk, hold a tool or nothing may move.
   */
  reach?: { spot: WorldSpot; elapsedMs: number } | null
}

export interface Figure {
  group: Group
  /** Where a carried can or supply goes: its base. */
  hold: Group
  /**
   * Where a tool is held, in the hand (`Stance.holding`), with its handle along x: what goes in it
   * is up to whoever gives it (`hammer.ts`).
   */
  grip: Group
  /** Whether a hand holds a tool now. */
  holding(): boolean
  update(input: FigureInput): void
  /** The way it faces now (turning), and how high it's raised by its step (world pixels). */
  heading(): number
  bob(): number
  /** Where a carried thing's foot is now, in their own space (tiles, from their feet), step and all. */
  held(): Readonly<Place>
  destroy(): void
}

export interface Figures {
  player(look: CharacterLook): Figure
  customer(look: number): Figure
  destroy(): void
}

/** Turned to face ahead first, then raised (`Euler` order). */
const GRIP_ORDER: Euler['order'] = 'YZX'

export function createFigures(materials: Materials, crowd: Crowd): Figures {
  const shapes = new Map<string, PartShapes>()
  /** How many people there have been, so each blinks in their own time. */
  let made = 0
  // One matte skin for everyone: solid people share it, fading ones get a see-through copy.
  const solid = materials.get('matte') as MeshStandardMaterial

  function shapesFor(key: string, person: Person): PartShapes {
    let found = shapes.get(key)
    if (!found) {
      const part = (build: (b: Builder, p: Person) => void) => {
        const b = new Builder()
        build(b, person)
        // One mesh per part: the finishes matter little at this size.
        return b.merged()
      }
      found = {
        torso: part(buildTorso),
        head: part(buildHead),
        lids: part(buildLids),
        leg: part(buildLeg),
        arm: part(buildArm),
      }
      shapes.set(key, found)
    }
    return found
  }

  function create(key: string, person: Person): Figure {
    const parts = shapesFor(key, person)
    const meshes: Mesh[] = []
    const mesh = (geometry: BufferGeometry) => {
      const made = new Mesh(geometry, solid)
      made.castShadow = made.receiveShadow = true
      meshes.push(made)
      crowd.add(made)
      return made
    }
    const group = new Group()
    const body = new Group()
    const torso = mesh(parts.torso)
    const head = new Group()
    const face = mesh(parts.head)
    // The head turns about the neck.
    head.position.y = rise(SIZE.neck)
    const lids = mesh(parts.lids)
    lids.castShadow = false
    face.position.y = lids.position.y = -rise(SIZE.neck)
    head.add(face, lids)
    const legs = [1, -1].map((side) => {
      const leg = mesh(parts.leg)
      leg.position.set(side * SIZE.hip.x, rise(SIZE.hip.z), 0)
      return leg
    })
    const arms = [1, -1].map((side) => {
      const arm = mesh(parts.arm)
      arm.position.set(side * SIZE.shoulder.x, rise(SIZE.shoulder.z), 0)
      return arm
    })
    const hold = new Group()
    const grip = new Group()
    body.add(torso, head, ...arms, hold, grip)
    group.add(...legs, body)

    let faded: MeshStandardMaterial | null = null
    /** See-through people can't be drawn with the crowd (`batching.ts`). */
    let drawnAlone = false
    let heading: number | null = null
    const who = made++
    const actor = createActor()
    let lag = 0
    let walk = 0
    let walkMs = 0
    let sinceChange = Infinity
    let carried = false
    let bob = 0
    const hand = { x: 0, y: 0, z: 0 }
    let holding = false
    /** The pose with the hands' holding and reaching on it. */
    const stance = atRest()
    const plan = newReachPlan()
    const spot = { x: 0, y: 0, z: 0 }
    const holdAt = { x: 0, y: 0, z: 0 }
    const held = { x: 0, y: 0, z: 0 }

    function setOpacity(opacity: number): void {
      const seeThrough = opacity < 1
      if (seeThrough) {
        faded ??= solid.clone()
        faded.transparent = true
        faded.opacity = opacity
      }
      if (seeThrough !== drawnAlone) {
        drawnAlone = seeThrough
        for (const m of meshes) {
          if (seeThrough) crowd.remove(m)
          else crowd.add(m)
        }
      }
      for (const m of meshes) {
        m.material = seeThrough && faded ? faded : solid
        m.castShadow = opacity > 0.5
      }
    }

    return {
      group,
      hold,
      grip,
      holding: () => holding,
      update(input) {
        const { still, deltaMs } = input
        const c = RIG_CONFIG
        const before = heading ?? input.heading
        heading = turnTowards(before, input.heading, deltaMs, still)
        lag = headLag(lag, heading - before, deltaMs, still)
        const posed = actor.act(input)
        mixStances(stance, posed, posed, 1)
        const face = input.face ?? stance.face
        lids.visible = face === 'eyesShut' || (!still && blinking(who, input.timeMs))
        sinceChange = input.carrying === carried ? sinceChange + deltaMs : 0
        carried = input.carrying
        walk = still ? 0 : stepBlend(walk, input.moving, deltaMs)
        if (input.moving && !still) walkMs += deltaMs
        else if (walk === 0) walkMs = 0
        const phase = (walkMs / c.strideMs) * Math.PI * 2
        const swing = Math.sin(phase)
        const breath = still ? 0 : Math.sin((input.timeMs / c.breathMs) * Math.PI * 2) * (1 - walk)
        const pop =
          !still && sinceChange < c.popMs ? Math.sin((sinceChange / c.popMs) * Math.PI) : 0
        bob = Math.abs(Math.cos(phase)) * c.bob * walk

        // The hands hold what's carried, or follow through from where it was just picked up or put
        // down. Walking wins at once.
        const { reach } = input
        const share =
          reach && !input.moving && !still && posed.holding === null
            ? reachShare(reach.elapsedMs)
            : 0
        stance.lean += c.lean * walk
        if (reach && share > 0) {
          toOwn(input, heading, reach.spot, spot)
          planReach(spot, stance.lean, plan)
        }
        holdOrReach(stance, share > 0 ? plan : null, share, carried, holdAt)
        hold.position.set(holdAt.x, holdAt.y, holdAt.z)
        fromBody(holdAt, stance.lean, held)
        held.y += rise(bob)

        group.position.set(input.x, 0, input.y)
        group.rotation.y = heading
        body.position.y = rise(bob)
        body.rotation.x = stance.lean
        const tall = (1 + breath * c.breath - pop * c.popSquash) * stepStretch(phase, walk)
        torso.scale.set(1 + (1 - tall) * 0.6, tall, 1 + (1 - tall) * 0.6)
        head.position.y = rise(SIZE.neck) * tall
        // The head, and the hair on it, comes round a moment after the body.
        head.rotation.x = stance.headNod
        head.rotation.y = lag + stance.headTurn
        head.rotation.z = Math.sin(phase - 0.5) * c.headTilt * walk + stance.headTilt
        legs.forEach((leg, i) => {
          const side = i === 0 ? 1 : -1
          leg.rotation.x = -side * swing * 0.6 * walk
          leg.position.y =
            rise(SIZE.hip.z) + rise(Math.max(0, side * Math.cos(phase)) * c.footLift * walk)
        })
        arms.forEach((arm, i) => {
          const side = i === 0 ? 1 : -1
          const { forward, out, stretch } = i === 0 ? stance.left : stance.right
          // (Carrying, both hands hold it whatever the pose: no swing.)
          const swung = carried ? 0 : side * swing * 0.55 * walk
          arm.rotation.set(swung - forward, 0, side * out)
          arm.scale.y = stretch
        })
        // A tool in the hand, held near the end of its handle, which points ahead, raised by the pose.
        holding = stance.holding !== null && !carried
        if (stance.holding !== null) {
          handOf(stance[stance.holding], stance.holding, hand)
          const pitch = stance.toolPitch
          grip.position.set(
            hand.x,
            hand.y + Math.sin(pitch) * HAND_ON_HANDLE,
            hand.z + Math.cos(pitch) * HAND_ON_HANDLE
          )
          grip.rotation.set(0, -Math.PI / 2, pitch, GRIP_ORDER)
        }
        setOpacity(input.opacity)
      },
      heading: () => heading ?? 0,
      bob: () => bob,
      held: () => held,
      destroy() {
        for (const m of meshes) crowd.remove(m)
        group.removeFromParent()
        faded?.dispose()
      },
    }
  }

  // Everyone who may come in, made while the store loads: building a customer as they walk in would
  // hold the game up.
  CUSTOMER_LOOKS.forEach((_, look) => shapesFor(`customer/${look}`, customer(look)))

  return {
    player: (look) => create(`player/${look}`, staff(look)),
    customer: (look) => create(`customer/${look}`, customer(look)),
    destroy() {
      for (const set of shapes.values()) for (const g of Object.values(set)) g.dispose()
      shapes.clear()
    },
  }
}
