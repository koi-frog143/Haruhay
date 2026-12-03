import { useState } from 'react'
import type { ReactNode } from 'react'
import { getWorkspaceSession, signOutWorkspace } from '../app/workspaceSession'
import WorkspaceBrand from './WorkspaceBrand'
import NavigationRegion from './NavigationRegion'
import ResidentInbox, { NotificationPrompt, UnreadBadge } from '../features/notifications/ResidentInbox'
import { useLiveInbox } from '../features/notifications/useLiveInbox'

type Props = {
  title: string
  home: string
  section: string
  notice: string
  onNotice: (text: string) => void
  actions?: ReactNode
  children: ReactNode
}

export default function StaffWorkspace({ title, home, section, notice, onNotice, actions, children }: Props) {
  const account = getWorkspaceSession()?.account
  const inbox = useLiveInbox('guard', account?.role === 'GUARD' ? account.id : undefined)
  const [inboxOpen, setInboxOpen] = useState(false)
  const onHome = window.location.hash === home
  return <main className="staff-workspace">
    <a className="ux-skip" href="#staff-main" onClick={event => {
      event.preventDefault()
      document.getElementById('staff-main')?.focus()
    }}>Skip to content</a>
    <aside className="staff-rail">
      <WorkspaceBrand href={home} />
      <nav aria-label={title}><p>{title}</p><a href={home} aria-current={onHome ? 'page' : undefined}>{section}</a></nav>
    </aside>
    <div className="staff-body">
      <header className="staff-topbar">
        <WorkspaceBrand className="staff-mobile-brand" href={home} />
        <a href={home} className="staff-workspace-name">{title}</a>
        <div className="staff-header-actions">
          {account && <span className="staff-account-name">{account.full_name}</span>}
          {actions}
          {account?.role === 'GUARD' && <button type="button" className="admin-secondary notification-launch" aria-label={`Notifications (${inbox.unread} unread)`} onClick={() => { setInboxOpen(true); void inbox.refresh() }}>
            <img src="./assets/dashboard/icon-bell.svg" width="19" height="19" alt="" /><UnreadBadge count={inbox.unread} />
          </button>}
          <button className="admin-secondary" onClick={() => void signOutWorkspace().catch(error => onNotice(error instanceof Error ? error.message : 'Could not sign out. Please try again.'))}>Sign out</button>
        </div>
      </header>
      <div className="staff-content" id="staff-main" tabIndex={-1}>
        {notice && <div className="ux-toast" role="status">{notice}<button className="admin-link-button" onClick={() => onNotice('')}>Dismiss</button></div>}
        <NavigationRegion>{children}</NavigationRegion>
      </div>
      <NotificationPrompt inbox={inbox} role="guard" onOpen={() => setInboxOpen(true)} />
      {inboxOpen && <ResidentInbox role="guard" inbox={inbox} onClose={() => setInboxOpen(false)} />}
    </div>
  </main>
}
