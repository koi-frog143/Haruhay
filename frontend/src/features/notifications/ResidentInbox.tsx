import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { WebIcon } from '../../shared/WebIcon'
import { useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import { announcementLink } from '../announcements/announcementApi'
import { ticketPath } from '../maintenance/maintenanceApi'
import { receiptLink } from '../billing/paymentApi'
import type { InboxRole, Notice, useLiveInbox } from './useLiveInbox'

const dateFormat = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
})

type Inbox = ReturnType<typeof useLiveInbox>

function destination(item: Notice, role: InboxRole) {
  const id = encodeURIComponent(item.targetId)
  switch (item.type) {
    case 'ANNOUNCEMENT': return announcementLink(item.targetId)
    case 'MAINTENANCE': return ticketPath(role === 'owner' ? 'owner' : 'resident', item.targetId)
    case 'VISITOR': return '#/' + (role === 'owner' ? 'admin' : role) + '/logbook?visit=' + id
    case 'HOLDING': return '#/resident/holding-station'
    case 'SUPPORT': return role === 'owner' ? '#/admin/support?thread=' + id : '#/resident/support/' + id
    case 'PAYMENT_DECLINED': return '#/resident/payments/history?payment=' + id
    case 'PAYMENT_REPORTED': return '#/admin/payments/approvals?payment=' + id
    default: return receiptLink(item.targetId)
  }
}

export function NotificationButton({ count, onOpen, label = 'Notifications', className = '' }: {
  count: number; onOpen: () => void; label?: string; className?: string
}) {
  return <button type="button" className={`workspace-notification-button ${className}`}
    aria-label={count ? `${label} (${count} unread)` : label} title={label} aria-haspopup="dialog" onClick={onOpen}>
    <WebIcon name="bell" />
    {count > 0 && <span className="notification-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </button>
}

export function NotificationPrompt({ inbox, role, onOpen }: { inbox: Inbox; role: InboxRole; onOpen: () => void }) {
  const [first, ...other] = inbox.banner
  return first && <div className="notification-prompt ux-toast" role="status">
    <span className="notification-marker" aria-hidden="true" />
    <strong>{other.length ? inbox.banner.length + ' new updates' : first.title}</strong>
    {other.length ? <button type="button" className="admin-link-button" onClick={() => { inbox.dismiss(); onOpen() }}>Open notifications</button>
      : <a href={destination(first, role)} onClick={inbox.dismiss}>View update</a>}
    <button type="button" aria-label="Dismiss new updates" onClick={inbox.dismiss}>×</button>
  </div>
}

export default function ResidentInbox({ inbox, role, onClose }: { inbox: Inbox; role: InboxRole; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState('')
  const { items, unread, error } = inbox

  async function markRead(id?: string) {
    if (busy) return
    setBusy(true)
    setSaveError('')
    try { await inbox.read(id) }
    catch (failure) { setSaveError(failure instanceof Error ? failure.message : 'Could not update notifications.') }
    finally { setBusy(false) }
  }

  return <ResidentDialog title={role === 'owner' ? 'Admin notifications' : 'Notifications'} footerNote="" busy={busy} onClose={onClose}>
    <div className="dialog-body">
      {!items && !error && <LoadingSkeleton variant="list" label="Loading notifications" />}
      {error && <div role="alert"><p>{error}</p><button className="admin-secondary" onClick={() => void inbox.refresh()}>Try again</button></div>}
      {saveError && <p role="alert">{saveError}</p>}
      {items && !items.length && !error && <p>You’re all caught up. New updates will appear here.</p>}
      {items && items.length > 0 && <>
        <p role="status">{unread} unread</p>
        <ul className="dialog-list resident-inbox">
          {items.map(item => <li key={item.id} className={item.readAt ? '' : 'notification-unread'}>
            <a href={destination(item, role)} onClick={event => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onClose()
            }}>{item.title}</a>
            <small>{item.context}</small>
            <small><time dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))} PHT</time> · {item.readAt ? 'Read' : 'Unread'}</small>
            {!item.readAt && <button type="button" className="admin-secondary" disabled={busy}
              aria-label={`Mark as read: ${item.title}`} onClick={() => void markRead(item.id)}>Mark as read</button>}
          </li>)}
        </ul>
      </>}
    </div>
    {items && items.length > 0 && <button type="button" className="dialog-primary" disabled={busy || !unread}
      onClick={() => void markRead()}>Mark all as read</button>}
  </ResidentDialog>
}
