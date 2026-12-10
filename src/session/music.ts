import { CONFIG, daySecondsLeft, type Config, type GameState } from '@/src/sim'
import type { Settings } from './settings'
import { effectsGain } from './sounds'

/*
 * Music (the Audio spec): a playful, slightly jazzy loop, written here as original note data and
 * played by a small sequencer. Three sections: a calm one for the menus and between days, the
 * main one while the store is open, and a busier one for the last minute of opening and after
 * hours. Which one plays follows the authoritative day (`musicMood`), so host and guest change
 * at the same moments of the shared day clock.
 *
 * Everything here is pure: the sequencer turns windows of time (seconds on any clock) into note
 * events; the UI's music player feeds it from the Web Audio clock and synthesizes the notes.
 */

/** A section of the music. */
export type MusicSection = 'calm' | 'main' | 'intense'

/** What should be heard: a section, or nothing (lights out). */
export type MusicMood = MusicSection | 'silent'

/** The instruments: vibraphone-like lead, soft keys, upright-like bass and brushed drums. */
export type MusicVoice = 'lead' | 'keys' | 'bass' | 'tick' | 'brush' | 'kick'

/** One note to play. */
export interface MusicNote {
  /** When it starts (seconds, on the clock the sequencer was given). */
  at: number
  voice: MusicVoice
  /** MIDI note number (60 is middle C); 0 for drums. */
  midi: number
  /** How long it's held, in seconds. */
  length: number
  /** How loud, 0..1 (before the music volume). */
  level: number
}

/** A chord: the bass's root, third and fifth, and the keys' voicing (MIDI notes). */
interface Chord {
  bass: readonly [number, number, number]
  keys: readonly number[]
}

/** The chords used, in F major (rootless 7th/9th voicings for the keys). */
export const MUSIC_CHORDS = {
  Fmaj7: { bass: [41, 45, 48], keys: [57, 60, 64, 67] },
  Gm7: { bass: [43, 46, 50], keys: [58, 62, 65, 69] },
  Am7: { bass: [45, 48, 52], keys: [55, 60, 64, 67] },
  Bbmaj7: { bass: [46, 50, 53], keys: [57, 62, 65, 72] },
  C9: { bass: [48, 52, 55], keys: [58, 62, 64, 67] },
  C7sus: { bass: [48, 53, 55], keys: [58, 62, 65, 67] },
  D7: { bass: [38, 42, 45], keys: [54, 57, 60, 64] },
  Dm7: { bass: [38, 41, 45], keys: [53, 57, 60, 64] },
  Eb9: { bass: [39, 43, 46], keys: [55, 58, 61, 65] },
} as const satisfies Record<string, Chord>

export type ChordName = keyof typeof MUSIC_CHORDS

/** A melody note: the beat in the bar it starts on (x.5 is a swung eighth), MIDI, beats held. */
export interface MelodyNote {
  beat: number
  midi: number
  beats: number
}

/** Eight bars: one or two chords a bar (the second from beat 3), and the melody, if any. */
export interface Phrase {
  chords: readonly (readonly ChordName[])[]
  melody: readonly (readonly MelodyNote[])[] | null
}

/**
 * The tune, written as text to stay readable: chords as `Gm7 | C9 | Am7 D7 | ...` (one or two a
 * bar) and each bar's melody as `beat:note:beats` (`1.5:Bb4:0.5`: a swung eighth on the "and"
 * of two, held half a beat), bars separated by `|`. A little ii–V motif, answered and varied
 * (original).
 */
