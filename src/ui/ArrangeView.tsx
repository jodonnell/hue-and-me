import { useState, type CSSProperties } from 'react'
import type { ArrangeHud, ArrangeStationHud } from '@/src/session'
import type { Direction, MachineMove } from '@/src/sim'
import { shortStationName } from './stationNames'

/*
 * The arrange tab between days (the Warehouse spec's grid-based placement): a top-down grid of the
 * open floor behind the front desk with the stations around it. Either player picks one of the
 * machines they bought, then clicks a tile to move it there, turns it to be worked from another
 * side, or nudges it a tile with the arrow buttons. A side it can't be turned to where it stands is
 * kept for the next tile clicked, so a machine can be moved and turned in one step. The sim checks
 * every move (`moveMachine`); a place it would refuse is shown as one, and clicking it says why
 * instead of sending the move. Both players see the layout change as it's made, in the grid and in
 * the store.
 */

/** A move from the arrange grid: a bought machine to a tile, worked from a side. */
export type MoveMachineHandler = (move: MachineMove) => void

const SIDES: [Direction, string][] = [
  ['north', 'North'],
  ['east', 'East'],
  ['south', 'South'],
  ['west', 'West'],
]

const NUDGES: [string, string, number, number][] = [
  ['←', 'west', -1, 0],
  ['↑', 'north', 0, -1],
  ['↓', 'south', 0, 1],
  ['→', 'east', 1, 0],
]

/** Why the machine can't go to (x, y) worked from `facing`, or `null` if it can. */
function placeProblem(
  machine: ArrangeStationHud,
  x: number,
  y: number,
  facing: Direction
): string | null {
  const option = machine.options.find((o) => o.x === x && o.y === y && o.facing === facing)
  return option ? option.problem : 'Machines go on the open floor behind the desk.'
}

/** Where a station sits in the grid (clipped to the window). */
function stationArea(arrange: ArrangeHud, s: ArrangeStationHud): CSSProperties {
  const left = Math.max(s.x, arrange.x)
  const top = Math.max(s.y, arrange.y)
  const right = Math.min(s.x + s.width, arrange.x + arrange.width)
  const bottom = Math.min(s.y + s.height, arrange.y + arrange.height)
  return {
    gridColumn: `${left - arrange.x + 1} / ${right - arrange.x + 1}`,
    gridRow: `${top - arrange.y + 1} / ${bottom - arrange.y + 1}`,
  }
}

