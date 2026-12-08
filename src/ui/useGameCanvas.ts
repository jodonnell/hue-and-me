import { useCallback, useEffect, useRef, useState } from 'react'
import { mountGameView, type GameViewOptions, type RenderFrame } from '@/src/render'
import { createKeyboardTracker, type KeyboardInput } from '@/src/session'
import { useReducedMotion, useSettingsStore } from './settingsContext'

/**
 * Mounts the Pixi game view in the returned element and plugs the keyboard into `input` while
 * the component is mounted. `options` are read once per `options` object, so pass a stable one
 * (e.g. from `useState` or `useMemo`). The keyboard follows this browser's key bindings and the
 * view its reduced-motion setting and `highlightedOrder` (the selected ticket, whose customer is
 * highlighted), all as they are at each moment (no remount when they change).
 * Returns an error message if the view couldn't start, and this player's zoom (the camera shows
 * the whole store instead of following them, once the store is bigger than the screen) with a
 * toggle for the zoom key. Local only, like the rest of the camera.
 */
export function useGameCanvas(
  options: GameViewOptions,
  input: KeyboardInput,
  highlightedOrder: number | null = null
) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const settings = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const reduceRef = useRef(reduceMotion)
  useEffect(() => {
    reduceRef.current = reduceMotion
  }, [reduceMotion])
  const highlightRef = useRef(highlightedOrder)
  useEffect(() => {
    highlightRef.current = highlightedOrder
  }, [highlightedOrder])
  const [zoomedOut, setZoomedOut] = useState(false)
  const zoomRef = useRef(zoomedOut)
  useEffect(() => {
    zoomRef.current = zoomedOut
  }, [zoomedOut])
  const toggleZoom = useCallback(() => setZoomedOut((zoomed) => !zoomed), [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const keyboard = createKeyboardTracker(window, () => settings.get().bindings)
    input.plug(keyboard)
    const view = mountGameView(host, {
      ...options,
      reducedMotion: () => reduceRef.current,
      highlightedOrder: () => highlightRef.current,
      zoomedOut: () => zoomRef.current,
    })
    // `vite dev` only: browser scripts (the scripted playtest run) read the state this view
    // draws. Read-only; release builds leave it out.
    const automation = window as Window & { __hueFrame?: () => RenderFrame }
    if (import.meta.env.DEV) automation.__hueFrame = () => options.source.getFrame()
    let active = true
    view.ready.catch((reason: unknown) => {
      if (!active) return
      const detail = reason instanceof Error ? reason.message : String(reason)
      setError(`The game view could not start (${detail}). WebGL may be unavailable.`)
    })
    return () => {
      active = false
      if (import.meta.env.DEV) delete automation.__hueFrame
      view.destroy()
      keyboard.dispose()
      input.plug(null)
    }
  }, [options, input, settings])

  return { hostRef, error, zoomedOut, toggleZoom }
}
