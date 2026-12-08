import {
  MUSIC_CHORDS,
  MUSIC_CONFIG,
  MUSIC_PHRASES,
  barNotes,
  barSeconds,
  beatTime,
  createMusicSequencer,
  musicGain,
  musicMood,
  noteMidi,
  parsePhrase,
  sectionBars,
  type MusicNote,
  type MusicSection,
} from '@/src/session'
import { CONFIG, secondsToTicks, type DayPhase, type GameState } from '@/src/sim'
import { openGame } from './simHelpers'

const SECTIONS: MusicSection[] = ['calm', 'main', 'intense']

function dayAt(phase: DayPhase, secondsLeft: number | null): GameState {
  const game = openGame(1)
  const ticksLeft = secondsLeft === null ? null : secondsToTicks(secondsLeft, CONFIG)
  return { ...game, day: { ...game.day, phase, ticksLeft } }
}

const key = (n: MusicNote) => `${n.at.toFixed(6)}:${n.voice}:${n.midi}`

describe('music: the written tune', () => {
  it('reads note names', () => {
    expect(noteMidi('C4')).toBe(60)
    expect(noteMidi('A4')).toBe(69)
    expect(noteMidi('Bb4')).toBe(70)
    expect(noteMidi('F#4')).toBe(66)
    expect(() => noteMidi('H2')).toThrow()
    expect(() => parsePhrase('Gm7 | X9', null)).toThrow(/Unknown chord/)
    expect(() => parsePhrase('Gm7', '5:C4:1')).toThrow(/Bad melody note/)
  })

  it('has eight bars in every phrase, in a comfortable range, inside the bar', () => {
    for (const [name, phrase] of Object.entries(MUSIC_PHRASES)) {
      expect(phrase.chords, name).toHaveLength(8)
      if (!phrase.melody) continue
      expect(phrase.melody, name).toHaveLength(8)
      for (const bar of phrase.melody) {
        for (const note of bar) {
          expect(note.midi, name).toBeGreaterThanOrEqual(60)
          expect(note.midi, name).toBeLessThanOrEqual(80)
          expect(note.beat + note.beats, name).toBeLessThanOrEqual(4)
        }
      }
    }
    for (const chord of Object.values(MUSIC_CHORDS)) {
      for (const midi of chord.bass) expect(midi).toBeLessThan(57)
      for (const midi of chord.keys) expect(midi).toBeGreaterThanOrEqual(50)
    }
  })

  it('swings the off-beat eighths', () => {
    const spec = MUSIC_CONFIG.sections.main
    const beat = 60 / spec.bpm
    expect(beatTime(spec, 1)).toBeCloseTo(beat)
    expect(beatTime(spec, 1.5)).toBeCloseTo(beat * (1 + spec.swing))
    expect(spec.swing).toBeGreaterThan(0.5)
  })

  it('makes each bar inside its own time, the same every time', () => {
    for (const section of SECTIONS) {
      for (let bar = 0; bar < sectionBars(section); bar++) {
        const notes = barNotes(section, bar, 10)
        expect(notes.length).toBeGreaterThan(0)
        for (const note of notes) {
          expect(note.at).toBeGreaterThanOrEqual(10)
          expect(note.at).toBeLessThan(10 + barSeconds(section))
          expect(note.level).toBeGreaterThan(0)
          expect(note.level).toBeLessThanOrEqual(1)
        }
        expect(barNotes(section, bar, 10)).toEqual(notes)
      }
    }
  })

  it('gets busier from calm to main to the last minute', () => {
    const perSecond = (section: MusicSection) => {
      let count = 0
      for (let bar = 0; bar < sectionBars(section); bar++) {
        count += barNotes(section, bar, 0).length
      }
      return count / (sectionBars(section) * barSeconds(section))
    }
    expect(perSecond('main')).toBeGreaterThan(perSecond('calm') * 1.5)
    expect(perSecond('intense')).toBeGreaterThan(perSecond('main') * 1.3)
    expect(MUSIC_CONFIG.sections.intense.bpm).toBeGreaterThan(MUSIC_CONFIG.sections.main.bpm)
    expect(MUSIC_CONFIG.sections.main.bpm).toBeGreaterThan(MUSIC_CONFIG.sections.calm.bpm)
  })

  it('walks the bass into the next bar’s root by a half step', () => {
    const notes = barNotes('main', 0, 0).filter((n) => n.voice === 'bass')
    expect(notes).toHaveLength(4)
    // Bar 1 is Gm7, bar 2 C9 (root C3 = 48): the fourth note leans into it.
    expect(notes[0]?.midi).toBe(MUSIC_CHORDS.Gm7.bass[0])
    expect(Math.abs((notes[3]?.midi ?? 0) - MUSIC_CHORDS.C9.bass[0])).toBe(1)
  })
})