const PHRASE_TEXT = {
  a1: {
    chords: 'Gm7 | C9 | Fmaj7 | D7 | Gm7 | C9 | Am7 D7 | Gm7 C9',
    melody: `
      0.5:D5:0.5 1:F5:0.5 1.5:D5:0.5 2:Bb4:1.5 3.5:A4:0.5 |
      0:Bb4:1 1:G4:0.5 1.5:E4:1.5 3.5:D4:0.5 |
      0.5:A4:0.5 1:C5:0.5 1.5:E5:1.5 3:D5:0.5 3.5:C5:0.5 |
      0:F#4:1 1:A4:0.5 1.5:C5:1.5 |
      0.5:D5:0.5 1:F5:0.5 1.5:G5:0.5 2:F5:1 3.5:D5:0.5 |
      0:E5:1 1:D5:0.5 1.5:Bb4:1 3:G4:0.5 3.5:Bb4:0.5 |
      0:C5:1 1:A4:0.5 2:F#4:0.5 2.5:A4:0.5 3:C5:1 |
      0:Bb4:1.5 2:G4:0.5 2.5:E4:1.5`,
  },
  a2: {
    chords: 'Gm7 | C9 | Fmaj7 | D7 | Gm7 | C9 | Am7 D7 | Gm7 C9',
    melody: `
      0.5:D5:0.5 1:F5:0.5 1.5:D5:0.5 2:Bb4:1.5 3.5:A4:0.5 |
      0:Bb4:1 1:G4:0.5 1.5:E4:1.5 3.5:D4:0.5 |
      0.5:A4:0.5 1:C5:0.5 1.5:E5:1.5 3:D5:0.5 3.5:C5:0.5 |
      0:F#4:0.5 0.5:A4:0.5 1:C5:0.5 1.5:Eb5:0.5 2:D5:1.5 |
      0:D5:0.5 0.5:F5:1 2:D5:0.5 2.5:C5:0.5 3:Bb4:1 |
      0:E5:0.5 0.5:G5:1 2:E5:0.5 2.5:D5:0.5 3:C5:1 |
      0:C5:0.5 0.5:E5:1 2:C5:0.5 2.5:A4:0.5 3:F#4:1 |
      0:G4:0.5 0.5:Bb4:0.5 1:D5:1 2:C5:0.5 2.5:A4:1.5`,
  },
  b: {
    chords: 'Bbmaj7 | Eb9 | Am7 | D7 | Gm7 | C9 | Fmaj7 | C7sus',
    melody: `
      0:D5:1 1:C5:0.5 1.5:A4:1.5 3.5:F4:0.5 |
      0:G4:1 1:Bb4:0.5 1.5:Db5:1.5 |
      0.5:C5:0.5 1:E5:1 2:D5:0.5 2.5:C5:1 |
      0:A4:1 1.5:F#4:0.5 2:A4:0.5 2.5:C5:1 |
      0:D5:0.5 0.5:F5:1 2:D5:0.5 2.5:Bb4:1 |
      0:G4:0.5 0.5:Bb4:0.5 1:D5:1 2.5:C5:0.5 3:Bb4:1 |
      0:A4:2 2.5:C5:0.5 3:A4:0.5 3.5:F4:0.5 |
      0:G4:0.5 0.5:Bb4:0.5 1:C5:1`,
  },
  /** The band without the tune: a rest for the ear. */
  aRest: { chords: 'Gm7 | C9 | Fmaj7 | D7 | Gm7 | C9 | Am7 D7 | Gm7 C9', melody: null },
  calm1: {
    chords: 'Fmaj7 | Bbmaj7 | Am7 | Gm7 C9 | Fmaj7 | Dm7 | Gm7 | C9',
    melody: `
      0:C5:1.5 2:A4:2 |
      0:D5:1.5 2:A4:2 |
      0:E5:1 1:C5:1 2:G4:2 |
      0:Bb4:1 1:D5:1 2:C5:2 |
      0.5:A4:1 2:C5:1.5 |
      0:F5:1.5 2:D5:1.5 |
      0:D5:1 1:Bb4:1 2:A4:2 |
      0:G4:3`,
  },
  calm2: {
    chords: 'Fmaj7 | Bbmaj7 | Am7 | Gm7 C9 | Fmaj7 | Dm7 | Gm7 | C9',
    melody: `
      0:E5:1.5 2:C5:2 |
      0:D5:1 1:F5:1 2:D5:2 |
      0:C5:1 1:E5:1 2:G5:1.5 |
      0:F5:1 1:D5:1 2:E5:2 |
      0:C5:1.5 2:A4:1.5 |
      0:A4:1 1:C5:1 2:F5:1.5 |
      0:D5:1.5 2:Bb4:1.5 |
      0:C5:1 1:G4:2`,
  },
  calmRest: { chords: 'Fmaj7 | Bbmaj7 | Am7 | Gm7 C9 | Fmaj7 | Dm7 | Gm7 | C9', melody: null },
} as const satisfies Record<string, { chords: string; melody: string | null }>

export type PhraseName = keyof typeof PHRASE_TEXT

