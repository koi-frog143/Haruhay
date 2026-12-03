import { useLayoutEffect, useState } from 'react'
import type { MouseEvent } from 'react'
import { getWorkspaceSession } from '../app/workspaceSession'

const savedLists = new Map<string, { view: unknown; scrollTop: number }>()

window.addEventListener('haruhay-workspace-changed', () => savedLists.clear())

export function useListReturn<T>(list: string, initial: T) {
  const key = (getWorkspaceSession()?.account.id ?? '') + ':' + list
  const [saved] = useState(() => savedLists.get(key))
  const [view, setView] = useState<T>(() => saved ? saved.view as T : initial)

  useLayoutEffect(() => {
    if (!saved) return
    const frame = requestAnimationFrame(() => window.scrollTo(0, saved.scrollTop))
    return () => cancelAnimationFrame(frame)
  }, [saved])

  function remember(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    savedLists.set(key, { view, scrollTop: window.scrollY })
  }

  return { view, setView, remember }
}
