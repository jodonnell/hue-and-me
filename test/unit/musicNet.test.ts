// @vitest-environment node
import { MUSIC_CONFIG, musicMood, type MusicMood } from '@/src/session'
import { CONFIG, secondsToTicks, type Config, type GameState } from '@/src/sim'
import { netGamePair } from './netGameHelpers'
import { openGame } from './simHelpers'

/** A short evening, so the whole day's end fits in a test. */
const CONFIG_SHORT: Config = { ...CONFIG, days: { ...CONFIG.days, afterHoursSeconds: 2 } }

function openWith(secondsLeft: number, config: Config): GameState {
  const game = openGame(3, config)
  return {
    ...game,
    day: { ...game.day, ticksLeft: secondsToTicks(secondsLeft, config), arrivals: [] },
  }
}

/** Each side's music changes, as `mood@tick` of the newest state it saw. */
async function musicChanges(initialState: GameState, config: Config, ms: number) {
  const pair = await netGamePair({ initialState, config })
  await pair.run(200)
  const changes = { host: [] as string[], guest: [] as string[] }
  const last: { host: MusicMood | null; guest: MusicMood | null } = { host: null, guest: null }
  const look = (side: 'host' | 'guest', state: GameState) => {
    const mood = musicMood(state, config)
    if (mood === last[side]) return
    last[side] = mood
    changes[side].push(`${mood}@${state.tick}`)
  }
  // Animation frames on both screens, about 60 a second.
  await pair.run(ms, 16, () => {
    look('host', pair.host.latestState())
    look('guest', pair.guest.latestState())
  })
  return changes
}

describe('music online', () => {
  it('turns busier on both screens at the same tick of the shared day clock', async () => {
    const changes = await musicChanges(
      openWith(MUSIC_CONFIG.intenseLastSeconds + 2, CONFIG),
      CONFIG,
      3000
    )
    expect(changes.host.map((c) => c.split('@')[0])).toEqual(['main', 'intense'])
    // The guest sees the change in the snapshot of the same tick (its first state is later).
    expect(changes.guest.at(-1)).toBe(changes.host.at(-1))
    expect(changes.guest.map((c) => c.split('@')[0])).toEqual(['main', 'intense'])
  })

  it('stops for lights out and turns calm at the results, on both screens alike', async () => {
    const changes = await musicChanges(openWith(1, CONFIG_SHORT), CONFIG_SHORT, 12_000)
    expect(changes.host.map((c) => c.split('@')[0])).toEqual(['intense', 'silent', 'calm'])
    expect(changes.guest.slice(1)).toEqual(changes.host.slice(1))
  })
})
