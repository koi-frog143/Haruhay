import { useEffect, useEffectEvent } from 'react'

type UpdateTopic = 'visitors' | 'holding' | 'tenancy' | 'all'
const listeners = new Map<() => void, UpdateTopic>()
let stream: EventSource | undefined

function notify(topic: 'ready' | Exclude<UpdateTopic, 'all'>) {
  listeners.forEach((subscription, listener) => {
    if (topic === 'ready' || subscription === 'all' || subscription === topic) listener()
  })
}

export function useVisitorUpdates(enabled: boolean, refresh: () => void, fallbackMs = 20_000, topic: UpdateTopic = 'visitors') {
  const update = useEffectEvent(refresh)
  useEffect(() => {
    if (!enabled) return
    const listener = () => update()
    const poll = () => { if (!document.hidden) update() }
    listeners.set(listener, topic)
    if (!stream && typeof EventSource !== 'undefined') {
      stream = new EventSource('/api/logbook/updates')
      stream.addEventListener('visitors', () => notify('visitors'))
      stream.addEventListener('holding', () => notify('holding'))
      stream.addEventListener('tenancy', () => notify('tenancy'))
      stream.addEventListener('ready', () => notify('ready'))
      stream.addEventListener('error', () => notify('tenancy'))
    }
    const timer = window.setInterval(poll, fallbackMs)
    document.addEventListener('visibilitychange', poll)
    window.addEventListener('online', poll)
    return () => {
      listeners.delete(listener)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
      window.removeEventListener('online', poll)
      if (!listeners.size) { stream?.close(); stream = undefined }
    }
  }, [enabled, fallbackMs, topic])
}
