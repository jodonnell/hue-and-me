import { Container, Graphics, Text } from 'pixi.js'
import type { CustomerMood } from '@/src/sim'
import { PALETTE } from './palette'

/*
 * What floats above a customer: a round patience meter that empties anticlockwise back to twelve
 * as patience runs out, with a face in the middle showing their mood, and (once they've ordered)
 * a tag with the order number. The face's shape carries the mood (smile, flat mouth, wavy mouth,
 * frown with brows), so no one needs to tell the meter's colours apart.
 */

const RADIUS = 19
const FACE_RADIUS = 12

export const MOOD_COLORS: Readonly<Record<CustomerMood, number>> = {
  happy: 0x3fa35b,
  neutral: 0xf4c63d,
  impatient: 0xf08a3c,
  angry: 0xe0473c,
}

/** The meter and face, centred at (0, -RADIUS) so the badge sits on (0, 0). */
export function drawMoodBadge(g: Graphics, mood: CustomerMood, share: number): void {
  const cy = -RADIUS
  const ink = PALETTE.ink
  g.clear()
  g.circle(0, cy, RADIUS).fill(PALETTE.paper)
  const fraction = Math.min(1, Math.max(0, share))
  if (fraction > 0) {
    const start = -Math.PI / 2
    g.moveTo(0, cy)
      .arc(0, cy, RADIUS - 2, start, start + Math.PI * 2 * fraction)
      .closePath()
      .fill(MOOD_COLORS[mood])
  }
  g.circle(0, cy, RADIUS).stroke({ width: 3, color: ink })
  g.circle(0, cy, FACE_RADIUS).fill(PALETTE.cream).stroke({ width: 2, color: ink })
  const eyeY = cy - 3
  const mouthY = cy + 5
  const line = { width: 2, color: ink, cap: 'round' as const, join: 'round' as const }
  if (mood === 'angry') {
    g.moveTo(-7, eyeY - 6)
      .lineTo(-2, eyeY - 3)
      .stroke(line)
    g.moveTo(7, eyeY - 6)
      .lineTo(2, eyeY - 3)
      .stroke(line)
  }
  g.circle(-4, eyeY, 1.8).fill(ink)
  g.circle(4, eyeY, 1.8).fill(ink)
  switch (mood) {
    case 'happy':
      g.moveTo(-5, mouthY - 1)
        .quadraticCurveTo(0, mouthY + 5, 5, mouthY - 1)
        .stroke(line)
      break
    case 'neutral':
      g.moveTo(-4.5, mouthY + 1)
        .lineTo(4.5, mouthY + 1)
        .stroke(line)
      break
    case 'impatient':
      g.moveTo(-5, mouthY + 1)
        .quadraticCurveTo(-2.5, mouthY - 2, 0, mouthY + 1)
        .quadraticCurveTo(2.5, mouthY + 4, 5, mouthY + 1)
        .stroke(line)
      break
    case 'angry':
      g.moveTo(-5, mouthY + 3)
        .quadraticCurveTo(0, mouthY - 3, 5, mouthY + 3)
        .stroke(line)
      break
  }
}

/** A small "#12" tag, its left edge middle at (0, 0). */
export function createOrderTag(orderNumber: number): Container {
  const label = new Container()
  const text = new Text({
    text: `#${orderNumber}`,
    resolution: 2,
    style: {
      fontFamily: 'system-ui, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
      fontSize: 20,
      fontWeight: '700',
      fill: PALETTE.ink,
    },
  })
  const padX = 7
  const padY = 1
  const width = text.width + padX * 2
  const height = text.height + padY * 2
  const pill = new Graphics()
    .roundRect(0, -height / 2, width, height, 7)
    .fill(PALETTE.cream)
    .stroke({ width: 2.5, color: PALETTE.ink })
  text.position.set(padX, -height / 2 + padY)
  label.addChild(pill, text)
  return label
}

/** Badge and tag together for one customer, positioned by the caller. */
export interface CustomerBadge {
  root: Container
  meter: Graphics
  tag: Container | null
  /** What the meter shows now (mood and share in 1/48 steps), so it's redrawn only on change. */
  drawnKey: string
  tagNumber: number | null
}

export function createCustomerBadge(): CustomerBadge {
  const root = new Container()
  const meter = new Graphics()
  root.addChild(meter)
  return { root, meter, tag: null, drawnKey: '', tagNumber: null }
}

/** Brings a badge up to date with a customer's mood, patience share and order number. */
export function updateCustomerBadge(
  badge: CustomerBadge,
  mood: CustomerMood,
  share: number,
  orderNumber: number | null
): void {
  const key = `${mood}/${Math.round(share * 48)}`
  if (key !== badge.drawnKey) {
    badge.drawnKey = key
    drawMoodBadge(badge.meter, mood, Math.round(share * 48) / 48)
  }
  if (orderNumber !== badge.tagNumber) {
    badge.tag?.destroy({ children: true })
    badge.tag = null
    badge.tagNumber = orderNumber
    if (orderNumber !== null) {
      badge.tag = createOrderTag(orderNumber)
      badge.tag.position.set(RADIUS + 4, -RADIUS)
      badge.root.addChild(badge.tag)
    }
  }
}
