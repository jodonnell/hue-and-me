/**
 * Simulation logging.
 *
 * The simulation never touches `console`. It logs through `log`, which forwards to a sink the
 * host plugs in from `src/session/` with `setLogSink`. The default sink does nothing.
 *
 * Logging must never change simulation results: log data is limited to primitive values (so a
 * sink can't reach into state), a sink that throws is ignored, and nothing returns from a log call.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogData = Readonly<Record<string, string | number | boolean | null>>

export type LogSink = (level: LogLevel, message: string, data?: LogData) => void

const noop: LogSink = () => {}

let sink: LogSink = noop

/** Plugs in a sink (pass `null` to go back to the no-op default). */
export function setLogSink(next: LogSink | null): void {
  sink = next ?? noop
}

function write(level: LogLevel, message: string, data?: LogData): void {
  try {
    sink(level, message, data === undefined ? undefined : { ...data })
  } catch {
    // A broken sink must not break, or change, the simulation.
  }
}

export const log = {
  debug: (message: string, data?: LogData) => write('debug', message, data),
  info: (message: string, data?: LogData) => write('info', message, data),
  warn: (message: string, data?: LogData) => write('warn', message, data),
  error: (message: string, data?: LogData) => write('error', message, data),
}