const NOTE_STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** A note name (`C4` is middle C, 60; `F#4`, `Bb4`) as a MIDI number. */
export function noteMidi(name: string): number {
  const match = /^([A-G])(#|b)?(-?\d)$/.exec(name)
  if (!match) throw new Error(`Not a note: ${name}`)
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
  return 12 * (Number(match[3]) + 1) + NOTE_STEPS[match[1]] + accidental
}

const isChord = (name: string): name is ChordName => Object.hasOwn(MUSIC_CHORDS, name)

/** Reads a phrase written as text (see `PHRASE_TEXT`); throws on a mistake. */
export function parsePhrase(chords: string, melody: string | null): Phrase {
  const bars = (text: string) =>
    text.split('|').map((bar) => bar.trim().split(/\s+/).filter(Boolean))
  return {
    chords: bars(chords).map((names) => {
      if (names.length < 1 || names.length > 2)
        throw new Error(`One or two chords a bar: ${chords}`)
      return names.map((name) => {
        if (!isChord(name)) throw new Error(`Unknown chord: ${name}`)
        return name
      })
    }),
    melody:
      melody === null
        ? null
        : bars(melody).map((notes) =>
            notes.map((note) => {
              const [beat, name, beats] = note.split(':')
              const parsed = {
                beat: Number(beat),
                midi: noteMidi(name ?? ''),
                beats: Number(beats),
              }
              if (!(parsed.beat >= 0 && parsed.beat < 4 && parsed.beats > 0)) {
                throw new Error(`Bad melody note: ${note}`)
              }
              return parsed
            })
          ),
  }
}

/** The phrases, read from `PHRASE_TEXT`. */
export const MUSIC_PHRASES: Record<PhraseName, Phrase> = Object.fromEntries(
  Object.entries(PHRASE_TEXT).map(([name, text]) => [name, parsePhrase(text.chords, text.melody)])
) as Record<PhraseName, Phrase>

/** A drum hit in a bar: the beat (x.5 swung), which drum and how hard (0..1). */
export type DrumHit = readonly [beat: number, voice: 'tick' | 'brush' | 'kick', level: number]

/** A keys hit in a bar: the beat (x.5 swung), beats held and how hard (0..1). */
export type CompHit = readonly [beat: number, beats: number, level: number]

export interface SectionSpec {
  /** Beats a minute. */
  bpm: number
  /** Where the swung eighth falls, as a share of the beat (0.5 straight, 0.67 a full triplet). */
  swing: number
  /** Played in turn, then again from the first. */
  phrases: readonly PhraseName[]
  /** The bass: `half` (root and fifth, two beats each) or `walk` (a note every beat). */
  bass: 'half' | 'walk'
  /** Beats the bass holds each note for, as a share of its step. */
  bassHold: number
  comp: readonly CompHit[]
  drums: readonly DrumHit[]
  /** How loud each instrument is (0..1). `leadHigh` doubles the tune an octave up (0: off). */
  levels: Record<'lead' | 'leadHigh' | 'keys' | 'bass' | 'drums', number>
}

/** The music's numbers. */
export const MUSIC_CONFIG = {
  /** The busier section starts with this many seconds of opening left (and runs after hours). */
  intenseLastSeconds: 60,
  beatsPerBar: 4,
  /**
   * A window starting at most this many seconds after the last one ended carries straight on
   * in time (the gap's notes are dropped, never played late); a longer gap (a hidden tab) picks
   * up at the next bar.
   */
  catchUpSeconds: 0.25,
  sections: {
    calm: {
      bpm: 84,
      swing: 0.6,
      phrases: ['calm1', 'calmRest', 'calm2', 'calmRest'],
      bass: 'half',
      bassHold: 0.9,
      comp: [
        [0, 1.8, 0.8],
        [2, 1.8, 0.6],
      ],
      drums: [
        [0, 'tick', 0.35],
        [1, 'brush', 0.3],
        [2, 'tick', 0.3],
        [3, 'brush', 0.3],
      ],
      levels: { lead: 0.5, leadHigh: 0, keys: 0.26, bass: 0.6, drums: 0.4 },
    },
    main: {
      bpm: 112,
      swing: 0.64,
      phrases: ['a1', 'a2', 'b', 'aRest'],
      bass: 'walk',
      bassHold: 0.85,
      // A Charleston-like comp: on one, and the swung "and" of three.
      comp: [
        [0, 1.2, 0.8],
        [2.5, 0.8, 0.65],
      ],
      // A brushed ride: ding, ding-a, ding, ding-a; brushes on two and four.
      drums: [
        [0, 'tick', 0.55],
        [0, 'kick', 0.5],
        [1, 'tick', 0.5],
        [1, 'brush', 0.5],
        [1.5, 'tick', 0.3],
        [2, 'tick', 0.55],
        [3, 'tick', 0.5],
        [3, 'brush', 0.5],
        [3.5, 'tick', 0.3],
      ],
      levels: { lead: 0.55, leadHigh: 0, keys: 0.26, bass: 0.7, drums: 0.5 },
    },
    intense: {
      bpm: 124,
      swing: 0.6,
      phrases: ['a1', 'b', 'a2', 'aRest'],
      bass: 'walk',
      bassHold: 0.8,
      // Short stabs on the beat and off it.
      comp: [
        [0, 0.6, 0.8],
        [1.5, 0.35, 0.55],
        [2.5, 0.6, 0.7],
        [3.5, 0.35, 0.5],
      ],
      // Every eighth on the ride, brushes on two and four, a soft kick on one and three.
      drums: [
        [0, 'tick', 0.6],
        [0, 'kick', 0.55],
        [0.5, 'tick', 0.35],
        [1, 'tick', 0.5],
        [1, 'brush', 0.6],
        [1.5, 'tick', 0.35],
        [2, 'tick', 0.6],
        [2, 'kick', 0.45],
        [2.5, 'tick', 0.35],
        [3, 'tick', 0.5],
        [3, 'brush', 0.6],
        [3.5, 'tick', 0.4],
      ],
      levels: { lead: 0.55, leadHigh: 0.2, keys: 0.28, bass: 0.75, drums: 0.6 },
    },
  } satisfies Record<MusicSection, SectionSpec>,
} as const

/** The music's loudness (0..1) from the settings, as `effectsGain` (see `sounds.ts`). */
export function musicGain(settings: Pick<Settings, 'masterVolume' | 'musicVolume' | 'muted'>) {
  return effectsGain({ ...settings, effectsVolume: settings.musicVolume })
}

/**
 * What the music should be for a game in `state` (`null`: no game, the menus): calm before
 * opening and at the results, the main section while open, the busier one in the last
 * `intenseLastSeconds` of opening and after hours, and nothing at lights out. Only the day's
 * phase and timer count, which come from the host, so both players hear the same section.
 */
export function musicMood(
  state: Pick<GameState, 'day'> | null,
  config: Config = CONFIG
): MusicMood {
  if (!state) return 'calm'
  switch (state.day.phase) {
    case 'beforeOpening':
    case 'results':
      return 'calm'
    case 'open': {
      const left = daySecondsLeft(state.day, config)
      return left !== null && left <= MUSIC_CONFIG.intenseLastSeconds ? 'intense' : 'main'
    }
    case 'afterHours':
      return 'intense'
    case 'lightsOut':
      return 'silent'
  }
}

/** Seconds from the start of a bar to `beat` in it, at the section's tempo and swing. */
export function beatTime(spec: Pick<SectionSpec, 'bpm' | 'swing'>, beat: number): number {
  const whole = Math.floor(beat)
  const part = beat - whole
  return (whole + (part === 0.5 ? spec.swing : part)) * (60 / spec.bpm)
}

/** Seconds a bar of `section` lasts. */
export function barSeconds(section: MusicSection): number {
  return (MUSIC_CONFIG.beatsPerBar * 60) / MUSIC_CONFIG.sections[section].bpm
}

/** How many bars `section` plays before it repeats. */
export function sectionBars(section: MusicSection): number {
  return MUSIC_CONFIG.sections[section].phrases.length * 8
}

function phraseBar(section: MusicSection, bar: number) {
  const spec = MUSIC_CONFIG.sections[section]
  const at = ((bar % sectionBars(section)) + sectionBars(section)) % sectionBars(section)
  const phrase: Phrase = MUSIC_PHRASES[spec.phrases[Math.floor(at / 8)]]
  return { chords: phrase.chords[at % 8], melody: phrase.melody?.[at % 8] ?? [] }
}

/**
 * The notes of bar `bar` of `section` (counted from the section's start, looping), starting at
 * `start` seconds, in time order.
 */
export function barNotes(section: MusicSection, bar: number, start: number): MusicNote[] {
  const spec: SectionSpec = MUSIC_CONFIG.sections[section]
  const beat = 60 / spec.bpm
  const { chords, melody } = phraseBar(section, bar)
  const chordNamed = (name: ChordName | undefined): Chord => MUSIC_CHORDS[name ?? 'Fmaj7']
  const next = chordNamed(phraseBar(section, bar + 1).chords[0])
  const chordAt = (b: number) => chordNamed(chords[b >= 2 && chords.length > 1 ? 1 : 0])
  const notes: MusicNote[] = []
  const at = (b: number) => start + beatTime(spec, b)
  const { levels } = spec

  for (const { beat: b, midi, beats } of melody) {
    notes.push({ at: at(b), voice: 'lead', midi, length: beats * beat, level: levels.lead })
    if (levels.leadHigh > 0) {
      const length = beats * beat
      notes.push({ at: at(b), voice: 'lead', midi: midi + 12, length, level: levels.leadHigh })
    }
  }

  for (const [b, beats, level] of spec.comp) {
    for (const midi of chordAt(b).keys) {
      notes.push({
        at: at(b),
        voice: 'keys',
        midi,
        length: beats * beat,
        level: levels.keys * level,
      })
    }
  }

  // The bass: walking (root, a chord tone, another, then a half step into the next bar's root),
  // or root and fifth on the calm section.
  const first = chordNamed(chords[0])
  const second = chords.length > 1 ? chordNamed(chords[1]) : null
  let line: number[]
  if (spec.bass === 'half') {
    line = [first.bass[0], second ? second.bass[0] : first.bass[2]]
  } else {
    const [root, third, fifth] = first.bass
    const target = next.bass[0]
    const third3 = second ? second.bass[0] : bar % 2 === 0 ? fifth : third
    const approach = target > third3 ? target - 1 : target + 1
    line = second
      ? [root, fifth, third3, approach]
      : [root, bar % 2 === 0 ? third : fifth, third3, approach]
  }
  const step = MUSIC_CONFIG.beatsPerBar / line.length
  line.forEach((midi, i) => {
    notes.push({
      at: at(i * step),
      voice: 'bass',
      midi,
      length: step * spec.bassHold * beat,
      level: levels.bass,
    })
  })

  for (const [b, voice, level] of spec.drums) {
    notes.push({ at: at(b), voice, midi: 0, length: 0, level: levels.drums * level })
  }
  return notes.sort((a, b) => a.at - b.at)
}

/**
 * Plays the music forward in windows of time: `schedule(from, until)` returns the notes starting
 * in [from, until). A section asked for with `want` starts at the next bar line (or at once from
 * silence, at bar one); asking for the one already playing changes nothing, so the music
 * carries on across a reconnect. `want('silent')` stops at once. If `from` is later than where
 * it got to by more than `catchUpSeconds` (a hidden tab), it picks up at the next bar from
 * `from`; a shorter gap keeps the beat and drops the notes that fell in it. No note ever starts
 * before `from`.
 */
export interface MusicSequencer {
  /** The section playing, or `null` when silent. */
  readonly section: MusicSection | null
  /** The section asked for (or `silent`). */
  readonly wanted: MusicMood
  want(mood: MusicMood): void
  schedule(from: number, until: number): MusicNote[]
}

export function createMusicSequencer(): MusicSequencer {
  let wanted: MusicMood = 'silent'
  let section: MusicSection | null = null
  /** The bar being played (counted from the section's start) and when it started. */
  let bar = 0
  let barStart = 0
  /** Notes before this time have been handed out. */
  let cursor = 0

  return {
    get section() {
      return section
    },
    get wanted() {
      return wanted
    },
    want(mood) {
      wanted = mood
      if (mood === 'silent') section = null
    },
    schedule(from, until) {
      if (wanted === 'silent') return []
      if (section === null) {
        section = wanted
        bar = 0
        barStart = from
        cursor = from
      } else if (from > cursor + MUSIC_CONFIG.catchUpSeconds) {
        // Fell behind: start the next bar now rather than play the missed notes late.
        bar++
        barStart = from
        cursor = from
        if (wanted !== section) {
          section = wanted
          bar = 0
        }
      } else if (from > cursor) {
        // A short stall: keep the beat, but skip what's already due (a late note clicks).
        cursor = from
      }
      const out: MusicNote[] = []
      while (cursor < until) {
        const end = barStart + barSeconds(section)
        for (const note of barNotes(section, bar, barStart)) {
          if (note.at >= cursor && note.at < until && note.at < end) out.push(note)
        }
        if (until < end) {
          cursor = until
          break
        }
        cursor = end
        barStart = end
        if (wanted !== section) {
          section = wanted
          bar = 0
        } else {
          bar = (bar + 1) % sectionBars(section)
        }
      }
      return out
    },
  }
}
