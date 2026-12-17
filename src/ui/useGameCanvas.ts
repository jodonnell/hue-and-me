import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GRAPHICS_STEPS, mountGameView, type GameViewOptions, type RenderFrame } from '@/src/render'
import { createKeyboardTracker, type KeyboardInput } from '@/src/session'
import { hudSpace } from './hudLayout'
import {
  improvementsFromUrl,
  posesFromUrl,
  qualityFromUrl,
  seasonFromUrl,
  weatherFromUrl,
} from './startMode'
import { useHudFrame } from './useHudFrame'
import { useReducedMotion, useScreenShake, useSettings, useSettingsStore } from './settingsContext'

/**
 * Mounts the game view in the returned element and plugs the keyboard into `input` while
 * the component is mounted. `options` are read once per `options` object, so pass a stable one
 * (e.g. from `useState` or `useMemo`). The keyboard follows this browser's key bindings and the
 * view its graphics, reduced-motion, high-contrast and screen-shake settings, the HUD's room (see
 * `hudLayout.ts`) and `highlightedOrder` (the selected ticket, whose customer is
 * highlighted), all as they are at each moment (no remount when they change).
 * Returns whether the store is still loading, an error message if the view couldn't start, and this player's zoom (the camera shows
 * the whole store instead of following them, once the store is bigger than the screen) with a
 * toggle for the zoom key. Local only, like the rest of the camera.
 */
export function useGameCanvas(
  options: GameViewOptions,
  input: KeyboardInput,
  highlightedOrder: number | null = null
) {
  const { ref: hostRef, frame } = useHudFrame<HTMLDivElement>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const settings = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const reduceRef = useRef(reduceMotion)
  useEffect(() => {
    reduceRef.current = reduceMotion
  }, [reduceMotion])
  const { highContrast, infoPanelMinimized } = useSettings()
  const contrastRef = useRef(highContrast)
  useEffect(() => {
    contrastRef.current = highContrast
  }, [highContrast])
  // The HUD's room, for the camera: worked out again only when the view, the UI scale or the
  // info panel changes (the view sees a new object, and eases to its new place).
  const space = useMemo(
    () => hudSpace(frame, frame.rem, { infoOpen: !infoPanelMinimized }),
    [frame, infoPanelMinimized]
  )
  const spaceRef = useRef(space)
  useEffect(() => {
    spaceRef.current = space
  }, [space])
  const shake = useScreenShake()
  const shakeRef = useRef(shake)
  useEffect(() => {
    shakeRef.current = shake
  }, [shake])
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
    const quality = import.meta.env.DEV ? qualityFromUrl(window.location.href) : null
    const view = mountGameView(host, {
      quality: () => quality ?? GRAPHICS_STEPS[settings.get().graphics],
      weather: import.meta.env.DEV ? weatherFromUrl(window.location.href) : null,
      season: import.meta.env.DEV ? seasonFromUrl(window.location.href) : null,
      poses: import.meta.env.DEV && posesFromUrl(window.location.href),
      improvements: import.meta.env.DEV ? improvementsFromUrl(window.location.href) : null,
      ...options,
      hud: () => spaceRef.current,
      highContrast: () => contrastRef.current,
      screenShake: () => shakeRef.current,
      reducedMotion: () => reduceRef.current,
      highlightedOrder: () => highlightRef.current,
      zoomedOut: () => zoomRef.current,
      cover: () => panelCover(host),
    })
    // `vite dev` only: browser scripts (the scripted playtest run) read the state this view
    // draws. Read-only; release builds leave it out.
    const automation = window as Window & { __hueFrame?: () => RenderFrame }
    if (import.meta.env.DEV) automation.__hueFrame = () => options.source.getFrame()
    let active = true
    const settled = () => {
      if (active) setLoading(false)
    }
    view.ready.then(settled, (reason: unknown) => {
      settled()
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
  }, [options, input, settings, hostRef])

  return { hostRef, loading, error, zoomedOut, toggleZoom }
}

/**
 * What the day panel beside the game view covers of it (canvas pixels), or `null` with none: at the
 * results the view moves the store down so the players show below it.
 */
function panelCover(
  host: HTMLElement
): { x: number; y: number; width: number; height: number } | null {
  const panel = host.parentElement?.querySelector('.day-panel')
  if (!panel) return null
  const seen = panel.getBoundingClientRect()
  const view = host.getBoundingClientRect()
  return {
    x: seen.left - view.left,
    y: seen.top - view.top,
    width: seen.width,
    height: seen.height,
  }
}
