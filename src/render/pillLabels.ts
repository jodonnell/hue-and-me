import { Container, Graphics } from 'pixi.js'
import type { ShelfCard } from './shelfCard'
import type { MixerIcon } from './machineIcons'
import { PALETTE } from './palette'
import { createWords } from './words'

/*
 * The labels over the store drawn as pills: a rounded box with an optional swatch dot and lines of
 * text beside it, centred on its bottom edge (mixer icons, the shelf card).
 * The words carry the meaning; the swatch is for looks.
 */

/** A line of a pill's text. */
export interface PillLine {
  text: string
  fontSize: number
  bold?: boolean
  /** Default ink. */
  fill?: number
}

export interface PillOptions {
  lines: readonly PillLine[]
  /** A dot of colour left of the text (`size` across, `gap` before the text), or none. */
  swatch: { size: number; gap: number; fill: number; border: number } | null
  padX: number
  padY: number
  /** The corners' radius. */
  radius: number
  fill: number
  border: { width: number; color: number }
  /** How far above (0, 0) the bottom edge sits. Default 0. */
  lift?: number
}

/** A pill label (see the module comment), its bottom edge's middle `lift` above (0, 0). */
export function pillLabel({
  lines,
  swatch,
  padX,
  padY,
  radius,
  fill,
  border,
  lift = 0,
}: PillOptions): Container {
  const label = new Container()
  const texts = lines.map(({ text, fontSize, bold, fill = PALETTE.ink }) =>
    createWords(text, { size: fontSize, weight: bold ? '700' : '400', fill })
  )
  const textWidth = Math.max(...texts.map((t) => t.width))
  const width = padX * 2 + (swatch ? swatch.size + swatch.gap : 0) + textWidth
  let height = padY * 2
  for (const t of texts) height += t.height
  const left = -width / 2
  const top = -height - lift
  const pill = new Graphics().roundRect(left, top, width, height, radius).fill(fill).stroke(border)
  const dot = swatch
    ? new Graphics()
        .circle(left + padX + swatch.size / 2, top + height / 2, swatch.size / 2)
        .fill(swatch.fill)
        .stroke({ width: swatch.border, color: PALETTE.ink })
    : null
  const textLeft = swatch ? left + padX + swatch.size + swatch.gap : left + padX
  let y = top + padY
  for (const t of texts) {
    t.position.set(textLeft, y)
    y += t.height
  }
  label.addChild(pill, ...(dot ? [dot] : []), ...texts)
  return label
}

/**
 * A mixer's icon: a swatch and the color's code and name (or "Custom mix", or how full), with
 * "Pouring…" under it while the mixer pours ("Paused" while its pour waits for working hours).
 */
export function createMixerIcon(icon: MixerIcon): Container {
  const sub = icon.pouring ? 'Pouring…' : icon.paused ? 'Paused' : null
  return pillLabel({
    lines: [
      { text: icon.text, fontSize: 22, bold: true },
      ...(sub ? [{ text: sub, fontSize: 17 }] : []),
    ],
    swatch: { size: 22, gap: 8, fill: icon.swatch ?? PALETTE.cream, border: 2 },
    padX: 12,
    padY: 6,
    radius: 12,
    fill: PALETTE.cream,
    border: { width: 3, color: PALETTE.ink },
    lift: 2,
  })
}

/**
 * The card over the shelved can in focus: a swatch, the code and name, and under them the sheen
 * (and "For order #3" when an order wants it).
 */
export function createShelfCard(view: ShelfCard): Container {
  return pillLabel({
    lines: [
      { text: view.title, fontSize: 22, bold: true },
      {
        text: view.forOrder === null ? view.detail : `${view.detail} · For order #${view.forOrder}`,
        fontSize: 18,
      },
    ],
    swatch: { size: 22, gap: 8, fill: view.swatch ?? PALETTE.cream, border: 2 },
    padX: 12,
    padY: 6,
    radius: 12,
    fill: PALETTE.cream,
    border: { width: 3, color: view.forOrder === null ? PALETTE.ink : PALETTE.ticketHighlight },
  })
}
