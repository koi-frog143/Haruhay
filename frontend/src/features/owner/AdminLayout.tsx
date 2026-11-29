import { getWorkspaceSession, signOutWorkspace } from '../../app/workspaceSession'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AdminIcon } from './AdminUI'
import ResidentDialog from '../../shared/ResidentDialog'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import MaintenanceNotifications from '../maintenance/MaintenanceNotifications'
import { maintenanceSnapshot } from '../maintenance/maintenanceApi'
import { getResidents } from './residentsData'
import { getAllMaintenanceTickets } from '../maintenance/maintenanceData'
import { getPropertyBilling } from '../billing/billingData'
import { getVisitorRequests } from '../visitors/visitorData'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { getSettings } from '../settings/settingsData'

export type AdminSection = 'Dashboard' | 'Residents' | 'Visitor logbook' | 'Maintenance' | 'Holding station' | 'Billing & payments' | 'Announcements' | 'Settings' | 'Applications' | 'Property & rooms' | 'Support'
const navigation: { label: AdminSection; title?: string; href: string }[] = [
  { label: 'Dashboard', title: 'Overview', href: '#/admin/dashboard' },
  { label: 'Applications', href: '#/admin/applications' },
  { label: 'Residents', href: '#/admin/residents' },
  { label: 'Property & rooms', href: '#/admin/property' },
  { label: 'Billing & payments', href: '#/admin/billing' },
  { label: 'Visitor logbook', href: '#/admin/logbook' },
  { label: 'Maintenance', href: '#/admin/maintenance' },
  { label: 'Holding station', title: 'Holding Station', href: '#/admin/holding-station' },
  { label: 'Announcements', href: '#/admin/announcements' },
  { label: 'Support', href: '#/admin/support' },
  { label: 'Settings', href: '#/admin/settings' },
]
type Props = { active: AdminSection; node: string; children: ReactNode; notice?: string; onDismissNotice?: () => void }
export default function AdminLayout({ active, node, children, notice = '', onDismissNotice }: Props) {
  const live = useWorkspaceData(getWorkspaceSession)
  const [liveError, setLiveError] = useState('')
  const signout = async (event: React.MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); try { await signOutWorkspace() } catch { setLiveError('Unable to sign out. Please try again.') } }
  const [navOpen, setNavOpen] = useState(false)
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 980px)').matches)
  const [accountOpen, setAccountOpen] = useState(false)
  const [panel, setPanel] = useState<'search' | 'notifications' | 'support' | null>(null)
  const [query, setQuery] = useState('')
  const menu = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const account = useRef<HTMLButtonElement>(null)
  const residents = useWorkspaceData(getResidents)
  const tickets = useWorkspaceData(getAllMaintenanceTickets)
  const billing = useWorkspaceData(getPropertyBilling)
  const requests = useWorkspaceData(getVisitorRequests)
  const settings = useWorkspaceData(getSettings)
  const maintenanceUnread = useWorkspaceData(maintenanceSnapshot).notices.filter(notice => !notice.read_at).length
  useEffect(() => { document.title = `${active} | Haruhay administration` }, [active])
  const attention = [
    ...tickets.filter(ticket => ticket.priority === 'High' && ticket.status !== 'Resolved').map(ticket => ({ title: ticket.title, detail: (ticket.workflowPriority ?? 'High') + ' priority Â· ' + ticket.location, href: `#/admin/maintenance/${ticket.id}` })),
    { title: `${billing.pending.length} payments to review`, detail: 'Open the payment review queue', href: '#/admin/payments/approvals' },
    { title: `${requests.filter(request => request.status === 'Pending review').length} pending visitor requests`, detail: 'Open the visitor logbook to review', href: '#/admin/logbook' },
  ]
  const entries = [
    ...navigation.map(item => ({ title: item.title ?? item.label, detail: 'Owner workspace', href: item.href })),
    ...residents.map(resident => ({ title: resident.fullName, detail: `${resident.id} Â· Room ${resident.room}`, href: `#/admin/residents/${resident.id}` })),
    ...tickets.map(ticket => ({ title: ticket.title, detail: `${ticket.ticketNumber ?? ticket.id} Â· ${ticket.workflowStatus ?? ticket.status}`, href: `#/admin/maintenance/${ticket.id}` })),
  ]
  const results = query.trim() ? entries.filter(item => query.toLowerCase().trim().split(/\s+/u).every(term => `${item.title} ${item.detail}`.toLowerCase().includes(term))) : []
  useEffect(() => { const media = matchMedia('(max-width: 980px)'); const update = () => setNarrow(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update) }, [])
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setNavOpen(false); setAccountOpen(false); if (document.activeElement?.closest('.admin-account-menu')) account.current?.focus() } }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  useEffect(() => {
    if (!navOpen || !narrow) return
    const previous = document.body.style.overflow
    const trigger = menu.current
    document.body.style.overflow = 'hidden'
    const links = () => Array.from(sidebar.current?.querySelectorAll<HTMLElement>('a[href], button') ?? [])
    links()[0]?.focus()
    const trap = (event: KeyboardEvent) => { if (event.key !== 'Tab') return; const controls = links(); if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus() } else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus() } }
    window.addEventListener('keydown', trap)
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', trap); trigger?.focus() }
  }, [navOpen, narrow])
  return <main className="admin-shell" data-design-node={node}>
    <a className="ux-skip" href="#admin-main" onClick={event => { event.preventDefault(); document.getElementById('admin-main')?.focus() }}>Skip to content</a>
    <button className={'admin-backdrop ' + (navOpen ? 'is-open' : '')} tabIndex={-1} aria-hidden={!navOpen} aria-label="Close admin navigation" onClick={() => setNavOpen(false)} />
    <aside ref={sidebar} id="admin-navigation" className={'admin-sidebar ' + (navOpen ? 'is-open' : '')} inert={narrow && !navOpen} aria-label="Administrator navigation">
      <WorkspaceBrand className="admin-brand" href="#/admin/dashboard" />
      <nav aria-label="Admin workspace">
        <p className="workspace-rail-label">Owner workspace</p>
        <ul className="ux-nav-group">
          {navigation.map(item => <li key={item.label}><a className={item.label === active ? 'active' : ''} aria-current={item.label === active ? 'page' : undefined} href={item.href} onClick={() => setNavOpen(false)}>{item.title ?? item.label}</a></li>)}
        </ul>
      </nav>
      <div className="admin-sidebar-footer">
        <button className="admin-link-button" onClick={() => { setPanel('support'); setNavOpen(false) }}>Property support</button>
        <a href="#/login" onClick={signout}>Sign out</a>
      </div>
    </aside>
    <section className="admin-workspace" inert={narrow && navOpen}>
      <header className="admin-topbar">
        <WorkspaceBrand className="workspace-mobile-brand" href="#/admin/dashboard" />
        <p>Owner workspace</p>
        <div className="admin-topbar-actions">
          <form className="admin-search" role="search" onSubmit={event => { event.preventDefault(); setPanel('search') }}>
            <AdminIcon name="imgIconSearch" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search Haruhay" aria-label="Search administrator records" />
          </form>
          <button type="button" className="admin-mobile-search" aria-label="Search administrator records" onClick={() => setPanel('search')}><AdminIcon name="imgIconSearch" /></button>
          <button type="button" className="admin-bell" aria-label={maintenanceUnread ? `Admin notifications (${maintenanceUnread} unread)` : 'Admin notifications'} onClick={() => setPanel('notifications')}>
            <AdminIcon name="imgIconBell" />{maintenanceUnread > 0 && <AdminIcon name="imgDecorativeCircle" className="admin-notification-dot" />}
          </button>
          <span className="workspace-property">{(live?.properties.length ?? 0) > 1 ? 'All properties' : settings.property.name}</span>
          <div className="admin-account-anchor">
            <button type="button" className="admin-account" ref={account} aria-expanded={accountOpen} aria-label="Open administrator account menu" onClick={() => setAccountOpen(!accountOpen)}>
              <span>{live?.account.full_name.trim().split(/\s+/u).map(n => n[0]).slice(0, 2).join('')}</span>
            </button>
            {accountOpen && <nav className="admin-account-menu"><a href="#/admin/settings" onClick={() => setAccountOpen(false)}>Settings & permissions</a><a href="#/login" onClick={signout}>Sign out</a></nav>}
          </div>
          <button type="button" className="admin-menu-button" ref={menu} aria-label="Open admin navigation" aria-expanded={navOpen} aria-controls="admin-navigation" onClick={() => setNavOpen(true)}>Menu</button>
        </div>
      </header>
      <div className="admin-content" id="admin-main" tabIndex={-1}>{liveError && <p role="alert">{liveError}</p>}{children}</div>
      {notice && <div className="admin-toast ux-toast" role="status" aria-live="polite">{notice}<button aria-label="Dismiss message" onClick={onDismissNotice}>Ã—</button></div>}
      {panel && <ResidentDialog title={panel === 'search' ? 'Search Haruhay' : panel === 'notifications' ? 'Admin notifications' : 'Property support'} onClose={() => setPanel(null)}><div className="dialog-body">{panel === 'search' ? <><label>Search pages, residents and tickets<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label><p role="status">{query.trim() ? `${results.length} results` : 'Enter a search term.'}</p><ul className="dialog-list">{results.map((item, index) => <li key={index}><a href={item.href} onClick={() => setPanel(null)}>{item.title}</a><small>{item.detail}</small></li>)}</ul></> : panel === 'notifications' ? <><MaintenanceNotifications role="owner" onNavigate={() => setPanel(null)} /><ul className="dialog-list">{attention.map(item => <li key={item.href}><a href={item.href} onClick={() => setPanel(null)}>{item.title}</a><small>{item.detail}</small></li>)}</ul></> : <><p>{settings.property.name}</p><p>{settings.property.contact}</p><p>Contact your property team directly for help.</p><a href="#/admin/settings" onClick={() => setPanel(null)}>Manage property contact details</a></>}</div></ResidentDialog>}
    </section>
  </main>
}
