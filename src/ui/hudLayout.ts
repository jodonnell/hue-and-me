import type { CSSProperties } from 'react'
import type { HudSpace, Insets, ScreenRect } from '@/src/render'

/*
 * Where the HUD goes (the UI spec's layout) and how much room each piece may take, in rem, so
 * the play area stays clear:
 *
 * - top band: top left the day, cash and today's revenue (with the info panel folded under them),
 *   top centre the clock and the order tickets, top right served, lost and satisfaction (and the
 *   End day control after hours);
 * - bottom left: the player panel; bottom right: pings and messages, stock warnings, shortcuts.
 *
 * The camera keeps the play area below the top band (`hudInsets`), so the clock and tickets
 * never cover it; the corner boxes sit in the empty corners an isometric store leaves, which
 * `test/unit/hudLayout.test.ts` checks at common window sizes. The CSS takes its limits from
 * `hudStyle` (custom properties), so the boxes really are no bigger than modelled here: anything
 * longer scrolls or is cut inside its box. Overlays the player opens (the color book, the order
 * list, quick messages, the day panel, the expanded info panel) aren't part of it.
 */

export const HUD_LAYOUT = {
  /** Gap between the HUD and the window's edges. */
  edge: 0.75,
  /** Gap between neighbouring HUD boxes. */
  gap: 0.5,
  /**
   * Height of the top band the camera keeps clear with the clock beside the tickets: the clock
   * with its two-line hint, or a ticket card with its scrollbar, whichever is taller.
   */
  topBand: 4.75,
  /**
   * Height of the top band when the window is too narrow (for the UI scale) for the clock and
   * the tickets side by side: the clock and its hint above the tickets.
   */
  stackedBand: 9.75,
  /** Top centre: the clock's column, and the least room the ticket strip gets (one card). */
  clockWidth: 10.5,
  ticketsMinWidth: 11,
  /**
   * Top left: day, cash and revenue over the info panel, folded (`height`: its title row and
   * the online notice line) or open (`expandedHeight`: room code, partner, controls and buttons,
   * scrolling past that).
   */
  topLeft: { width: 15, height: 8.5, expandedHeight: 14 },
  /**
   * Top right: served, lost, satisfaction; after hours also End day with its note and warning.
   * The corners narrow (to `minWidth`) only when the top centre wouldn't fit otherwise.
   */
  topRight: { width: 15, height: 4, afterHoursHeight: 12.5 },
  cornerMinWidth: 12,
  /**
   * Bottom left: the player panel, at its tallest (it grows, never cuts): the name, two lines of
   * what's carried and two of the prompt (or of a refusal notice, which takes its place).
   */
  bottomLeft: { width: 20, height: 10 },
  /**
   * Bottom right: the shortcut buttons along the bottom (up to five, in two rows: `width` ×
   * `shortcutsHeight`), and over their right end pings, messages and stock warnings
   * (`alertsWidth` × `alertsHeight`, the newest kept when there are more).
   */
  bottomRight: { width: 18.5, shortcutsHeight: 4.5, alertsWidth: 13, alertsHeight: 6 },
} as const

/** How the top of the HUD is laid out in a view, in rem (see `topLayout`). */
export interface TopLayout {
  /** Whether the clock sits above the tickets (a narrow view) rather than beside them. */
  stacked: boolean
  /** Height of the top band. */
  band: number
  /** Width of each top corner. */
  cornerWidth: number
  /** Width of the top centre. */
  centreWidth: number
}

/** Height of the bottom-right box: the alerts over the shortcuts. */
export function bottomRightHeight(): number {
  const { alertsHeight, shortcutsHeight } = HUD_LAYOUT.bottomRight
  return alertsHeight + HUD_LAYOUT.gap + shortcutsHeight
}

/**
 * The top of the HUD in a view `width` canvas pixels wide (`rem` pixels to the rem): the clock
 * beside the tickets where there's room for the corners, the clock and the narrowest ticket
 * strip; else the clock above the tickets; and the corners narrowed (no less than
 * `cornerMinWidth`) only where even that doesn't fit. A view of no width (not laid out yet) gets
 * the wide layout.
 */
export function topLayout(width: number, rem: number): TopLayout {
  const L = HUD_LAYOUT
  const room = width > 0 && rem > 0 ? width / rem : Infinity
  const sides = (corner: number) => 2 * (L.edge + corner + L.gap)
  const sideBySide = L.clockWidth + L.gap + L.ticketsMinWidth
  const corner = Math.max(L.topLeft.width, L.topRight.width)
  if (room >= sides(corner) + sideBySide) {
    return {
      stacked: false,
      band: L.topBand,
      cornerWidth: corner,
      centreWidth: Number.isFinite(room) ? room - sides(corner) : sideBySide,
    }
  }
  const narrowest = Math.max(L.clockWidth, L.ticketsMinWidth)
  const cornerWidth = Math.max(
    L.cornerMinWidth,
    Math.min(corner, (room - sides(0) - narrowest) / 2)
  )
  return {
    stacked: true,
    band: L.stackedBand,
    cornerWidth,
    centreWidth: Math.max(0, room - sides(cornerWidth)),
  }
}

