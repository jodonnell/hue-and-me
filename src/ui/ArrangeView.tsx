import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { ArrangeHud, ArrangeStationHud } from '@/src/session'
import {
  tilesAlongSide,
  turnedFootprint,
  type Direction,
  type MachineMove,
  type MachineMoveOption,
} from '@/src/sim'
import { undoStep, type ArrangeRecord } from './arrangeUndo'

/*
 * The Arrange tab between days (the Warehouse spec's grid-based placement; 6.8: everything inside).
 * A top-down plan of the whole store, warehouse and expansions (north, the back wall, at the top).
 * Either player picks something up (click it, or move the cursor with the arrow keys and press
 * Enter), and a ghost of it follows the mouse or the arrow keys: green where it can be put down,
 * red where it can't, with the reason beside it and in the line under the plan. Click or Enter puts
 * it down; R turns it (Shift+R the other way); Esc puts it back; Undo (Ctrl+Z) takes back this
 * player's last move. The ghost shows where players will stand to work it. The register, front
 * counter and the rest of the desk, and the retail aisles stay put (drawn hatched).
 *
 * The sim checks every move (`moveMachine`) and says where each station may go
 * (`selectArrangeOptions`, worked out for the station picked up, again whenever the layout, the
 * cart or where players stand changes); a place it would refuse is never sent. Until a move is in
 * the layout (`ArrangeHud.waiting`: a guest's goes to the host and back) nothing else is picked up
 * or undone, so the next move is checked against the layout this one makes; one the host refuses
 * anyway (the partner got there first) says why (`ArrangeHud.refused`). Both players see the
 * layout change as it's made, here and in the store.
 */

/** A move from the arrange plan: a station to a tile, worked from a side. */
export type MoveMachineHandler = (move: MachineMove) => void

/** Where each station picked up may go (see `selectArrangeOptions` in the session). */
export type ArrangeOptionsSource = (stationId: string) => readonly MachineMoveOption[]

