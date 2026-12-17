import { Container, Graphics, RenderTexture, type Renderer } from 'pixi.js'
import { createWords } from './words'

/*
 * PixiJS builds the shader its shapes and letters share the first time it draws one. Nothing draws
 * one at once in high contrast (the flat gauges come later), so it was built in the middle of play;
 * drawing a shape and a word, out of sight, while the view opens has it ready.
 */

/**
 * Draws a tiny shape and a word into a picture no one sees, once, so their shader is ready: after
 * `prepareWords`.
 */
export function prepareLabels(renderer: Renderer): void {
  const target = RenderTexture.create({ width: 4, height: 4 })
  const scene = new Container()
  scene.addChild(new Graphics().rect(0, 0, 2, 2).fill(0xffffff))
  scene.addChild(createWords('a', { size: 2, fill: 0xffffff }))
  renderer.render({ container: scene, target })
  scene.destroy({ children: true })
  target.destroy(true)
}
