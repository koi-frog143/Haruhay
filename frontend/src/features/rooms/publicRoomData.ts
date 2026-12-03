import { useEffect, useState } from 'react'
import { api, ApiError } from '../auth/registrationApi'

type PublicResult<T> = { path: string; data: T | null; error: string; unavailable: boolean }

export function usePublicRoomData<T>(path: string) {
  const [result, setResult] = useState<PublicResult<T> | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!path) return
    let active = true
    api<T>(path).then(data => {
      if (active) setResult({ path, data, error: '', unavailable: false })
    }).catch(error => {
      const unavailable = error instanceof ApiError && error.status === 404
      if (active) setResult({ path, data: null, unavailable, error: unavailable
        ? 'This listing is no longer available.' : 'We could not load this information. Please try again.' })
    })
    return () => { active = false }
  }, [path, attempt])
  const current = result?.path === path ? result : null
  return {
    data: current?.data ?? null,
    error: current?.error ?? '',
    unavailable: current?.unavailable ?? false,
    loading: Boolean(path) && !current,
    retry: () => { setResult(null); setAttempt(value => value + 1) },
  }
}

export function publicRoomHref(property = '', type = '', room = '', apply = false) {
  const params = new URLSearchParams({ browse: '1' })
  if (property) params.set('property', property)
  if (type) params.set('type', type)
  if (room) params.set('room', room)
  if (apply) params.set('apply', '1')
  return '#/register?' + params.toString()
}