const TURN_RIGHT: Record<Direction, Direction> = {
  north: 'east',
  east: 'south',
  south: 'west',
  west: 'north',
}
const TURN_LEFT: Record<Direction, Direction> = {
  north: 'west',
  west: 'south',
  south: 'east',
  east: 'north',
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** What players call the sides on the plan (north is the back wall, at the top). */
const SIDE_WORDS: Record<Direction, string> = {
  north: 'the top (back wall) side',
  east: 'the right side',
  south: 'the bottom (desk) side',
  west: 'the left side',
}

interface Held {
  id: string
  facing: Direction
}

interface Tile {
  x: number
  y: number
}

/** A box on the plan, clipped to it: its grid placement. */
function gridArea(
  arrange: ArrangeHud,
  box: { x: number; y: number; width: number; height: number }
): CSSProperties {
  const left = Math.max(box.x - arrange.x, 0)
  const top = Math.max(box.y - arrange.y, 0)
  const right = Math.min(box.x - arrange.x + box.width, arrange.width)
  const bottom = Math.min(box.y - arrange.y + box.height, arrange.height)
  return {
    gridColumn: `${left + 1} / ${Math.max(right, left + 1) + 1}`,
    gridRow: `${top + 1} / ${Math.max(bottom, top + 1) + 1}`,
  }
}

/**
 * A name short enough for one small tile: its first word and its number ("Shaker 2", "Can",
 * "Express 1"); the full name is in its label, tooltip and the line under the plan.
 */
function shortName(name: string): string {
  const words = name.split(' ')
  const last = words[words.length - 1]
  return words.length > 1 && /^\d+$/.test(last) ? `${words[0]} ${last}` : words[0]
}

/** The tiniest: an initial and its number ("S2", "B"), when even the short name won't fit. */
function tinyName(name: string): string {
  const words = name.split(' ')
  const last = words[words.length - 1]
  return `${name.charAt(0)}${words.length > 1 && /^\d+$/.test(last) ? last : ''}`
}

/**
 * A station's name, as long as its box allows (the CSS picks one by the box's size); the full
 * name is in its label, tooltip and the line under the plan.
 */
function StationName({ name }: { name: string }) {
  return (
    <>
      <span className="arrange-name-long">{name}</span>
      <span className="arrange-name-short" aria-hidden="true">
        {shortName(name)}
      </span>
      <span className="arrange-name-tiny" aria-hidden="true">
        {tinyName(name)}
      </span>
    </>
  )
}

function stationAt(arrange: ArrangeHud, t: Tile): ArrangeStationHud | undefined {
  return arrange.stations.find(
    (s) => t.x >= s.x && t.x < s.x + s.width && t.y >= s.y && t.y < s.y + s.height
  )
}

function clampTile(arrange: ArrangeHud, t: Tile): Tile {
  return {
    x: Math.min(arrange.x + arrange.width - 1, Math.max(arrange.x, t.x)),
    y: Math.min(arrange.y + arrange.height - 1, Math.max(arrange.y, t.y)),
  }
}

/**
 * Where the ghost's note goes: under the ghost, or over it when it's worked from below (the
 * working spot's dots are there) or it's near the bottom of the plan.
 */
function noteStyle(
  arrange: ArrangeHud,
  ghost: { x: number; y: number; width: number; height: number; facing: Direction }
): CSSProperties {
  const left = `${((ghost.x - arrange.x + ghost.width / 2) / arrange.width) * 100}%`
  const top = ghost.y - arrange.y
  const bottom = top + ghost.height
  const above = (ghost.facing === 'south' || bottom >= arrange.height - 1) && top > 1
  return above
    ? { left, bottom: `${((arrange.height - top) / arrange.height) * 100}%` }
    : { left, top: `${(bottom / arrange.height) * 100}%` }
}

const NO_OPTIONS: readonly MachineMoveOption[] = []

/** Each list of options (the session keeps one while nothing changes) by place: `"x,y,facing"`. */
const problemMaps = new WeakMap<readonly MachineMoveOption[], Map<string, string | null>>()

function problemMap(options: readonly MachineMoveOption[]): Map<string, string | null> {
  let map = problemMaps.get(options)
  if (!map) {
    map = new Map(options.map((o) => [`${o.x},${o.y},${o.facing}`, o.problem]))
    problemMaps.set(options, map)
  }
  return map
}

export function ArrangeTab({
  arrange,
  optionsFor,
  onMove,
  history,
  onHistory,
  disabled,
}: {
  arrange: ArrangeHud
  optionsFor: ArrangeOptionsSource
  onMove: MoveMachineHandler
  /** This player's moves this step, newest last (for Undo). */
  history: readonly ArrangeRecord[]
  onHistory: (history: ArrangeRecord[]) => void
  disabled: boolean
}) {
  const [held, setHeld] = useState<Held | null>(null)
  const [cursor, setCursor] = useState<Tile | null>(null)
  // The line under the plan, when nothing is held; `refused` shows it red.
  const [note, setNote] = useState<{ text: string; refused: boolean } | null>(null)
  const setMessage = (text: string | null, refused = false) =>
    setNote(text === null ? null : { text, refused })
  // A move the sim refused (this player's, made since the tab opened) says why here.
  const [seenRefusal, setSeenRefusal] = useState(arrange.refused?.id ?? null)
  if (arrange.refused && arrange.refused.id !== seenRefusal) {
    setSeenRefusal(arrange.refused.id)
    setMessage(arrange.refused.text, true)
  }
  const station = held ? arrange.stations.find((s) => s.id === held.id) : undefined
  // Gone (it can't be: stations are never taken away between days), or the panel paused.
  const holding = station && !disabled ? { station, facing: held!.facing } : null

  // The session keeps these while the layout, cart, step and where players stand stay the same,
  // so a change to any of them (the partner's move, a machine in the cart) is checked again.
  const problems = problemMap(holding ? optionsFor(holding.station.id) : NO_OPTIONS)

  /** Where the station held would go with its top-left at `spot`, and why it can't. */
  const placing = (spot: Tile) => {
    if (!holding) return null
    const ghost = turnedFootprint(holding.station, { ...spot, facing: holding.facing })
    const unmoved =
      ghost.x === holding.station.x &&
      ghost.y === holding.station.y &&
      ghost.facing === holding.station.facing
    const known = problems.get(`${ghost.x},${ghost.y},${ghost.facing}`)
    const problem = unmoved
      ? null
      : known === undefined
        ? 'Only on the staff floor: behind the desk or in the back rooms.'
        : known
    return { ghost, unmoved, problem }
  }

  const here = holding ? placing(cursor ?? { x: holding.station.x, y: holding.station.y }) : null
  const ghost = here?.ghost ?? null
  const unmoved = here?.unmoved ?? false
  const problem = here?.problem ?? null

  /** A move of this player's is still on its way: nothing else until it's made (or refused). */
  const waitForMove = () => {
    if (!arrange.waiting) return false
    setMessage('Just a moment: your last move is still on its way.')
    return true
  }

  const pickUp = (s: ArrangeStationHud) => {
    if (disabled) return
    if (waitForMove()) return
    if (!s.movable) {
      setMessage(`${s.name} stays where it is: the front desk and the aisles don't move.`)
      return
    }
    setHeld({ id: s.id, facing: s.facing })
    setCursor({ x: s.x, y: s.y })
    setMessage(null)
  }

  const putBack = () => {
    // The cursor goes back with it, so Enter picks it up again.
    if (holding) setCursor({ x: holding.station.x, y: holding.station.y })
    setHeld(null)
    setMessage(null)
  }

  /** Puts the station held down at `spot` (the tile clicked), or where the cursor is. */
  const putDown = (spot?: Tile) => {
    const at = spot ? placing(spot) : here
    if (!holding || !at) return
    if (at.unmoved) {
      putBack()
      return
    }
    if (at.problem) {
      setMessage(`Can't put ${holding.station.name} there: ${at.problem}`, true)
      return
    }
    if (waitForMove()) return
    const from = { x: holding.station.x, y: holding.station.y, facing: holding.station.facing }
    const to = { x: at.ghost.x, y: at.ghost.y, facing: at.ghost.facing }
    onMove({ step: arrange.step, stationId: holding.station.id, ...to })
    onHistory([...history, { stationId: holding.station.id, name: holding.station.name, from, to }])
    setHeld(null)
    setMessage(null)
  }

  const turn = (way: 'right' | 'left') => {
    if (!held) return
    setHeld({ ...held, facing: (way === 'right' ? TURN_RIGHT : TURN_LEFT)[held.facing] })
  }

  const undo = () => {
    if (disabled) return
    if (history.length > 0 && waitForMove()) return
    const step = undoStep(history, arrange)
    if (step.kind === 'empty') return
    onHistory(step.rest)
    setHeld(null)
    if (step.kind === 'stale') {
      setMessage(step.note)
      return
    }
    const { record } = step
    const back = optionsFor(record.stationId).find(
      (o) => o.x === record.from.x && o.y === record.from.y && o.facing === record.from.facing
    )
    if (back?.problem) {
      setMessage(`Can't undo moving ${record.name}: ${back.problem}`, true)
      return
    }
    onMove({ step: arrange.step, stationId: record.stationId, ...record.from })
    setMessage(`Undone: ${record.name} is back where it was.`)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const key = event.key
    // Enter and Space on the panel's own buttons (Turn, Undo...) press those buttons.
    // (Only those under the plan: a station clicked on the plan takes focus too, but Enter there
    // still goes to the plan's cursor.)
    const onControl =
      event.target instanceof HTMLElement && event.target.closest('.arrange-controls') !== null
    if ((key === 'Enter' || key === ' ') && onControl) return
    const handled = () => {
      event.preventDefault()
      // The plan's keys aren't the game's (arrows walk, Esc opens the menu).
      event.stopPropagation()
    }
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'z') {
      handled()
      undo()
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (key in ARROWS) {
      handled()
      const [dx, dy] = ARROWS[key]
      const from = cursor ?? (holding ? { x: holding.station.x, y: holding.station.y } : null)
      const start = from ?? arrange.stations.find((s) => s.movable) ?? arrange
      setCursor(clampTile(arrange, from ? { x: start.x + dx, y: start.y + dy } : start))
      return
    }
    if (key === 'Enter' || key === ' ') {
      handled()
      if (holding) putDown()
      else if (cursor) {
        const s = stationAt(arrange, cursor)
        if (s) pickUp(s)
      }
      return
    }
    if (key === 'r' || key === 'R') {
      if (!holding) return
      handled()
      turn(event.shiftKey ? 'left' : 'right')
      return
    }
    if (key === 'Escape' && holding) {
      handled()
      putBack()
    }
  }

  // The thing under the cursor, when nothing is held (named in the status line).
  const pointed = !holding && cursor ? stationAt(arrange, cursor) : undefined
  const status = holding
    ? problem
      ? `Can't put ${holding.station.name} here: ${problem}`
      : unmoved
        ? `Holding ${holding.station.name}. Move it, turn it with R, or press Esc to put it back.`
        : `${holding.station.name} fits here, worked from ${SIDE_WORDS[holding.facing]}. Click or press Enter to put it down.`
    : (note?.text ??
      (pointed
        ? pointed.movable
          ? `${pointed.name}: click or press Enter to pick it up.`
          : `${pointed.name} stays where it is.`
        : 'Click anything orange to pick it up, or use the arrow keys and Enter.'))
  const refused = holding ? problem !== null : (note?.refused ?? false)

  const tiles = arrange.tiles.map((kind, i) => {
    const x = arrange.x + (i % arrange.width)
    const y = arrange.y + Math.floor(i / arrange.width)
    const fits =
      holding !== null && problems.get(`${x},${y},${holding.facing}`) === null && kind !== 'wall'
    const at = cursor !== null && !holding && cursor.x === x && cursor.y === y
    return (
      <div
        key={`${x},${y}`}
        data-tile={`${x},${y}`}
        className={`arrange-tile tile-${kind}${fits ? ' fits' : ''}${at ? ' cursor' : ''}`}
        style={{ gridColumn: x - arrange.x + 1, gridRow: y - arrange.y + 1 }}
        onPointerEnter={() => setCursor({ x, y })}
        onClick={() => {
          setCursor({ x, y })
          if (holding) putDown({ x, y })
        }}
      />
    )
  })

  const stations = arrange.stations.map((s) => {
    const lifted = holding?.station.id === s.id
    const className =
      `arrange-station facing-${s.facing}` +
      (s.movable ? ' movable' : ' fixed') +
      (lifted ? ' lifted' : '') +
      (s.worked ? '' : ' unworked')
    const label = s.movable ? `Pick up ${s.name}` : `${s.name} (stays put)`
    return (
      <button
        key={s.id}
        type="button"
        tabIndex={-1}
        className={className}
        style={gridArea(arrange, s)}
        aria-label={label}
        title={label}
        data-station={s.id}
        disabled={disabled}
        onPointerEnter={() => setCursor({ x: s.x, y: s.y })}
        onClick={() => (holding ? putDown({ x: s.x, y: s.y }) : pickUp(s))}
      >
        <StationName name={s.name} />
      </button>
    )
  })

  const ghostView =
    holding && ghost ? (
      <>
        {holding.station.worked &&
          tilesAlongSide(ghost, ghost.facing)
            // Only the dots on the plan (one past its edge would add a row to the grid).
            .filter(
              (t) =>
                t.x >= arrange.x &&
                t.y >= arrange.y &&
                t.x < arrange.x + arrange.width &&
                t.y < arrange.y + arrange.height
            )
            .map((t) => (
              <div
                key={`work-${t.x},${t.y}`}
                className={`arrange-work${problem ? ' blocked' : ''}`}
                style={gridArea(arrange, { ...t, width: 1, height: 1 })}
                aria-hidden="true"
              />
            ))}
        <div
          className={`arrange-ghost facing-${ghost.facing}${problem ? ' blocked' : ' fits'}`}
          style={gridArea(arrange, ghost)}
          data-testid="arrange-ghost"
          aria-hidden="true"
        >
          <StationName name={holding.station.name} />
        </div>
        <div
          className={`arrange-ghost-note${problem ? ' blocked' : ' fits'}`}
          style={noteStyle(arrange, ghost)}
          aria-hidden="true"
        >
          {problem ?? (unmoved ? 'Where it was' : 'Fits here')}
        </div>
      </>
    ) : null

  return (
    <div className="arrange" onKeyDown={onKeyDown}>
      <p className="arrange-help">
        Pick up anything orange (click it, or arrow keys and Enter), then put it down where it shows
        green. <kbd>R</kbd> turns it, <kbd>Esc</kbd> puts it back, <kbd>Ctrl</kbd>+<kbd>Z</kbd>{' '}
        undoes. The dots show where you stand to work it. The back wall is at the top.
      </p>
      <div className="arrange-board">
        <div
          className={`arrange-grid${holding ? ' holding' : ''}`}
          role="application"
          aria-label="Store plan"
          aria-describedby="arrange-status"
          tabIndex={disabled ? -1 : 0}
          onPointerLeave={() => !holding && setCursor(null)}
          style={{
            // The tiles shrink to fit the panel (see `.arrange-grid`).
            ...({
              '--arrange-columns': arrange.width,
              '--arrange-rows': arrange.height,
            } as CSSProperties),
            gridTemplateColumns: `repeat(${arrange.width}, var(--arrange-tile))`,
            gridTemplateRows: `repeat(${arrange.height}, var(--arrange-tile))`,
          }}
        >
          {tiles}
          {stations}
          {ghostView}
        </div>
      </div>
      <p
        id="arrange-status"
        className={`arrange-status${refused ? ' refused' : holding ? ' fits' : ''}`}
        role="status"
      >
        {status}
      </p>
      <div className="arrange-controls">
        <button
          type="button"
          className="small-button"
          disabled={disabled || !holding}
          onClick={() => turn('left')}
          aria-label="Turn left (Shift+R)"
        >
          ⟲ Turn
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || !holding}
          onClick={() => turn('right')}
          aria-label="Turn right (R)"
        >
          Turn ⟳
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || !holding}
          onClick={putBack}
        >
          Put back (Esc)
        </button>
        <button
          type="button"
          className="small-button"
          disabled={disabled || history.length === 0}
          onClick={undo}
        >
          Undo{history.length > 0 ? ` (${history.length})` : ''}
        </button>
        <span className="arrange-note">
          Either of you can move things; a move clears both ready marks.
        </span>
      </div>
    </div>
  )
}
