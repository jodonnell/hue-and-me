import { useEffect, useRef, useState } from 'react'
import { mountGameView, type GameViewOptions } from '@/src/render'
import { createKeyboardTracker, type KeyboardInput } from '@/src/session'

/**
 * Mounts the Pixi game view in the returned element and plugs the keyboard into `input` while
 * the component is mounted. `options` are read once per `options` object, so pass a stable one
 * (e.g. from `useState` or `useMemo`). Returns an error message if the view couldn't start.
 */
export function useGameCanvas(options: GameViewOptions, input: KeyboardInput) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const keyboard = createKeyboardTracker(window)
    input.plug(keyboard)
    const view = mountGameView(host, options)
    let active = true
    view.ready.catch((reason: unknown) => {
      if (!active) return
      const detail = reason instanceof Error ? reason.message : String(reason)
      setError(`The game view could not start (${detail}). WebGL may be unavailable.`)
    })
    return () => {
      active = false
      view.destroy()
      keyboard.dispose()
      input.plug(null)
    }
  }, [options, input])

  return { hostRef, error }
}
