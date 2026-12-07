import { Fragment } from 'react'

/** The movement keys as keycaps, one per set of alternatives: [W A S D] or [↑ ← ↓ →]. */
export function MovementKeys({ groups }: { groups: readonly string[] }) {
  return groups.map((group, index) => (
    <Fragment key={index}>
      {index > 0 && ' or '}
      <kbd>{group}</kbd>
    </Fragment>
  ))
}
