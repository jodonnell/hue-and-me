import {
  BitmapFontManager,
  BitmapText,
  DynamicBitmapFont,
  type Renderer,
  type TextStyleOptions,
} from 'pixi.js'
import { FONT } from './art/kit'
import { PALETTE } from './palette'

/*
 * The words over the store: each letter is drawn once, when the view opens, and shared by every label.
 * PixiJS's plain `Text` draws the whole label anew for each change and copies it to the graphics card,
 * which in Safari holds the game up for 10-20 ms: at every tenth of an ounce poured, and every sale.
 * Use `Text` only for what players type (names), which can be in any script.
 */

type Weight = '400' | '700' | '800'

/**
 * The sizes letters are drawn at, the first for labels up to 14 pixels: the system's own font spaces
 * small letters wider.
 */
const SMALL = { size: 12, most: 14 } as const
const LARGE = { size: 20 } as const
const FONTS: readonly (readonly [number, Weight])[] = [
  [SMALL.size, '700'],
  [SMALL.size, '800'],
  [LARGE.size, '400'],
  [LARGE.size, '700'],
  [LARGE.size, '800'],
]
/** Pixels drawn per pixel of those: enough for the biggest label on a screen of two per pixel. */
const RESOLUTION = 3
/** The side of a sheet of letters, in those pixels: room for all of one font's on one sheet. */
const SHEET = 340
/** ASCII, and the others labels use. (One that's missing is added when it first turns up.) */
const LETTERS = [[' ', '~'], '…·×★−–’']

const nameOf = (size: number, weight: Weight) => `words-${size}-${weight}`

/** Money floating up from a customer, with a cream edge drawn round each letter. */
const MONEY = { size: 30, weight: '800', edge: 6, letters: [['0', '9'], '+-−$.,! tip'] } as const
const MONEY_COLORS = { sale: PALETTE.money, tip: PALETTE.tip } as const

let ready = false

/**
 * Draws every letter and hands them to the graphics card, so no label has to wait for it later. Again
 * for each new `renderer`, which has its own copies.
 */
export function prepareWords(renderer: Renderer): void {
  DynamicBitmapFont.defaultOptions.textureSize = SHEET
  const install = (name: string, chars: (string | string[])[], style: TextStyleOptions) => {
    if (!ready) BitmapFontManager.install({ name, chars, resolution: RESOLUTION, style })
    const font = BitmapFontManager.getFont('', { fontFamily: name } as never)
    for (const { texture } of font.pages) {
      renderer.texture.initSource(texture.source)
      // (Or PixiJS would take them off the card after a minute without a label, to wait for again.)
      texture.source.autoGarbageCollect = false
    }
  }
  for (const [fontSize, fontWeight] of FONTS) {
    const style = { fontFamily: FONT, fontSize, fontWeight, fill: 0xffffff }
    install(nameOf(fontSize, fontWeight), [...LETTERS], style)
  }
  for (const [kind, fill] of Object.entries(MONEY_COLORS)) {
    install(
      `money-${kind}`,
      MONEY.letters.map((l) => (typeof l === 'string' ? l : [...l])),
      {
        fontFamily: FONT,
        fontSize: MONEY.size,
        fontWeight: MONEY.weight,
        fill,
        stroke: { color: PALETTE.cream, width: MONEY.edge },
      }
    )
  }
  ready = true
}

/** A line of words, `size` pixels high. */
export function createWords(
  text: string,
  { size, weight = '700', fill }: { size: number; weight?: Weight; fill: number }
): BitmapText {
  const drawn = size <= SMALL.most ? SMALL.size : LARGE.size
  return new BitmapText({
    text,
    style: { fontFamily: nameOf(drawn, weight), fontSize: size, fill },
  })
}

export function createMoney(text: string, kind: keyof typeof MONEY_COLORS): BitmapText {
  return new BitmapText({
    text,
    style: {
      fontFamily: `money-${kind}`,
      fontSize: MONEY.size,
      fill: MONEY_COLORS[kind],
    },
  })
}
