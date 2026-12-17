import { CanvasTexture, LinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three'
import type { IngredientDefinition } from '@/src/sim'
import type { DecorKind, DoorSign } from '../looks'
import type { BaseSymbol } from '../baseLook'
import { FONT } from '../font'
import { BRANDS } from '../storeDecor'
import { GRAINS, HEXAGON_PATH, INGREDIENT_SYMBOL_PARTS, WAVE_ROWS, wavePath } from '../symbolPaths'
import { PALETTE, mix, shade, tint } from '../palette'
import { SEASONS, type Season } from './seasons'

/*
 * The 3D store's pictures, painted on canvases: surface textures (wood grain, stone, glazed wall
 * tiles) that tint the colour under them, and the posters, signs and symbols.
 */

type Paint = CanvasRenderingContext2D

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`

function paint(width: number, height: number, draw: (c: Paint) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')
  if (!c) throw new Error('No 2D canvas for the store’s textures')
  draw(c)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

function repeating(texture: Texture, repeatX = 1, repeatY = 1): Texture {
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  return texture
}

/** A small seeded generator, so the textures are the same every time. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

/** Wood grain running along x: pale, with fine darker streaks and the odd knot of them. */
export function grainTexture(): Texture {
  const size = 512
  return repeating(
    paint(size, size, (c) => {
      c.fillStyle = '#f4f0ec'
      c.fillRect(0, 0, size, size)
      const random = seeded(7)
      for (let i = 0; i < 420; i++) {
        const y = random() * size
        const x = random() * size
        const length = 60 + random() * 300
        const sway = (random() - 0.5) * 7
        c.strokeStyle = random() < 0.7 ? '#6b4a34' : '#ffffff'
        c.globalAlpha = 0.04 + random() * 0.1
        c.lineWidth = 0.6 + random() * 2
        // Twice, so a streak off the right edge carries on at the left.
        for (const shift of [0, -size]) {
          c.beginPath()
          c.moveTo(x + shift, y)
          c.quadraticCurveTo(x + shift + length / 2, y + sway, x + shift + length, y)
          c.stroke()
        }
      }
    }),
    0.5,
    1
  )
}

/** Polished stone: near white, with soft clouds and a few thin veins. */
export function stoneTexture(): Texture {
  const size = 512
  return repeating(
    paint(size, size, (c) => {
      c.fillStyle = '#f7f5f2'
      c.fillRect(0, 0, size, size)
      const random = seeded(21)
      for (let i = 0; i < 60; i++) {
        const [x, y, r] = [random() * size, random() * size, 30 + random() * 70]
        const cloud = c.createRadialGradient(x, y, 0, x, y, r)
        const tone = random() < 0.5 ? '255,255,255' : '196,184,170'
        cloud.addColorStop(0, `rgba(${tone},0.13)`)
        cloud.addColorStop(1, `rgba(${tone},0)`)
        c.fillStyle = cloud
        c.fillRect(0, 0, size, size)
      }
      c.strokeStyle = '#9a9088'
      for (let i = 0; i < 9; i++) {
        let [x, y] = [random() * size, random() * size]
        const slope = 0.5 + random() * 0.6
        c.globalAlpha = 0.1 + random() * 0.16
        c.lineWidth = 0.8 + random() * 1.4
        c.beginPath()
        c.moveTo(x, y)
        for (let k = 0; k < 9; k++) {
          x += 14 + random() * 18
          y += (14 + random() * 18) * slope * (random() < 0.85 ? 1 : -1)
          c.lineTo(x, y)
        }
        c.stroke()
      }
    }),
    0.45,
    0.45
  )
}

/** Subway tile rows per tile of wall height, and tiles across one floor tile. */
const SUBWAY = { across: 5, rows: 10 }

/** Glazed wall tiles in running bond over one square of wall, with recessed grout. */
export function subwayTexture(): Texture {
  const size = 1024
  return repeating(
    paint(size, size, (c) => {
      c.fillStyle = '#b5a48c'
      c.fillRect(0, 0, size, size)
      const random = seeded(3)
      const [w, h] = [size / SUBWAY.across, size / SUBWAY.rows]
      const grout = 5
      for (let row = 0; row < SUBWAY.rows; row++) {
        for (let i = -1; i < SUBWAY.across; i++) {
          const x = (i + (row % 2) * 0.5) * w
          // The brick cut by the right edge is the one starting left of it.
          const tone = Math.round(240 + (i < 0 ? 5 : random() * 15))
          c.fillStyle = `rgb(${tone},${tone},${tone})`
          c.beginPath()
          c.roundRect(x + grout / 2, row * h + grout / 2, w - grout, h - grout, 7)
          c.fill()
        }
      }
    })
  )
}

function words(
  c: Paint,
  text: string,
  x: number,
  y: number,
  size: number,
  color: number,
  weight = 800
): void {
  c.font = `${weight} ${size}px ${FONT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = css(color)
  c.fillText(text, x, y)
}

const rect = (c: Paint, color: number, x: number, y: number, w: number, h: number, r = 0) => {
  c.fillStyle = css(color)
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}

/** A splat of paint: a blob with drops thrown out round it. */
function splat(c: Paint, x: number, y: number, r: number, color: number): void {
  c.fillStyle = css(color)
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    const d = r * (0.75 + (0.5 * ((i * 37) % 7)) / 7)
    c.beginPath()
    c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.25 + ((i * 13) % 5) / 18), 0, 7)
    c.fill()
  }
  c.beginPath()
  c.arc(x, y, r, 0, 7)
  c.fill()
}

