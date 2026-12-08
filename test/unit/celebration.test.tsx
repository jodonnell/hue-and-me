import { render } from '@testing-library/react'
import { ResultsCelebration } from '@/src/ui/DayResultsView'
import { CELEBRATION_CONFIG, celebrationFor } from '@/src/ui/celebration'

describe('results celebration', () => {
  it('celebrates a rated day, more for a better rating, and not an unrated one', () => {
    expect(celebrationFor(null)).toBeNull()
    for (const rating of ['gold', 'silver', 'bronze'] as const) {
      const c = celebrationFor(rating)
      expect(c?.rating).toBe(rating)
      expect(c?.title).toBeTruthy()
      expect(c?.splats).toHaveLength(CELEBRATION_CONFIG.splats[rating])
    }
    const counts = (['bronze', 'silver', 'gold'] as const).map(
      (r) => celebrationFor(r)?.splats.length
    )
    expect(counts).toEqual([...counts].sort((a = 0, b = 0) => a - b))
  })

  it('is the same every time, with splats in the banner ends’ padding, landing in turn', () => {
    expect(celebrationFor('gold')).toEqual(celebrationFor('gold'))
    const splats = celebrationFor('gold')?.splats ?? []
    for (const splat of splats) {
      // Wholly inside the padding at its end, so never over the title.
      expect(splat.inset - splat.size / 2).toBeGreaterThanOrEqual(0)
      expect(splat.inset + splat.size / 2).toBeLessThanOrEqual(CELEBRATION_CONFIG.gutterRem)
      expect(splat.top).toBeGreaterThanOrEqual(0)
      expect(splat.top).toBeLessThanOrEqual(100)
    }
    expect(splats.map((s) => s.delayMs)).toEqual(
      splats.map((_, i) => i * CELEBRATION_CONFIG.staggerMs)
    )
  })

  it('draws a decorative banner (hidden from screen readers) only for a rated day', () => {
    const { container, rerender } = render(<ResultsCelebration rating="silver" />)
    const banner = container.querySelector('.day-celebration')
    expect(banner?.getAttribute('aria-hidden')).toBe('true')
    expect(banner?.textContent).toBe(celebrationFor('silver')?.title)
    expect(container.querySelectorAll('.day-celebration-splat')).toHaveLength(
      CELEBRATION_CONFIG.splats.silver
    )
    rerender(<ResultsCelebration rating={null} />)
    expect(container.querySelector('.day-celebration')).toBeNull()
  })
})
