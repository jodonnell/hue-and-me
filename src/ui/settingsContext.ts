import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import { hudFitRoom } from './hudLayout'
import {
  createKeyLayoutDetector,
  createSettingsStore,
  effectiveKeyLayout,
  reducedMotionOn,
  screenShakeOn,
  type BrowserKeyboard,
  type KeyLayoutDetector,
  type KeyLayoutMap,
  type Settings,
  type SettingsStore,
} from '@/src/session'

/*
 * This browser's settings for every screen: `App` provides its store; screens rendered on their
 * own (tests) get one kept in memory.
 */

export const SettingsContext = createContext<SettingsStore>(createSettingsStore(null))

export function useSettingsStore(): SettingsStore {
  return useContext(SettingsContext)
}

/** The current settings; re-renders when they change. */
export function useSettings(): Settings {
  const store = useSettingsStore()
  return useSyncExternalStore(store.subscribe, store.get)
}

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)'

function motionQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(REDUCE_QUERY)
    : null
}

function subscribeSystemMotion(listener: () => void): () => void {
  const query = motionQuery()
  query?.addEventListener('change', listener)
  return () => query?.removeEventListener('change', listener)
}

/** Whether the system asks for reduced motion (`prefers-reduced-motion`). */
export function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribeSystemMotion, () => motionQuery()?.matches ?? false)
}

/** Whether to reduce motion: the setting, or the system's preference when it follows it. */
export function useReducedMotion(): boolean {
  const { reducedMotion } = useSettings()
  return reducedMotionOn(reducedMotion, useSystemReducedMotion())
}

/** Whether the view may shake: the screen shake setting, unless motion is reduced. */
export function useScreenShake(): boolean {
  const { screenShake } = useSettings()
  return screenShakeOn(screenShake, useReducedMotion())
}

/**
 * Applies the display settings to the page: the UI scale as `--ui-scale` on `<html>` (the overlay
 * is sized in rem, so it all scales; the game canvas doesn't) with the room the HUD needs
 * (`--ui-fit-width` and `--ui-fit-height`, in rem, so a smaller window gets a smaller rem), reduced motion as
 * `data-reduced-motion`, which turns CSS transitions off, and high contrast as
 * `data-high-contrast`, which switches the overlay's colors (see `index.css`).
 */
export function useApplyDisplaySettings(store: SettingsStore): void {
  const { uiScale, reducedMotion, highContrast } = useSyncExternalStore(store.subscribe, store.get)
  const reduce = reducedMotionOn(reducedMotion, useSystemReducedMotion())
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--ui-scale', String(uiScale / 100))
    // Too small a window for the HUD at this scale gets a smaller rem (see `fittedRem`).
    const fit = hudFitRoom()
    root.style.setProperty('--ui-fit-width', String(fit.width))
    root.style.setProperty('--ui-fit-height', String(fit.height))
    root.dataset.reducedMotion = String(reduce)
    root.dataset.highContrast = String(highContrast)
  }, [uiScale, reduce, highContrast])
}

let pageDetector: KeyLayoutDetector | null = null

/** The page's layout detector, made on first use from `navigator.keyboard` and `window`. */
function pageKeyLayoutDetector(): KeyLayoutDetector {
  if (!pageDetector) {
    const keyboard =
      typeof navigator === 'undefined'
        ? null
        : (navigator as Navigator & { keyboard?: BrowserKeyboard }).keyboard
    pageDetector = createKeyLayoutDetector(keyboard, typeof window === 'undefined' ? null : window)
  }
  return pageDetector
}

/**
 * Where the keyboard layout the browser reports comes from: `null` (the default) is the page's
 * own detector; tests provide their own.
 */
export const KeyLayoutDetectorContext = createContext<KeyLayoutDetector | null>(null)

function useDetector(): KeyLayoutDetector {
  return useContext(KeyLayoutDetectorContext) ?? pageKeyLayoutDetector()
}

/** The layout the browser reports, or `null` if it can't tell; re-renders when it changes. */
export function useDetectedKeyLayout(): KeyLayoutMap | null {
  const detector = useDetector()
  return useSyncExternalStore(detector.subscribe, detector.get)
}

/**
 * The layout to label keys with: the "Keyboard layout" setting, or with Automatic what the
 * browser reports (QWERTY if it can't tell).
 */
export function useKeyLayout(): KeyLayoutMap {
  const { keyboardLayout } = useSettings()
  return effectiveKeyLayout(keyboardLayout, useDetectedKeyLayout())
}
