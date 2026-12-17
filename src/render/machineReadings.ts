import type { ShakerRun } from './machineIcons'

/*
 * What the machines' gauges say this frame, worked out once (`machineGauges.ts`) for the parts of
 * the 3D store that show it: the shakers' dials, and the lid stations' bulbs and hammers. The same
 * objects from frame to frame, updated in place. Plain data, no PixiJS or three.js.
 */

/** A shaker's slot with a can in it. */
export interface ShakerReading {
  /** Its slot's `slotKey`. */
  key: string
  stationId: string
  slot: number
  run: ShakerRun
  /** How far along, 0..1. */
  fraction: number
  done: boolean
  /** Held while production is stopped. */
  paused: boolean
}

/** A lid station's slot with a can that has a lid on, loose or shut. */
export interface LidReading {
  /** Its slot's `slotKey`. */
  key: string
  stationId: string
  slot: number
  /** Ticks of hammering, smoothed up to a tick ahead of the game. */
  ticks: number
  /** Blows so far, out of how many. All of them once the lid is shut, until the can's taken. */
  blows: number
  of: number
  /** Milliseconds since the last blow (`Infinity` before any was seen). */
  sinceBlow: number
  /** Whether blows are coming right now. */
  hammering: boolean
}

export interface MachineReadings {
  shakers: readonly ShakerReading[]
  lids: readonly LidReading[]
}

/** The key of a machine's slot, for looking its reading up. */
export const slotKey = (stationId: string, slot: number) => `${stationId}/${slot}`
