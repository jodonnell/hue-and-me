import type { SoundCueKind } from '@/src/session'

/*
 * The sound effects, synthesized with Web Audio (no sound files: original by construction).
 * Each recipe builds a few short-lived nodes (oscillators and filtered noise under quick
 * envelopes) on any `BaseAudioContext`, so an `OfflineAudioContext` can render them for checks.
 * Kept short, soft-edged and mid-pitched so they don't tire the ear over a day; the loudness of
 * each against the others is `SOUND_CONFIG.cues` (session), the frequencies and shapes here are
 * the sounds' design.
 */

/** Where a recipe plays: the context, the node to feed and the start time (context seconds). */
export interface Voice {
  ctx: BaseAudioContext
  out: AudioNode
  t: number
}

/** A recipe plays one sound at `voice` and returns how long it lasts, in seconds. */
export type SoundRecipe = (voice: Voice) => number

const SILENT = 0.0001

/** A gain envelope: silent, up to `peak` in `attack` s, then an exponential fall over `decay` s. */
function envelope(voice: Voice, start: number, peak: number, attack: number, decay: number) {
  const gain = voice.ctx.createGain()
  const t = voice.t + start
  gain.gain.setValueAtTime(SILENT, t)
  gain.gain.exponentialRampToValueAtTime(Math.max(SILENT, peak), t + attack)
  gain.gain.exponentialRampToValueAtTime(SILENT, t + attack + decay)
  gain.connect(voice.out)
  return gain
}

interface ToneOptions {
  type?: OscillatorType
  freq: number
  /** Glide to this frequency over the sound. */
  freqEnd?: number
  start?: number
  attack?: number
  decay: number
  peak: number
}

function tone(voice: Voice, o: ToneOptions): number {
  const { type = 'sine', freq, start = 0, attack = 0.004, decay, peak } = o
  const osc = voice.ctx.createOscillator()
  osc.type = type
  const t = voice.t + start
  osc.frequency.setValueAtTime(freq, t)
  if (o.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + attack + decay)
  }
  osc.connect(envelope(voice, start, peak, attack, decay))
  osc.start(t)
  osc.stop(t + attack + decay + 0.02)
  return start + attack + decay
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>()

/** A second of white noise for this context (the same every time: a fixed-seed generator). */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx)
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let seed = 0x2f6b1d
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      data[i] = seed / 0x80000000 - 1
    }
    noiseBuffers.set(ctx, buffer)
  }
  return buffer
}

interface NoiseOptions {
  filter: BiquadFilterType
  freq: number
  freqEnd?: number
  q?: number
  start?: number
  attack?: number
  decay: number
  peak: number
  /** Amplitude wobble (a rattle), in Hz. */
  rattleHz?: number
}

function noise(voice: Voice, o: NoiseOptions): number {
  const { ctx } = voice
  const { filter, freq, q = 1, start = 0, attack = 0.003, decay, peak } = o
  const t = voice.t + start
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer(ctx)
  source.loop = true
  const biquad = ctx.createBiquadFilter()
  biquad.type = filter
  biquad.Q.value = q
  biquad.frequency.setValueAtTime(freq, t)
  if (o.freqEnd !== undefined) {
    biquad.frequency.exponentialRampToValueAtTime(o.freqEnd, t + attack + decay)
  }
  source.connect(biquad)
  const out = envelope(voice, start, peak, attack, decay)
  if (o.rattleHz !== undefined) {
    const wobble = ctx.createGain()
    wobble.gain.value = 0.5
    const lfo = ctx.createOscillator()
    lfo.type = 'square'
    lfo.frequency.value = o.rattleHz
    const depth = ctx.createGain()
    depth.gain.value = 0.5
    lfo.connect(depth)
    depth.connect(wobble.gain)
    biquad.connect(wobble)
    wobble.connect(out)
    lfo.start(t)
    lfo.stop(t + attack + decay + 0.02)
  } else {
    biquad.connect(out)
  }
  source.start(t, (start * 0.37) % 0.5)
  source.stop(t + attack + decay + 0.02)
  return start + attack + decay
}

/** Notes, in Hz. */
const N = {
  C5: 523.25,
  E5: 659.25,
  G5: 783.99,
  A5: 880,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
  G6: 1567.98,
  C7: 2093,
  E7: 2637.02,
  G7: 3135.96,
} as const

/** A struck bell: a fundamental with a quieter, inharmonic overtone. */
function bell(voice: Voice, freq: number, start: number, peak: number, decay: number): number {
  tone(voice, { freq, start, peak, decay })
  tone(voice, { freq: freq * 2.76, start, peak: peak * 0.25, decay: decay * 0.5 })
  return tone(voice, {
    type: 'triangle',
    freq: freq * 2,
    start,
    peak: peak * 0.15,
    decay: decay * 0.3,
  })
}

const max = (...lengths: number[]) => Math.max(...lengths)