/** The HUD's CSS custom properties for a view (set on the game screen; see `topLayout`). */
export function hudStyle(view: { width: number; height: number }, rem: number): CSSProperties {
  const L = HUD_LAYOUT
  const top = topLayout(view.width, rem)
  return {
    '--hud-edge': `${L.edge}rem`,
    '--hud-gap': `${L.gap}rem`,
    '--hud-top-band': `${top.band}rem`,
    '--hud-corner-width': `${top.cornerWidth}rem`,
    '--hud-centre-width': `${top.centreWidth}rem`,
    '--hud-top-left-height': `${L.topLeft.expandedHeight}rem`,
    '--hud-top-right-height': `${L.topRight.afterHoursHeight}rem`,
    '--hud-clock-width': `${L.clockWidth}rem`,
    '--hud-tickets-min-width': `${L.ticketsMinWidth}rem`,
    '--hud-bottom-left-width': `${L.bottomLeft.width}rem`,
    '--hud-bottom-right-width': `${L.bottomRight.width}rem`,
    '--hud-bottom-right-height': `${bottomRightHeight()}rem`,
    '--hud-alerts-width': `${L.bottomRight.alertsWidth}rem`,
    '--hud-alerts-height': `${L.bottomRight.alertsHeight}rem`,
  } as CSSProperties
}

/**
 * The canvas pixels the HUD keeps along each edge, for the camera (`rem` is the root font size in
 * pixels, UI scale included): the top band, deeper in a narrow view (see `topLayout`).
 */
export function hudInsets(rem: number, width = 0): Insets {
  const top = (HUD_LAYOUT.edge + topLayout(width, rem).band) * rem
  return { top, right: 0, bottom: 0, left: 0 }
}

export type HudBox = 'topLeft' | 'topCentre' | 'topRight' | 'bottomLeft' | 'bottomRight' | 'alerts'

export interface HudBoxOptions {
  /** Room for the End day control at the top right (default: kept all day, so the store's size doesn't change at closing). */
  afterHours?: boolean
  /** Whether the info panel is open (not minimized). */
  infoOpen?: boolean
}

/**
 * What the camera keeps clear of (see `GameViewOptions.hud`): the top band, and the corner boxes
 * (the top centre is in the band).
 */
export function hudSpace(
  view: { width: number; height: number },
  rem: number,
  options: HudBoxOptions = {}
): HudSpace {
  const boxes = hudBoxes(view, rem, options)
  return {
    insets: hudInsets(rem, view.width),
    obstacles: [boxes.topLeft, boxes.topRight, boxes.bottomLeft, boxes.bottomRight, boxes.alerts],
  }
}

/**
 * The most room each HUD box can take in a `width` × `height` view (canvas pixels, `rem` pixels
 * to the rem), as the CSS lays it out. `afterHours` makes room for the End day control.
 */
export function hudBoxes(
  view: { width: number; height: number },
  rem: number,
  { afterHours = true, infoOpen = false }: HudBoxOptions = {}
): Record<HudBox, ScreenRect> {
  const L = HUD_LAYOUT
  const top = topLayout(view.width, rem)
  const edge = L.edge * rem
  const box = (w: number, h: number, right: boolean, bottom: boolean): ScreenRect => {
    const width = Math.max(0, Math.min(w * rem, view.width - 2 * edge))
    const height = Math.max(0, Math.min(h * rem, view.height - 2 * edge))
    return {
      x: right ? view.width - edge - width : edge,
      y: bottom ? view.height - edge - height : edge,
      width,
      height,
    }
  }
  const centreWidth = top.centreWidth * rem
  return {
    topLeft: box(
      top.cornerWidth,
      infoOpen ? L.topLeft.expandedHeight : L.topLeft.height,
      false,
      false
    ),
    topCentre: {
      x: (view.width - centreWidth) / 2,
      y: edge,
      width: centreWidth,
      height: top.band * rem,
    },
    topRight: box(
      top.cornerWidth,
      afterHours ? L.topRight.afterHoursHeight : L.topRight.height,
      true,
      false
    ),
    bottomLeft: box(L.bottomLeft.width, L.bottomLeft.height, false, true),
    bottomRight: box(L.bottomRight.width, L.bottomRight.shortcutsHeight, true, true),
    // The alerts over the shortcuts' right end.
    alerts: {
      ...box(L.bottomRight.alertsWidth, L.bottomRight.alertsHeight, true, false),
      y: view.height - edge - bottomRightHeight() * rem,
    },
  }
}

/** The root font size in pixels (the UI scale included); 16 where it can't be read. */
export function rootRemPixels(): number {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return 16
  const size = parseFloat(getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(size) && size > 0 ? size : 16
}