export function ArrangeTab({
  arrange,
  onMove,
  disabled,
}: {
  arrange: ArrangeHud
  onMove: MoveMachineHandler
  disabled: boolean
}) {
  const movable = arrange.stations.filter((s) => s.movable)
  const [chosen, setChosen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // A side chosen that the machine can't be turned to where it stands: the next tile clicked
  // places it worked from that side.
  const [pending, setPending] = useState<{ id: string; facing: Direction } | null>(null)
  const selected = movable.find((s) => s.id === chosen) ?? movable[0] ?? null
  const facing: Direction | null =
    selected && pending?.id === selected.id ? pending.facing : (selected?.facing ?? null)

  const tryMove = (x: number, y: number, side: Direction) => {
    if (!selected || disabled) return
    if (x === selected.x && y === selected.y && side === selected.facing) return
    const problem = placeProblem(selected, x, y, side)
    if (problem) {
      setMessage(`Can't move ${selected.name} there: ${problem}`)
      return
    }
    setMessage(null)
    setPending(null)
    onMove({ step: arrange.step, stationId: selected.id, x, y, facing: side })
  }

  const turn = (side: Direction) => {
    if (!selected || disabled) return
    if (side === selected.facing) {
      setPending(null)
      setMessage(null)
      return
    }
    const problem = placeProblem(selected, selected.x, selected.y, side)
    if (problem === null) {
      tryMove(selected.x, selected.y, side)
      return
    }
    setPending({ id: selected.id, facing: side })
    setMessage(
      `Can't turn ${selected.name} where it stands: ${problem} Pick a tile where it fits worked ` +
        `from the ${side}.`
    )
  }

  const cells = arrange.tiles.map((kind, i) => {
    const x = arrange.x + (i % arrange.width)
    const y = arrange.y + Math.floor(i / arrange.width)
    const problem = selected && facing ? placeProblem(selected, x, y, facing) : 'No machine chosen.'
    const fits = kind === 'equipment' && problem === null
    return (
      <button
        key={`${x},${y}`}
        type="button"
        className={`arrange-tile tile-${kind}${fits ? ' fits' : ''}`}
        style={{ gridColumn: (i % arrange.width) + 1, gridRow: Math.floor(i / arrange.width) + 1 }}
        aria-label={
          selected
            ? `Move ${selected.name} to column ${x}, row ${y}: ${problem ?? 'fits'}`
            : `Column ${x}, row ${y}`
        }
        title={problem ?? undefined}
        disabled={disabled || !selected}
        onClick={() => facing && tryMove(x, y, facing)}
      />
    )
  })

  const stations = arrange.stations.map((s) => {
    const className = `arrange-station facing-${s.facing}${s.movable ? ' movable' : ''}${
      s.id === selected?.id ? ' selected' : ''
    }`
    const label = `${s.name}, worked from the ${s.facing}`
    return s.movable ? (
      <button
        key={s.id}
        type="button"
        className={className}
        style={stationArea(arrange, s)}
        aria-label={`Choose ${label}`}
        title={label}
        aria-pressed={s.id === selected?.id}
        disabled={disabled}
        onClick={() => {
          setChosen(s.id)
          setPending(null)
          setMessage(null)
        }}
      >
        {shortStationName(s.name)}
      </button>
    ) : (
      <div
        key={s.id}
        className={className}
        style={stationArea(arrange, s)}
        title={label}
        aria-label={label}
      >
        <span aria-hidden="true">{shortStationName(s.name)}</span>
      </div>
    )
  })

  return (
    <div className="arrange">
      <p>
        Machines you buy stand on the open floor behind the desk and in the warehouse (dashed; tiles
        where the chosen machine fits are outlined). Pick one, then click a tile to move it there,
        or choose the side it's worked from (the thick edge). The starting machines stay by the
        supplies. North is the back wall.
      </p>
      {movable.length === 0 ? (
        <p className="arrange-empty">No machines to arrange yet: buy one in the Equipment tab.</p>
      ) : null}
      <div
        className="arrange-grid"
        role="group"
        aria-label="Equipment area"
        style={{
          // The tiles shrink to fit the panel's width (see `.arrange-grid`).
          ...({ '--arrange-columns': arrange.width } as CSSProperties),
          gridTemplateColumns: `repeat(${arrange.width}, var(--arrange-tile))`,
          gridTemplateRows: `repeat(${arrange.height}, var(--arrange-tile))`,
        }}
      >
        {cells}
        {stations}
      </div>
      {selected && (
        <div className="arrange-controls">
          <strong className="arrange-selected">{selected.name}</strong>
          <div role="group" aria-label={`Turn ${selected.name}`}>
            <span>Worked from: </span>
            {SIDES.map(([side, label]) => {
              const problem =
                side === selected.facing
                  ? null
                  : placeProblem(selected, selected.x, selected.y, side)
              return (
                <button
                  key={side}
                  type="button"
                  className="small-button"
                  aria-pressed={side === facing}
                  title={problem ?? undefined}
                  disabled={disabled}
                  onClick={() => turn(side)}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <div role="group" aria-label={`Move ${selected.name}`}>
            <span>Move: </span>
            {NUDGES.map(([arrow, side, dx, dy]) => (
              <button
                key={side}
                type="button"
                className="small-button"
                aria-label={`Move ${selected.name} ${side}`}
                disabled={disabled}
                onClick={() => facing && tryMove(selected.x + dx, selected.y + dy, facing)}
              >
                {arrow}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="arrange-message" role="status">
        {message ?? ''}
      </p>
      <p className="shop-cart-note">
        Either of you can move machines; a move clears both ready marks.
      </p>
    </div>
  )
}