/** Pour sounds take turns between a few pitches, so a run of glugs isn't one note repeated. */
let glug = 0

export const SOUND_RECIPES: Record<SoundCueKind, SoundRecipe> = {
  // A shop door bell: ding-dong.
  doorBell: (v) => max(bell(v, N.E6, 0, 0.35, 0.7), bell(v, N.C6, 0.16, 0.32, 0.9)),
  // 6.4: Interact at the register: a key press and a soft drawer chime, at once.
  orderStarted: (v) =>
    max(
      noise(v, { filter: 'bandpass', freq: 2400, q: 2, peak: 0.25, decay: 0.03 }),
      tone(v, { type: 'square', freq: N.E5, start: 0.02, peak: 0.12, decay: 0.07 }),
      tone(v, { type: 'triangle', freq: N.G5, start: 0.05, peak: 0.22, decay: 0.12 })
    ),
  // A ticket printed: two quick, bright blips.
  orderTaken: (v) =>
    max(
      tone(v, { type: 'triangle', freq: N.A5, peak: 0.35, decay: 0.08 }),
      tone(v, { type: 'triangle', freq: N.D6, start: 0.07, peak: 0.35, decay: 0.12 })
    ),
  // A can lifted: a short rising boop with a soft tick.
  pickup: (v) =>
    max(
      tone(v, { freq: 380, freqEnd: 640, peak: 0.45, decay: 0.09 }),
      noise(v, { filter: 'highpass', freq: 3000, peak: 0.08, decay: 0.02 })
    ),
  // A can set down: a dull clunk.
  place: (v) =>
    max(
      tone(v, { freq: 210, freqEnd: 120, peak: 0.6, decay: 0.12 }),
      noise(v, { filter: 'lowpass', freq: 900, peak: 0.25, decay: 0.05 })
    ),
  // A glug of paint: a bubble rising in pitch, through a little filtered noise.
  pour: (v) => {
    const base = [260, 300, 235][glug++ % 3]
    return max(
      tone(v, { freq: base, freqEnd: base * 1.9, attack: 0.01, peak: 0.45, decay: 0.09 }),
      noise(v, { filter: 'bandpass', freq: 700, q: 3, peak: 0.12, decay: 0.08 })
    )
  },
  // A lid pressed on: a small metal tink.
  lid: (v) =>
    max(
      tone(v, { type: 'triangle', freq: 1650, peak: 0.25, decay: 0.12 }),
      tone(v, { freq: 2480, peak: 0.12, decay: 0.08 }),
      noise(v, { filter: 'highpass', freq: 4000, peak: 0.1, decay: 0.03 })
    ),
  // A mallet tap: a soft knock, mostly filtered noise.
  hammer: (v) =>
    max(
      noise(v, { filter: 'bandpass', freq: 1500, q: 2, peak: 0.5, decay: 0.05 }),
      tone(v, { freq: 620, freqEnd: 380, peak: 0.3, decay: 0.05 })
    ),
  // The last tap: a firmer knock and a small ring.
  sealed: (v) =>
    max(
      noise(v, { filter: 'bandpass', freq: 1300, q: 2, peak: 0.6, decay: 0.06 }),
      tone(v, { freq: 520, freqEnd: 300, peak: 0.4, decay: 0.07 }),
      tone(v, { freq: N.G6, start: 0.05, peak: 0.15, decay: 0.25 })
    ),
  // The shaker starting: a motor hum under a rattle that fades in and out.
  shakerStart: (v) =>
    max(
      noise(v, {
        filter: 'bandpass',
        freq: 2600,
        q: 1.5,
        attack: 0.12,
        peak: 0.35,
        decay: 0.5,
        rattleHz: 17,
      }),
      tone(v, { type: 'sawtooth', freq: 70, freqEnd: 95, attack: 0.08, peak: 0.12, decay: 0.5 })
    ),
  // A shaker running: a short, quiet rattle now and then.
  shakerRattle: (v) =>
    noise(v, {
      filter: 'bandpass',
      freq: 2600,
      q: 1.5,
      attack: 0.06,
      peak: 0.6,
      decay: 0.28,
      rattleHz: 17,
    }),
  // 8.3: an open base sloshing round in the shaker: a low wash of liquid, rising and falling,
  // with a soft bubble under it (the paint shake rattles instead).
  baseSlosh: (v) =>
    max(
      noise(v, {
        filter: 'lowpass',
        freq: 400,
        freqEnd: 950,
        q: 2,
        attack: 0.08,
        peak: 0.45,
        decay: 0.32,
      }),
      noise(v, {
        filter: 'bandpass',
        freq: 420,
        q: 4,
        start: 0.1,
        attack: 0.05,
        peak: 0.3,
        decay: 0.2,
      }),
      tone(v, { freq: 180, freqEnd: 260, start: 0.04, attack: 0.04, peak: 0.12, decay: 0.18 })
    ),
  // The shaker done: ding-ding.
  shakerDone: (v) => max(bell(v, N.G6, 0, 0.3, 0.35), bell(v, N.G6, 0.14, 0.3, 0.5)),
  // A sale: a cash register's ching.
  sale: (v) =>
    max(
      noise(v, { filter: 'highpass', freq: 2500, peak: 0.2, decay: 0.03 }),
      tone(v, { freq: N.C7, start: 0.03, peak: 0.25, decay: 0.45 }),
      tone(v, { freq: N.E7, start: 0.05, peak: 0.2, decay: 0.45 }),
      tone(v, { freq: N.G7, start: 0.07, peak: 0.12, decay: 0.4 })
    ),
  // A tip: a quick sparkle up.
  tip: (v) =>
    max(
      tone(v, { type: 'triangle', freq: N.G6, peak: 0.25, decay: 0.08 }),
      tone(v, { type: 'triangle', freq: N.C7, start: 0.05, peak: 0.25, decay: 0.08 }),
      tone(v, { type: 'triangle', freq: N.E7, start: 0.1, peak: 0.25, decay: 0.18 })
    ),
  // Into the bin: a low thud.
  trash: (v) =>
    max(
      tone(v, { freq: 130, freqEnd: 60, peak: 0.6, decay: 0.16 }),
      noise(v, { filter: 'lowpass', freq: 500, peak: 0.35, decay: 0.12 })
    ),
  // An impatient customer: a short grumble.
  impatience: (v) =>
    max(
      tone(v, { type: 'sawtooth', freq: 190, freqEnd: 150, attack: 0.03, peak: 0.1, decay: 0.22 }),
      tone(v, { type: 'triangle', freq: 190, freqEnd: 150, attack: 0.03, peak: 0.25, decay: 0.22 })
    ),
  // A customer walking out unserved: a falling wah-wah.
  customerLeft: (v) =>
    max(
      tone(v, { type: 'triangle', freq: 392, freqEnd: 330, attack: 0.02, peak: 0.35, decay: 0.2 }),
      tone(v, {
        type: 'triangle',
        freq: 311,
        freqEnd: 220,
        start: 0.22,
        attack: 0.02,
        peak: 0.35,
        decay: 0.35,
      })
    ),
  // Running low on something: two soft low beeps.
  stockWarning: (v) =>
    max(
      tone(v, { type: 'triangle', freq: 440, peak: 0.3, decay: 0.09 }),
      tone(v, { type: 'triangle', freq: 440, start: 0.14, peak: 0.3, decay: 0.12 })
    ),
  // Paying for the shopping: a register drawer's ka-chunk and a ching.
  purchase: (v) =>
    max(
      noise(v, { filter: 'lowpass', freq: 700, peak: 0.4, decay: 0.07 }),
      tone(v, { freq: 160, freqEnd: 90, peak: 0.4, decay: 0.1 }),
      tone(v, { freq: N.C7, start: 0.1, peak: 0.2, decay: 0.4 }),
      tone(v, { freq: N.G6, start: 0.1, peak: 0.15, decay: 0.4 })
    ),
  // Something new unlocked: a rising arpeggio.
  unlock: (v) =>
    max(
      ...[N.C5, N.E5, N.G5, N.C6].map((freq, i) =>
        tone(v, { type: 'triangle', freq, start: i * 0.08, peak: 0.3, decay: i === 3 ? 0.5 : 0.12 })
      )
    ),
  // A ping: a round bloop up.
  ping: (v) => tone(v, { freq: N.A5, freqEnd: 1320, attack: 0.01, peak: 0.45, decay: 0.16 }),
  // A quick message: a two-note chirp.
  message: (v) =>
    max(
      tone(v, { type: 'triangle', freq: N.D6, peak: 0.3, decay: 0.08 }),
      tone(v, { type: 'triangle', freq: N.G6, start: 0.08, peak: 0.3, decay: 0.14 })
    ),
  // Doors open: a bright rising pair of bells.
  opening: (v) => max(bell(v, N.G5, 0, 0.3, 0.5), bell(v, N.C6, 0.15, 0.3, 0.8)),
  // Closing time: the same pair, falling.
  closing: (v) => max(bell(v, N.C6, 0, 0.3, 0.5), bell(v, N.G5, 0.18, 0.3, 0.9)),
  // Lights out: a switch's click and a falling hum.
  lightsOut: (v) =>
    max(
      noise(v, { filter: 'highpass', freq: 2000, peak: 0.3, decay: 0.02 }),
      tone(v, { freq: 220, freqEnd: 110, start: 0.04, attack: 0.02, peak: 0.4, decay: 0.7 }),
      tone(v, { type: 'triangle', freq: 330, freqEnd: 165, start: 0.04, peak: 0.12, decay: 0.6 })
    ),
}