/** Pixels across a poster; posters are 11 high to 10 wide. */
const POSTER = { w: 400, h: 440 }

const POSTERS: Partial<Record<DecorKind, (c: Paint) => void>> = {
  swatchPoster(c) {
    rect(c, PALETTE.cream, 0, 0, 400, 440)
    rect(c, PALETTE.teal, 0, 0, 400, 92)
    words(c, 'SWATCHES', 200, 50, 52, PALETTE.cream)
    for (let i = 0; i < 9; i++) {
      const color = PALETTE.pigments[i % PALETTE.pigments.length]
      const [col, row] = [i % 3, Math.floor(i / 3)]
      rect(c, row === 0 ? tint(color, 0.45) : color, 42 + col * 112, 122 + row * 102, 92, 78, 8)
    }
  },
  brandPoster(c) {
    rect(c, PALETTE.orange, 0, 0, 400, 440)
    splat(c, 200, 235, 84, PALETTE.cream)
    rect(c, PALETTE.can, 142, 170, 116, 136, 10)
    rect(c, PALETTE.pigments[1], 142, 210, 116, 54)
    words(c, BRANDS.poster, 200, 66, 68, PALETTE.cream)
    words(c, 'one-coat wonder', 200, 396, 36, PALETTE.ink, 600)
  },
  primerPoster(c) {
    rect(c, PALETTE.teal, 0, 0, 400, 440)
    words(c, BRANDS.primer, 200, 66, 72, PALETTE.cream)
    words(c, 'PRIMER', 200, 130, 42, PALETTE.doorLock)
    rect(c, PALETTE.cream, 56, 282, 290, 56, 14)
    rect(c, PALETTE.metal, 236, 242, 112, 42, 4)
    rect(c, PALETTE.woodLight, 276, 160, 32, 86, 10)
    words(c, 'sticks like gossip', 200, 396, 36, PALETTE.cream, 600)
  },
  exteriorPoster(c) {
    rect(c, PALETTE.orange, 0, 0, 400, 440)
    rect(c, PALETTE.cream, 0, 334, 400, 106)
    c.fillStyle = css(PALETTE.doorLock)
    c.beginPath()
    c.arc(316, 78, 34, 0, 7)
    c.fill()
    rect(c, PALETTE.leaf, 34, 294, 332, 40)
    rect(c, PALETTE.cream, 90, 194, 200, 112)
    c.fillStyle = css(PALETTE.wainscot)
    c.beginPath()
    c.moveTo(62, 198)
    c.lineTo(190, 108)
    c.lineTo(318, 198)
    c.fill()
    rect(c, PALETTE.teal, 150, 236, 48, 70)
    rect(c, 0x9fd3e6, 226, 224, 44, 40)
    words(c, 'EXTERIOR', 200, 372, 54, PALETTE.ink)
    words(c, 'rain or shine', 200, 416, 30, shade(PALETTE.orange, 0.3), 600)
  },
}

