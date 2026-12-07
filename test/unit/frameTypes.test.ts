import type { FrameSource, RenderFrame } from '@/src/render/interpolate'
import type { LocalGame, LocalGameFrame } from '@/src/session/localGame'

/*
 * Session can't import render, so `LocalGameFrame` restates render's `RenderFrame`. These checks
 * run in the type checker (`tsc -b` covers test/), so the copies can't drift apart.
 */

// Mutually assignable in both directions.
const toRender = (frame: LocalGameFrame): RenderFrame => frame
const toLocal = (frame: RenderFrame): LocalGameFrame => frame
// A local game can be handed straight to the renderer.
const asSource = (game: LocalGame): FrameSource => game

describe('frame types', () => {
  it('keeps LocalGameFrame identical to RenderFrame', () => {
    expectTypeOf<LocalGameFrame>().toEqualTypeOf<RenderFrame>()
    expectTypeOf(asSource).returns.toEqualTypeOf<FrameSource>()
    expect([toRender, toLocal, asSource]).toHaveLength(3)
  })
})
