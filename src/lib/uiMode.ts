import { useCallback, useEffect, useState } from 'react'

export type UiMode = 'simple' | 'advanced'

const STORAGE_KEY = 'lemo-ui-mode'
const EVENT_NAME = 'lemo-ui-mode-change'

export function getUiMode(): UiMode {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'advanced' ? 'advanced' : 'simple'
  } catch {
    return 'simple'
  }
}

export function setUiMode(mode: UiMode) {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // localStorage may be unavailable; the in-memory event still updates the UI.
  }
  window.dispatchEvent(new CustomEvent<UiMode>(EVENT_NAME, { detail: mode }))
}

export function useUiMode(): [UiMode, (mode: UiMode) => void] {
  const [mode, setMode] = useState<UiMode>(() => getUiMode())

  useEffect(() => {
    const onChange = (event: Event) => {
      setMode((event as CustomEvent<UiMode>).detail)
    }
    window.addEventListener(EVENT_NAME, onChange)
    return () => window.removeEventListener(EVENT_NAME, onChange)
  }, [])

  const update = useCallback((next: UiMode) => {
    setMode(next)
    setUiMode(next)
  }, [])

  return [mode, update]
}