/** A poster's picture, or `null` for a decoration that isn't one. */
export function posterTexture(kind: DecorKind): Texture | null {
  const draw = POSTERS[kind]
  return draw ? paint(POSTER.w, POSTER.h, draw) : null
}

/** The shop's name over a swoosh of brush strokes, on nothing (painted straight on the wall). */
export function signTexture(): Texture {
  return paint(1000, 540, (c) => {
    words(c, 'HUE & ME', 500, 130, 190, PALETTE.ink)
    words(c, 'PAINT CO.', 500, 278, 92, shade(PALETTE.teal, 0.2))
    const strokes = [PALETTE.teal, PALETTE.pigments[2], PALETTE.orange, PALETTE.pigments[0]]
    strokes.forEach((color, i) => {
      rect(c, color, 170 + i * 28, 342 + i * 34, 640 - i * 78, 40, 14)
      rect(c, color, 200 + i * 42, 360 + i * 34, 14, 50 + i * 12, 7)
    })
  })
}

/**
 * A worn store's sign (9.1): the shop's name lettered by hand in paint on a sheet of card, each
 * letter a little off its neighbours, over a quick swoosh of colour, with masking tape at its
 * corners (reaching past the card, into the clear margin round it).
 */
export function tapedSignTexture(): Texture {
  const [w, h, margin] = [810, 510, 34]
  return paint(w, h, (c) => {
    const [x0, y0, x1, y1] = [margin, margin, w - margin, h - margin]
    // The card: a corrugated board's brown, darker at its cut edges.
    rect(c, shade(CARD, 0.18), x0, y0, x1 - x0, y1 - y0, 6)
    rect(c, CARD, x0 + 7, y0 + 7, x1 - x0 - 14, y1 - y0 - 14, 4)
    const random = seeded(9)
    // A swoosh of colour under the name, as if the brush was being tried out.
    const strokes = [PALETTE.teal, PALETTE.orange, PALETTE.pigments[2]]
    strokes.forEach((color, i) => {
      c.strokeStyle = css(color)
      c.lineWidth = 26 - i * 5
      c.lineCap = 'round'
      c.beginPath()
      const y = 352 + i * 30
      c.moveTo(150 + i * 30, y + 12)
      c.quadraticCurveTo(w / 2, y - 26, w - 150 - i * 50, y + 4)
      c.stroke()
    })
    // The name, letter by letter, each a little turned and off the line.
    const letters = [...'HUE & ME']
    c.font = `800 150px ${FONT}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const widths = letters.map((letter) => (letter === ' ' ? 40 : c.measureText(letter).width))
    const total = widths.reduce((sum, width) => sum + width + 6, -6)
    let x = (w - total) / 2
    letters.forEach((letter, i) => {
      const middle = x + widths[i] / 2
      x += widths[i] + 6
      if (letter === ' ') return
      c.save()
      c.translate(middle, 222 + (random() - 0.5) * 18)
      c.rotate((random() - 0.5) * 0.16)
      c.fillStyle = css(letter === '&' ? shade(PALETTE.orange, 0.12) : PALETTE.ink)
      c.fillText(letter, 0, 0)
      c.restore()
    })
    words(c, 'paint shop', w / 2, 116, 52, shade(PALETTE.teal, 0.25), 700)
    // Masking tape over each corner, slanting across it.
    const corners: [number, number, number][] = [
      [x0 + 18, y0 + 18, -0.75],
      [x1 - 18, y0 + 18, 0.75],
      [x0 + 18, y1 - 18, 0.75],
      [x1 - 18, y1 - 18, -0.75],
    ]
    for (const [cx, cy, angle] of corners) {
      c.save()
      c.translate(cx, cy)
      c.rotate(angle + (random() - 0.5) * 0.2)
      c.globalAlpha = 0.92
      rect(c, MASKING_TAPE, -62, -19, 124, 38, 2)
      c.restore()
    }
  })
}

/** The worn sign's card. */
const CARD = 0xc79f6e
/** Masking tape, on the worn sign and posters: pale and a little warm. */
export const MASKING_TAPE = 0xe4cc94

/** The glowing sign's size, in the texture's pixels: as long against as high as the sign. */
export const GLOW_SIGN_PX = { w: 640, h: 160 } as const

/**
 * The store's glowing sign (7.5): its name in bold letters, teal with an orange "&", on nothing; or
 * (`halo`) the same blurred wide, for the soft light round them. White would be too much like a lamp.
 * Where the letters start and end (shares of its width) goes in `letters`.
 */
export function glowSignTexture(halo: boolean, letters: [number, number] = [0, 1]): Texture {
  const { w, h } = GLOW_SIGN_PX
  return paint(w, h, (c) => {
    c.font = `800 ${Math.round(h * 0.56)}px ${FONT}`
    c.textBaseline = 'middle'
    c.textAlign = 'left'
    const parts = [
      ['HUE ', GLOW_SIGN_COLORS.letters],
      ['&', GLOW_SIGN_COLORS.and],
      [' ME', GLOW_SIGN_COLORS.letters],
    ] as const
    // Spread a little wider than the words, as sign letters are.
    c.letterSpacing = `${Math.round(h * 0.06)}px`
    const widths = parts.map(([text]) => c.measureText(text).width)
    const total = widths.reduce((sum, width) => sum + width, 0)
    let x = (w - total) / 2
    letters[0] = x / w
    letters[1] = (x + total) / w
    if (halo) c.filter = `blur(${Math.round(h * 0.12)}px)`
    parts.forEach(([text, color], i) => {
      c.fillStyle = css(color)
      c.fillText(text, x, h * 0.53)
      x += widths[i]
    })
  })
}

/** The sign's letters' colours. */
export const GLOW_SIGN_COLORS = { letters: 0x3fd6c6, and: 0xf2a65a } as const

/** Where each season's view is in `gardenTexture`, as its corner (the views are a quarter each). */
export const GARDEN_SEASONS: Record<Season, readonly [number, number]> = {
  spring: [0, 0.5],
  summer: [0.5, 0.5],
  autumn: [0, 0],
  winter: [0.5, 0],
}

/** The blobs of each season's tree, light to dark, and its hedge's two greens. */
const GARDEN_COLORS: Record<Season, { tree: readonly number[]; hedge: readonly [number, number] }> =
  {
    spring: { tree: [0xe0aabd, 0xc88da2, 0xd99db1, 0xf0c6d4], hedge: [0x4f8a52, 0x5b9a5c] },
    summer: { tree: [0x4f8a4a, 0x3f7a40, 0x5d9a52, 0x7ab060], hedge: [0x46824a, 0x529356] },
    autumn: { tree: [0xc77a35, 0xa95d2a, 0xd08a40, 0xe0a64e], hedge: [0x5a7a48, 0x667f4c] },
    winter: { tree: [], hedge: [0x3f5e4a, 0x48664f] },
  }

/** The garden picture's width and height, in texels (`gardenTexture`). */
export const GARDEN_PX = 512

/**
 * What's outside a window, in each season (7.3): sky, a cloud, a tree and a hedge, the tree in
 * blossom, green, orange or bare. A quarter each, all made at once (`GARDEN_SEASONS`), so a new
 * season only looks at another part.
 */
export function gardenTexture(): Texture {
  return paint(GARDEN_PX, GARDEN_PX, (c) => {
    const blob = (x: number, y: number, r: number, color: number, squash = 1) => {
      c.fillStyle = css(color)
      c.beginPath()
      c.ellipse(x, y, r, r * squash, 0, 0, 7)
      c.fill()
    }
    for (const season of SEASONS) {
      const [u, v] = GARDEN_SEASONS[season]
      c.save()
      // (The canvas's top is the texture's top: v counts from the bottom.)
      c.translate(u * 512, (0.5 - v) * 512)
      c.beginPath()
      c.rect(0, 0, 256, 256)
      c.clip()
      const sky = c.createLinearGradient(0, 0, 0, 256)
      sky.addColorStop(0, season === 'winter' ? '#9cc0d8' : '#86c3e4')
      sky.addColorStop(1, '#e4f2ee')
      c.fillStyle = sky
      c.fillRect(0, 0, 256, 256)
      blob(66, 52, 36, 0xffffff, 0.4)
      blob(94, 46, 26, 0xffffff, 0.5)
      const { tree, hedge } = GARDEN_COLORS[season]
      c.strokeStyle = css(0x5a4636)
      c.lineCap = 'round'
      for (const [x0, y0, x1, y1, width] of [
        [170, 240, 170, 130, 9],
        [170, 160, 140, 112, 5],
        [170, 150, 200, 104, 5],
        [170, 135, 172, 86, 4],
        [148, 124, 128, 118, 3],
        [193, 114, 214, 108, 3],
      ]) {
        c.lineWidth = width
        c.beginPath()
        c.moveTo(x0, y0)
        c.lineTo(x1, y1)
        c.stroke()
      }
      if (tree.length > 0) {
        blob(150, 150, 34, tree[0])
        blob(192, 148, 34, tree[1])
        blob(170, 112, 38, tree[2])
        blob(158, 120, 18, tree[3])
      }
      for (let i = 0; i < 6; i++) blob(i * 52, 226, 40, hedge[i % 2])
      c.restore()
    }
  })
}

/** The front door's plaque. */
export function doorSignTexture(sign: DoorSign): Texture {
  return paint(256, 100, (c) => {
    rect(c, PALETTE.edge, 0, 0, 256, 100, 14)
    rect(c, PALETTE.cream, 6, 6, 244, 88, 10)
    const open = sign === 'open'
    words(c, open ? 'OPEN' : 'CLOSED', 128, 54, 56, open ? PALETTE.money : PALETTE.focusWarning)
  })
}

/** A maker's name on a cream label (crates) or on bare cardboard (cartons). */
export function brandTexture(text: string, label: boolean): Texture {
  return paint(512, 128, (c) => {
    if (label) rect(c, PALETTE.cream, 0, 0, 512, 128, 12)
    words(c, text, 256, 68, 78, PALETTE.ink)
  })
}

type AnySymbol = IngredientDefinition['symbol'] | BaseSymbol

/**
 * An ingredient's symbol on a round cream label (never by colour alone), from the same shapes as
 * the panels' (`symbolPaths.ts`).
 */
export function symbolTexture(symbol: AnySymbol, color: number): Texture {
  const texture = paint(128, 128, (c) => {
    c.fillStyle = css(PALETTE.cream)
    c.beginPath()
    c.arc(64, 64, 62, 0, 7)
    c.fill()
    c.lineWidth = 4
    c.strokeStyle = css(PALETTE.ink)
    c.stroke()
    c.translate(14, 14)
    c.scale(5, 5)
    c.lineWidth = 1.5
    c.lineJoin = c.lineCap = 'round'
    c.fillStyle = css(color)
    const shape = (path: Path2D, fill = true) => {
      if (fill) c.fill(path)
      c.stroke(path)
    }
    if (symbol === 'wave') {
      for (const [width, stroke] of [
        [3.6, PALETTE.ink],
        [1.8, color],
      ]) {
        c.lineWidth = width
        c.strokeStyle = css(stroke)
        for (const y of WAVE_ROWS) c.stroke(new Path2D(wavePath(y)))
      }
      return
    }
    if (symbol === 'hexagon') return shape(new Path2D(HEXAGON_PATH))
    if (symbol === 'grains') {
      for (const { cx, cy, r } of GRAINS) {
        const path = new Path2D()
        path.arc(cx, cy, r, 0, 7)
        shape(path)
      }
      return
    }
    for (const part of INGREDIENT_SYMBOL_PARTS[symbol]) {
      const path = part.kind === 'path' ? new Path2D(part.d) : new Path2D()
      if (part.kind === 'circle') path.arc(part.cx, part.cy, part.r, 0, 7)
      if (part.kind === 'rect') path.roundRect(part.x, part.y, part.width, part.height, part.rx)
      // The sun's rays are open lines.
      shape(path, part.kind !== 'path' || part.d.endsWith('z'))
    }
  })
  texture.minFilter = LinearFilter
  return texture
}

/** A round glow fading out to nothing, for the light round lamps. */
export function glowTexture(): Texture {
  return paint(128, 128, (c) => {
    const glow = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    const color = mix(PALETTE.lampLight, 0xffffff, 0.2)
    const rgb = [color >> 16, (color >> 8) & 0xff, color & 0xff].join()
    glow.addColorStop(0, `rgba(${rgb},0.9)`)
    glow.addColorStop(0.25, `rgba(${rgb},0.35)`)
    glow.addColorStop(1, `rgba(${rgb},0)`)
    c.fillStyle = glow
    c.fillRect(0, 0, 128, 128)
  })
}