describe('music: which section plays', () => {
  it('follows the day’s phase and timer', () => {
    expect(musicMood(null)).toBe('calm')
    expect(musicMood(dayAt('beforeOpening', null))).toBe('calm')
    expect(musicMood(dayAt('beforeOpening', 3))).toBe('calm')
    expect(musicMood(dayAt('open', 240))).toBe('main')
    expect(musicMood(dayAt('open', MUSIC_CONFIG.intenseLastSeconds + 1))).toBe('main')
    expect(musicMood(dayAt('open', MUSIC_CONFIG.intenseLastSeconds))).toBe('intense')
    expect(musicMood(dayAt('open', 1))).toBe('intense')
    expect(musicMood(dayAt('afterHours', 50))).toBe('intense')
    expect(musicMood(dayAt('lightsOut', 6))).toBe('silent')
    expect(musicMood(dayAt('results', null))).toBe('calm')
  })

  it('has its loudness from master × music, silent when muted', () => {
    expect(musicGain({ masterVolume: 100, musicVolume: 50, muted: false })).toBeCloseTo(0.25)
    expect(musicGain({ masterVolume: 100, musicVolume: 100, muted: true })).toBe(0)
  })
})

describe('music sequencer', () => {
  it('is silent until asked, then starts at bar one', () => {
    const seq = createMusicSequencer()
    expect(seq.schedule(0, 5)).toEqual([])
    seq.want('main')
    const notes = seq.schedule(5, 5 + barSeconds('main'))
    expect(notes.map(key)).toEqual(barNotes('main', 0, 5).map(key))
    expect(seq.section).toBe('main')
  })

  it('hands out the same notes however the time is cut into windows', () => {
    const whole = createMusicSequencer()
    whole.want('main')
    const once = whole.schedule(1, 41)
    const sliced = createMusicSequencer()
    sliced.want('main')
    const pieces: MusicNote[] = []
    for (let t = 1; t < 41; t += 0.025 + (t % 0.07)) {
      pieces.push(...sliced.schedule(t, Math.min(41, t + 0.025 + (t % 0.07))))
    }
    expect(pieces.map(key)).toEqual(once.map(key))
    expect(new Set(once.map(key)).size).toBe(once.length)
  })

  it('loops a section after its last bar', () => {
    const seq = createMusicSequencer()
    seq.want('calm')
    const loop = sectionBars('calm') * barSeconds('calm')
    const first = seq.schedule(0, barSeconds('calm'))
    seq.schedule(barSeconds('calm'), loop)
    const again = seq.schedule(loop, loop + barSeconds('calm'))
    expect(again.map((n) => n.midi)).toEqual(first.map((n) => n.midi))
    expect(again[0]?.at).toBeCloseTo(loop)
  })

  it('changes section at the next bar line, from that section’s first bar', () => {
    const seq = createMusicSequencer()
    seq.want('calm')
    const bar = barSeconds('calm')
    seq.schedule(0, bar * 0.4)
    seq.want('main')
    expect(seq.section).toBe('calm')
    const rest = seq.schedule(bar * 0.4, bar + barSeconds('main'))
    const before = rest.filter((n) => n.at < bar)
    const after = rest.filter((n) => n.at >= bar)
    expect(before.every((n) => n.voice !== 'bass' || n.midi === MUSIC_CHORDS.Fmaj7.bass[2])).toBe(
      true
    )
    expect(after.map(key)).toEqual(barNotes('main', 0, bar).map(key))
    expect(seq.section).toBe('main')
  })

  it('carries on when the same section is asked for again (a reconnect)', () => {
    const seq = createMusicSequencer()
    const steady = createMusicSequencer()
    seq.want('main')
    steady.want('main')
    const a = seq.schedule(0, 7)
    // The game screen goes and comes back within a frame: calm, then main again.
    seq.want('calm')
    seq.want('main')
    const b = seq.schedule(7, 20)
    expect([...a, ...b].map(key)).toEqual(steady.schedule(0, 20).map(key))
  })

  it('stops at once for lights out and starts over afterwards', () => {
    const seq = createMusicSequencer()
    seq.want('intense')
    seq.schedule(0, 3)
    seq.want('silent')
    expect(seq.section).toBeNull()
    expect(seq.schedule(3, 6)).toEqual([])
    seq.want('calm')
    expect(seq.schedule(6, 6 + barSeconds('calm')).map(key)).toEqual(
      barNotes('calm', 0, 6).map(key)
    )
  })

  it('picks up at the next bar instead of playing missed notes late', () => {
    const seq = createMusicSequencer()
    seq.want('main')
    seq.schedule(0, 1)
    // The tab was hidden for a minute.
    const notes = seq.schedule(61, 61 + barSeconds('main'))
    expect(notes.map(key)).toEqual(barNotes('main', 1, 61).map(key))
  })
})

describe('music sequencer gaps', () => {
  it('drops a short gap’s notes, keeping the beat', () => {
    const seq = createMusicSequencer()
    const steady = createMusicSequencer()
    seq.want('intense')
    steady.want('intense')
    seq.schedule(0, 1)
    const notes = seq.schedule(1.2, 4)
    expect(notes.every((n) => n.at >= 1.2)).toBe(true)
    expect(notes.map(key)).toEqual(
      steady
        .schedule(0, 4)
        .filter((n) => n.at >= 1.2)
        .map(key)
    )
  })
})
