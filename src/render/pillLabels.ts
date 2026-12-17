import { Container, Graphics, Text } from 'pixi.js'
import type { CharacterLook } from './artKeys'
import type { CanTag, ShelfCard } from './canTags'
import type { MixerIcon } from './machineIcons'
import { PALETTE } from './palette'
import { FONT } from './art/kit'
import { createWords } from './words'

/*
 * The labels over the store drawn as pills: a rounded box with an optional swatch dot and lines of
 * text beside it, centred on its bottom edge (mixer icons, can tags, the shelf card, name tags).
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
  /** The corners' radius, or `round` for half the height. */
  radius: number | 'round'
  fill: number
  border: { width: number; color: number }
  /** Whether players typed any of it, so it may be in any script (see `words.ts`). Default no. */
  typed?: boolean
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
  typed = false,
  lift = 0,
}: PillOptions): Container {
  const label = new Container()
  const texts = lines.map(({ text, fontSize, bold, fill = PALETTE.ink }) => {
    const fontWeight = bold ? '700' : '400'
    if (!typed) return createWords(text, { size: fontSize, weight: fontWeight, fill })
    const style = { fontFamily: FONT, fontSize, fontWeight, fill } as const
    return new Text({ text, resolution: 2, style })
  })
  const textWidth = Math.max(...texts.map((t) => t.width))
  const width = padX * 2 + (swatch ? swatch.size + swatch.gap : 0) + textWidth
  let height = padY * 2
  for (const t of texts) height += t.height
  const left = -width / 2
  const top = -height - lift
  const pill = new Graphics()
    .roundRect(left, top, width, height, radius === 'round' ? height / 2 : radius)
    .fill(fill)
    .stroke(border)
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
 * A can's code tag: a small swatch dot and the code ("BLU-02", or "Custom"; on a shelf with the
 * sheen, "BLU-02 SG"). Paint kept for an order says which ("#3 BLU-02 SG") in the
 * selected-ticket violet.
 */
export function createCanTag(tag: CanTag): Container {
  const wanted = tag.forOrder !== null
  return pillLabel({
    lines: [
      {
        text: wanted ? `#${tag.forOrder} ${tag.text}` : tag.text,
        fontSize: 18,
        bold: true,
        fill: wanted ? PALETTE.cream : PALETTE.ink,
      },
    ],
    swatch: { size: 11, gap: 4, fill: tag.swatch ?? PALETTE.cream, border: 1.5 },
    padX: 6,
    padY: 2,
    radius: 6,
    fill: wanted ? PALETTE.ticketHighlight : PALETTE.cream,
    border: { width: wanted ? 3 : 2, color: PALETTE.ink },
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

/** A rounded name tag in the player's apron colour. */
export function createNameLabel(name: string, look: CharacterLook): Container {
  return pillLabel({
    lines: [{ text: name, fontSize: 24, bold: true }],
    typed: true,
    swatch: null,
    padX: 12,
    padY: 4,
    radius: 'round',
    fill: PALETTE.cream,
    border: { width: 3, color: look === 'teal' ? PALETTE.teal : PALETTE.orange },
    lift: 2,
  })
}
