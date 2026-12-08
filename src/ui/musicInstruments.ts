import type { MusicNote, MusicVoice } from '@/src/session'
import { noiseBuffer } from './soundRecipes'

/*
 * The music's instruments, synthesized with Web Audio on any `BaseAudioContext` (so an
 * `OfflineAudioContext` can render them for checks). Soft timbres that don't tire the ear over a
 * day: a sine vibraphone, low-passed triangle keys, a round sine/triangle bass and brushed noise
 * drums. Every envelope starts and ends near silence (no clicks); the numbers are the sound's
 * design, the parts' loudness against each other is `MUSIC_CONFIG` (session).
 */

const SILENT = 0.0001

/** How each instrument is built (peak gains at note level 1, seconds, Hz). */
export const MUSIC_TIMBRES = {
  lead: { peak: 0.22, attack: 0.008, ring: 0.45, maxDecay: 1.6, partial: 4, partialPeak: 0.035 },
  keys: { peak: 0.09, attack: 0.012, sustain: 0.45, release: 0.12, cutoff: 1500 },
  bass: { peak: 0.36, attack: 0.012, sustain: 0.45, release: 0.07, cutoff: 650, body: 0.35 },
  tick: { peak: 0.06, cutoff: 7000, decay: 0.06 },
  brush: { peak: 0.07, centre: 2600, q: 0.8, attack: 0.03, decay: 0.16 },
  kick: { peak: 0.32, from: 105, to: 48, decay: 0.2 },
} as const

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** A gain that rises from silence to `peak`, holds down to `sustain` by `hold`, then fades. */
function envelope(
  ctx: BaseAudioContext,
  out: AudioNode,
  t: number,
  peak: number,
  attack: number,
  hold: number,
  sustainShare: number,
  release: number
) {
  const gain = ctx.createGain()
  // Silent from the start, not only from `t`: a source can begin a sample before the first
  // automation event, and a noise sample at full gain is a click.
  gain.gain.value = SILENT
  gain.gain.setValueAtTime(SILENT, t)
  gain.gain.linearRampToValueAtTime(Math.max(SILENT, peak), t + attack)
  const holdEnd = t + Math.max(attack + 0.001, hold)
  gain.gain.exponentialRampToValueAtTime(Math.max(SILENT, peak * sustainShare), holdEnd)
  gain.gain.exponentialRampToValueAtTime(SILENT, holdEnd + release)
  gain.connect(out)
  return { gain, end: holdEnd + release }
}

function oscillator(
  ctx: BaseAudioContext,
  type: OscillatorType,
  freq: number,
  into: AudioNode,
  t: number,
  end: number,
  after: () => void
) {
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  osc.connect(into)
  osc.onended = after
  osc.start(t)
  osc.stop(end + 0.02)
  return osc
}

function noise(ctx: BaseAudioContext, into: AudioNode, t: number, end: number, after: () => void) {
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer(ctx)
  source.loop = true
  source.connect(into)
  source.onended = after
  // A different stretch of the noise each hit, so the drums don't sound copied.
  source.start(t, (t * 7.31) % 0.9)
  source.stop(end + 0.02)
}

type Instrument = (ctx: BaseAudioContext, out: AudioNode, note: MusicNote) => void

const INSTRUMENTS: Record<MusicVoice, Instrument> = {
  // A vibraphone-ish bar: a sine that rings past its length, with a quick, quiet high partial.
  lead(ctx, out, note) {
    const s = MUSIC_TIMBRES.lead
    const decay = Math.min(s.maxDecay, note.length + s.ring)
    const peak = s.peak * note.level
    const body = envelope(ctx, out, note.at, peak, s.attack, s.attack, 1, decay)
    oscillator(ctx, 'sine', hz(note.midi), body.gain, note.at, body.end, () =>
      body.gain.disconnect()
    )
    const shine = envelope(
      ctx,
      out,
      note.at,
      s.partialPeak * note.level,
      s.attack,
      s.attack,
      1,
      0.25
    )
    const freq = hz(note.midi) * s.partial
    oscillator(ctx, 'sine', freq, shine.gain, note.at, shine.end, () => shine.gain.disconnect())
  },
  // Soft keys: a low-passed triangle held for the note, then let go.
  keys(ctx, out, note) {
    const s = MUSIC_TIMBRES.keys
    const env = envelope(
      ctx,
      out,
      note.at,
      s.peak * note.level,
      s.attack,
      note.length,
      s.sustain,
      s.release
    )
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = s.cutoff
    filter.connect(env.gain)
    oscillator(ctx, 'triangle', hz(note.midi), filter, note.at, env.end, () => {
      filter.disconnect()
      env.gain.disconnect()
    })
  },
  // A round, plucked bass: sine with a little low-passed triangle for body.
  bass(ctx, out, note) {
    const s = MUSIC_TIMBRES.bass
    const env = envelope(
      ctx,
      out,
      note.at,
      s.peak * note.level,
      s.attack,
      note.length,
      s.sustain,
      s.release
    )
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = s.cutoff
    filter.connect(env.gain)
    const body = ctx.createGain()
    body.gain.value = s.body
    body.connect(filter)
    oscillator(ctx, 'sine', hz(note.midi), filter, note.at, env.end, () => env.gain.disconnect())
    oscillator(ctx, 'triangle', hz(note.midi), body, note.at, env.end, () => {
      body.disconnect()
      filter.disconnect()
    })
  },
  // A brush tapping the ride: a short tick of high noise.
  tick(ctx, out, note) {
    const s = MUSIC_TIMBRES.tick
    const env = envelope(ctx, out, note.at, s.peak * note.level, 0.002, 0.002, 1, s.decay)
    const filter = ctx.createBiquadFilter()
    filter.type = 'highpass'
    filter.frequency.value = s.cutoff
    filter.connect(env.gain)
    noise(ctx, filter, note.at, env.end, () => {
      filter.disconnect()
      env.gain.disconnect()
    })
  },
  // A brush swished across the snare.
  brush(ctx, out, note) {
    const s = MUSIC_TIMBRES.brush
    const env = envelope(ctx, out, note.at, s.peak * note.level, s.attack, s.attack, 1, s.decay)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = s.centre
    filter.Q.value = s.q
    filter.connect(env.gain)
    noise(ctx, filter, note.at, env.end, () => {
      filter.disconnect()
      env.gain.disconnect()
    })
  },
  // A soft, felt kick: a falling sine.
  kick(ctx, out, note) {
    const s = MUSIC_TIMBRES.kick
    const env = envelope(ctx, out, note.at, s.peak * note.level, 0.004, 0.004, 1, s.decay)
    const osc = oscillator(ctx, 'sine', s.from, env.gain, note.at, env.end, () =>
      env.gain.disconnect()
    )
    osc.frequency.exponentialRampToValueAtTime(s.to, note.at + s.decay)
  },
}

/** Plays `note` on `ctx` into `out`. */
export function playMusicNote(ctx: BaseAudioContext, out: AudioNode, note: MusicNote): void {
  INSTRUMENTS[note.voice](ctx, out, note)
}
