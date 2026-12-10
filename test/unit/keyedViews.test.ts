// @vitest-environment node
import { createKeyedViews } from '@/src/render/keyedViews'

describe('keyed views', () => {
  it('makes a view once, remakes it when its key changes, and destroys the unused', () => {
    const destroyed: string[] = []
    const views = createKeyedViews<string, string>((view) => destroyed.push(view))
    let made = 0
    const make = (name: string) => () => `${name}${made++}`
    expect(views.use('a', 'k1', make('a'))).toBe('a0')
    expect(views.use('b', 'k1', make('b'))).toBe('b1')
    views.prune()
    expect(destroyed).toEqual([])
    // Same key: kept; new key: the old one destroyed first.
    expect(views.use('a', 'k1', make('a'))).toBe('a0')
    expect(views.use('b', 'k2', make('b'))).toBe('b2')
    expect(destroyed).toEqual(['b1'])
    views.prune()
    expect(views.get('a')).toBe('a0')
    // Not used this time: destroyed.
    views.use('b', 'k2', make('b'))
    views.prune()
    expect(destroyed).toEqual(['b1', 'a0'])
    expect(views.get('a')).toBeUndefined()
    views.destroy()
    expect(destroyed).toEqual(['b1', 'a0', 'b2'])
    expect(views.get('b')).toBeUndefined()
  })
})
