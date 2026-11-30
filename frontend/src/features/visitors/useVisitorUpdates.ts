import { useEffect, useEffectEvent } from 'react'

const listeners = new Set<() => void>()
let stream: EventSource | undefined

function notify() { listeners.forEach(listener => listener()) }

export function useVisitorUpdates(enabled: boolean, refresh: () => void, fallbackMs = 20_000) {
  const update = useEffectEvent(refresh)
  useEffect(() => {
    if (!enabled) return
    const listener = () => update()
    const poll = () => { if (!document.hidden) update() }
    listeners.add(listener)
    if (!stream && typeof EventSource !== 'undefined') {
      stream = new EventSource('/api/logbook/updates')
      stream.addEventListener('visitors', notify)
      stream.addEventListener('ready', notify)
    }
    const timer = window.setInterval(poll, fallbackMs)
    document.addEventListener('visibilitychange', poll)
    return () => {
      listeners.delete(listener)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
      if (!listeners.size) { stream?.close(); stream = undefined }
    }
  }, [enabled, fallbackMs])
}
