import { useLayoutEffect, useRef, useState } from 'react'
import { rootRemPixels } from './hudLayout'

/** An element's size and the root font size (the UI scale included), in pixels. */
export interface HudFrame {
  width: number
  height: number
  rem: number
}

function sameFrame(a: HudFrame, b: HudFrame): boolean {
  return a.width === b.width && a.height === b.height && a.rem === b.rem
}

/**
 * The size of the element the returned ref is put on, and the rem in pixels, updated when either
 * changes (not read every frame): a `ResizeObserver` on the element and on a 1rem probe inside
 * it, or the window's resize event where there's no `ResizeObserver` (jsdom).
 */
export function useHudFrame<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [frame, setFrame] = useState<HudFrame>({ width: 0, height: 0, rem: rootRemPixels() })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const read = () => {
      const next = {
        width: element.clientWidth,
        height: element.clientHeight,
        rem: rootRemPixels(),
      }
      setFrame((current) => (sameFrame(current, next) ? current : next))
    }
    read()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read)
      return () => window.removeEventListener('resize', read)
    }
    // A change of UI scale resizes the probe, so the observer hears of it too.
    const probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText =
      'position:absolute;top:0;left:0;width:1rem;height:0;visibility:hidden;pointer-events:none'
    element.appendChild(probe)
    const observer = new ResizeObserver(read)
    observer.observe(element)
    observer.observe(probe)
    return () => {
      observer.disconnect()
      probe.remove()
    }
  }, [])
  return { ref, frame }
}
