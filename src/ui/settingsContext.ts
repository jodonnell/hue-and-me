import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import {
  createSettingsStore,
  reducedMotionOn,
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

/**
 * Applies the display settings to the page: the UI scale as `--ui-scale` on `<html>` (the overlay
 * is sized in rem, so it all scales; the game canvas doesn't) and reduced motion as
 * `data-reduced-motion`, which turns CSS transitions off.
 */
export function useApplyDisplaySettings(store: SettingsStore): void {
  const { uiScale, reducedMotion } = useSyncExternalStore(store.subscribe, store.get)
  const reduce = reducedMotionOn(reducedMotion, useSystemReducedMotion())
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--ui-scale', String(uiScale / 100))
    root.dataset.reducedMotion = String(reduce)
  }, [uiScale, reduce])
}
