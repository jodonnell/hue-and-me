import { Container, Sprite } from 'pixi.js'
import type { ArtAtlas } from './atlas'
import { characterPartKey, type ArtKey, type CharacterPart, type CharacterView } from './artKeys'
import { carriedCanOffset } from './scene'
import { rigPose, stepBlend, type Carry, type Point, type Rig } from './characterRig'

/*
 * A player or customer on screen: a puppet put together from its parts' images each frame, from
 * the pose `characterRig.ts` works out (a stride, a breath, a bounce on picking up, the arms
 * reaching for what it carries).
 *
 * `root` stands at the feet and is depth-sorted with everything else (its `zIndex` is set by the
 * caller). `front` is a second, matching layer for the arms when they hold something in front,
 * so the hands come over the carried can, which is drawn just in front of the body: keep its
 * `zIndex` above the root's with `syncDepth`.
 */

export interface FigureUpdate {
  /** The feet, on screen. */
  x: number
  y: number
  /** The whole figure's art key (`playerKey` or `customerKey`). */
  figure: ArtKey
  view: CharacterView
  flip: boolean
  carry: Carry
  moving: boolean
  deltaMs: number
  /** A steady clock, in ms. */
  timeMs: number
  /** Reduced motion or a paused game: stand still, in pose. */
  still: boolean
}

export interface CharacterFigure {
  root: Container
  front: Container
  update(input: FigureUpdate): void
  /** Where a carried thing stands, from the feet, this frame (it rides the bob and the flip). */
  carryOffset(): { dx: number; dy: number; behind: boolean }
  /** How high the body is raised this frame (for what floats over the head). */
  bob(): number
  syncDepth(): void
  destroy(): void
}

const LIMBS = ['legL', 'legR', 'armL', 'armR', 'handL', 'handR'] as const
const PARTS: readonly CharacterPart[] = ['shadow', ...LIMBS, 'torso', 'head']
/** The torso squashes and breathes about its bottom edge, the waist. */
const WAIST_Y = -20

export function createCharacterFigure(
  layer: Container,
  atlas: ArtAtlas,
  rig: Rig
): CharacterFigure {
  const root = new Container()
  const front = new Container()
  const body = new Container()
  const frontBody = new Container()
  const armsBack = new Container()
  const sprites = new Map<CharacterPart, Sprite>()
  for (const part of PARTS) sprites.set(part, new Sprite())
  const part = (name: CharacterPart) => sprites.get(name) as Sprite
  root.addChild(part('shadow'), body)
  body.addChild(part('legL'), part('legR'), armsBack, part('torso'), part('head'))
  front.addChild(frontBody)
  layer.addChild(root, front)

  let key: ArtKey | null = null
  let walk = 0
  let walkMs = 0
  let sinceChange = Infinity
  let last: { view: CharacterView; flip: boolean; carry: Carry } | null = null
  let bob = 0
  let carry = { dx: 0, dy: 0, behind: false }

  /** Puts a part's image on, turning round `pivot` (in the figure's own pixels). */
  function dress(name: CharacterPart, figure: ArtKey, pivot: Point): void {
    const sprite = part(name)
    const frame = atlas.frame(characterPartKey(figure, name))
    sprite.texture = frame.texture
    sprite.anchor.set(frame.anchor.x, frame.anchor.y)
    sprite.pivot.set(pivot.x, pivot.y)
  }

  function update(input: FigureUpdate): void {
    const { view, flip } = input
    if (input.figure !== key) {
      key = input.figure
      const { hip, shoulder, armLength, neck } = rig
      dress('shadow', key, { x: 0, y: 0 })
      dress('legL', key, { x: -hip.x, y: hip.y })
      dress('legR', key, hip)
      dress('armL', key, { x: -shoulder.x, y: shoulder.y })
      dress('armR', key, shoulder)
      dress('handL', key, { x: -shoulder.x, y: shoulder.y + armLength })
      dress('handR', key, { x: shoulder.x, y: shoulder.y + armLength })
      dress('torso', key, { x: 0, y: WAIST_Y })
      dress('head', key, neck)
    }
    if (last && (last.view !== view || last.flip !== flip || last.carry !== input.carry)) {
      sinceChange = 0
    } else {
      sinceChange += input.deltaMs
    }
    last = { view, flip, carry: input.carry }
    walk = input.still ? 0 : stepBlend(walk, input.moving, input.deltaMs)
    // The stride keeps its place while easing out, and starts from the top when walking again.
    if (input.moving && !input.still) walkMs += input.deltaMs
    else if (walk === 0) walkMs = 0

    const pose = rigPose({
      rig,
      view,
      carry: input.carry,
      walk,
      walkMs,
      timeMs: input.still ? 0 : input.timeMs,
      sinceChangeMs: input.still ? Infinity : sinceChange,
    })
    bob = pose.bob

    for (const layer of [root, front]) {
      layer.position.set(input.x, input.y)
      layer.scale.x = flip ? -1 : 1
    }
    for (const b of [body, frontBody]) {
      b.position.set(0, -pose.bob)
      b.rotation = pose.lean
    }
    // The torso squashes about the waist; what sits on it moves with its top.
    const lifted = (p: Point): Point => ({ x: p.x, y: WAIST_Y + (p.y - WAIST_Y) * pose.scaleY })
    const torso = part('torso')
    torso.position.set(0, WAIST_Y)
    torso.scale.set(pose.scaleX, pose.scaleY)
    const neck = lifted(rig.neck)
    const head = part('head')
    head.position.set(neck.x, neck.y - pose.headRise)
    head.rotation = pose.headTilt

    const hips: [Point, Point] = [rig.hip, { x: -rig.hip.x, y: rig.hip.y }]
    ;(['legR', 'legL'] as const).forEach((name, i) => {
      const leg = part(name)
      leg.position.set(hips[i].x, hips[i].y - pose.legs[i].lift)
      leg.rotation = pose.legs[i].angle
    })
    const shoulders: [Point, Point] = [
      lifted(rig.shoulder),
      lifted({ x: -rig.shoulder.x, y: rig.shoulder.y }),
    ]
    const arms = pose.armsInFront ? frontBody : armsBack
    ;(['R', 'L'] as const).forEach((side, i) => {
      const arm = part(`arm${side}`)
      const hand = part(`hand${side}`)
      if (arm.parent !== arms) arms.addChild(arm, hand)
      arm.position.copyFrom(shoulders[i])
      arm.rotation = pose.arms[i].angle
      arm.scale.y = pose.arms[i].reach
      const rest = i === 0 ? rig.shoulder : { x: -rig.shoulder.x, y: rig.shoulder.y }
      hand.position.set(
        shoulders[i].x + pose.hands[i].x - rest.x,
        shoulders[i].y + pose.hands[i].y - rest.y
      )
    })

    const at = carriedCanOffset(view, flip)
    carry = { ...at, dy: at.dy - pose.bob }
  }

  return {
    root,
    front,
    update,
    carryOffset: () => carry,
    bob: () => bob,
    syncDepth() {
      front.zIndex = root.zIndex + 0.5
      front.visible = root.visible
      front.alpha = root.alpha
    },
    destroy() {
      root.destroy({ children: true })
      front.destroy({ children: true })
    },
  }
}
