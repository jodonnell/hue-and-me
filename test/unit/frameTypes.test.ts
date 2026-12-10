// @vitest-environment node
import type { FrameSource, RenderFrame } from '@/src/render/interpolate'
import type { GameFrame, NetGame } from '@/src/session/gameFrame'
import type { LocalGame, LocalGameFrame } from '@/src/session/localGame'

/*
 * Session can't import render, so `GameFrame` restates render's `RenderFrame`. These checks run
 * in the type checker (`tsc -b` covers test/), so the copies can't drift apart.
 */

// Mutually assignable in both directions.
const toRender = (frame: GameFrame): RenderFrame => frame
const toSession = (frame: RenderFrame): GameFrame => frame
// Local and online games can be handed straight to the renderer.
const localAsSource = (game: LocalGame): FrameSource => game
const netAsSource = (game: NetGame): FrameSource => game

describe('frame types', () => {
  it('keeps GameFrame identical to RenderFrame', () => {
    expectTypeOf<GameFrame>().toEqualTypeOf<RenderFrame>()
    expectTypeOf<LocalGameFrame>().toEqualTypeOf<RenderFrame>()
    expectTypeOf(localAsSource).returns.toEqualTypeOf<FrameSource>()
    expect([toRender, toSession, localAsSource, netAsSource]).toHaveLength(4)
  })
})
