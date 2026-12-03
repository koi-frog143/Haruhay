import { useContext, useLayoutEffect, useState } from 'react'
import type { MouseEvent } from 'react'
import { getWorkspaceSession } from '../app/workspaceSession'
import { NavigationReadiness, RouteNavigation } from './navigationTiming'

const savedLists = new Map<string, { view: unknown; scrollTop: number }>()

window.addEventListener('haruhay-workspace-changed', () => savedLists.clear())

export function useListReturn<T>(list: string, initial: T) {
  const key = (getWorkspaceSession()?.account.id ?? '') + ':' + list
  const [saved] = useState(() => savedLists.get(key))
  const [view, setView] = useState<T>(() => saved ? saved.view as T : initial)
  const hidden = useContext(NavigationReadiness)?.hidden
  const timed = useContext(RouteNavigation) !== null

  useLayoutEffect(() => {
    if (!saved || hidden) return
    let frame = 0
    const restoreScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => window.scrollTo(0, saved.scrollTop))
    }
    if (timed) window.addEventListener('haruhay-navigation-revealed', restoreScroll, { once: true })
    if (!document.querySelector('[data-navigation-skeleton]')) restoreScroll()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('haruhay-navigation-revealed', restoreScroll)
    }
  }, [saved, hidden, timed])

  function remember(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    savedLists.set(key, { view, scrollTop: window.scrollY })
  }

  return { view, setView, remember }
}
