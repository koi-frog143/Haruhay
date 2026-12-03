import { useCallback, useEffect, useRef, useState } from 'react'
import { getWorkspaceSession, refreshPaymentRecords } from '../../app/workspaceSession'
import { api, ApiError } from '../auth/registrationApi'
import { refreshMaintenance } from '../maintenance/maintenanceApi'
import { useVisitorUpdates } from '../visitors/useVisitorUpdates'

export type Notice = {
  id: string
  type: 'ANNOUNCEMENT' | 'MAINTENANCE' | 'PAYMENT_APPROVED' | 'PAYMENT_DECLINED' | 'PAYMENT_REVERSED' | 'PAYMENT_REPORTED' | 'VISITOR' | 'SUPPORT' | 'HOLDING'
  targetId: string
  title: string
  context: string
  createdAt: string
  readAt: string | null
}
export type InboxRole = 'resident' | 'owner' | 'guard'
export const inboxPath = (role: InboxRole) => role === 'resident' ? '/resident/notifications' : '/logbook/notifications'

export function useLiveRecordRefresh(type: Notice['type'], onChange: () => void) {
  useEffect(() => {
    const update = (event: Event) => {
      if ((event as CustomEvent<Notice['type'][]>).detail?.includes(type)) onChange()
    }
    window.addEventListener('haruhay-live-records', update)
    return () => window.removeEventListener('haruhay-live-records', update)
  }, [type, onChange])
}

let seenAccount = ''
let seenIds: Set<string> | null = null
let lastNotices: Map<string, Notice> | null = null
function resetInbox(accountId: string) {
  seenAccount = accountId
  seenIds = null
  lastNotices = null
}
window.addEventListener('haruhay-workspace-changed', event => {
  const accountId = (event as CustomEvent<{ accountId: string | null }>).detail?.accountId || ''
  if (accountId !== seenAccount) resetInbox(accountId)
})

export function useLiveInbox(role: InboxRole, accountId: string | undefined) {
  const [items, setItems] = useState<Notice[]>()
  const [error, setError] = useState('')
  const [banner, setBanner] = useState<Notice[]>([])
  const request = useRef(0)
  const refresh = useCallback(async () => {
    if (!accountId) return
    const version = ++request.current
    try {
      const notices = await api<Notice[]>(inboxPath(role))
      if (version !== request.current || getWorkspaceSession()?.account.id !== accountId) return
      if (seenAccount !== accountId) resetInbox(accountId)
      const known = seenIds
      const newlyUnread = known ? notices.filter(notice => !notice.readAt && !known.has(notice.id)) : []
      seenIds ??= new Set()
      notices.forEach(notice => seenIds?.add(notice.id))
      const previous = lastNotices
      lastNotices = new Map(notices.map(notice => [notice.id, notice]))
      setItems(notices)
      setError('')
      if (newlyUnread.length) setBanner(newlyUnread)
      if (previous) {
        const affected = new Set<Notice['type']>()
        for (const notice of notices) {
          const original = previous.get(notice.id)
          if (!original || original.title !== notice.title || original.context !== notice.context) affected.add(notice.type)
        }
        for (const notice of previous.values()) {
          if (!lastNotices.has(notice.id)) affected.add(notice.type)
        }
        if ([...affected].some(type => type.startsWith('PAYMENT_'))) void refreshPaymentRecords().catch(() => {})
        if (affected.has('MAINTENANCE')) void refreshMaintenance()
        if (affected.size) window.dispatchEvent(new CustomEvent('haruhay-live-records', { detail: [...affected] }))
      }
    } catch (failure) {
      if (version !== request.current) return
      if (failure instanceof ApiError && [401,403].includes(failure.status)) {
        setItems([]); setBanner([])
      }
      setError(failure instanceof Error ? failure.message : 'Could not load notifications.')
    }
  }, [accountId, role])
  useEffect(() => {
    const invalidate = () => { request.current++ }
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => { invalidate(); window.clearTimeout(timer) }
  }, [refresh])
  useVisitorUpdates(Boolean(accountId), refresh, 12_000, 'all')
  async function read(id?: string) {
    await (id ? api(inboxPath(role) + '/read', { id }) : api(inboxPath(role) + '/read-all', {}))
    await refresh()
  }
  return { items, error, banner, dismiss: () => setBanner([]), refresh, read, unread: items?.filter(item => !item.readAt).length ?? 0 }
}
