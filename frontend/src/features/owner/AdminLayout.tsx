import { getWorkspaceSession, signOutWorkspace } from '../../app/workspaceSession'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import NavigationRegion from '../../shared/NavigationRegion'
import ResidentDialog from '../../shared/ResidentDialog'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { getSettings } from '../settings/settingsData'
import ResidentInbox, { NotificationButton, NotificationPrompt } from '../notifications/ResidentInbox'
import { useLiveInbox } from '../notifications/useLiveInbox'
import { WebIcon } from '../../shared/WebIcon'
import type { WebIconName } from '../../shared/WebIcon'

export type AdminSection = 'Dashboard' | 'Residents' | 'Visitor logbook' | 'Maintenance' | 'Holding station' | 'Billing & payments' | 'Announcements' | 'Settings' | 'Applications' | 'Property & rooms' | 'Support'
const navigation: { label: AdminSection; title?: string; href: string; icon: WebIconName }[] = [
  { label: 'Dashboard', title: 'Overview', href: '#/admin/dashboard', icon: 'home' },
  { label: 'Applications', href: '#/admin/applications', icon: 'receipt' },
  { label: 'Residents', href: '#/admin/residents', icon: 'residents' },
  { label: 'Property & rooms', href: '#/admin/property', icon: 'property' },
  { label: 'Billing & payments', href: '#/admin/billing', icon: 'wallet' },
  { label: 'Visitor logbook', href: '#/admin/logbook', icon: 'logbook' },
  { label: 'Maintenance', href: '#/admin/maintenance', icon: 'repair' },
  { label: 'Holding station', title: 'Holding Station', href: '#/admin/holding-station', icon: 'parcel' },
  { label: 'Announcements', href: '#/admin/announcements', icon: 'announcement' },
  { label: 'Support', href: '#/admin/support', icon: 'support' },
  { label: 'Settings', href: '#/admin/settings', icon: 'settings' },
]
type Props = { active: AdminSection; node: string; children: ReactNode; notice?: string; onDismissNotice?: () => void }
export default function AdminLayout({ active, node, children, notice = '', onDismissNotice }: Props) {
  const live = useWorkspaceData(getWorkspaceSession)
  const [liveError, setLiveError] = useState('')
  const signout = async (event: React.MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); try { await signOutWorkspace() } catch { setLiveError('Unable to sign out. Please try again.') } }
  const [navOpen, setNavOpen] = useState(false)
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 980px)').matches)
  const [accountOpen, setAccountOpen] = useState(false)
  const [panel, setPanel] = useState<'notifications' | 'support' | null>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const account = useRef<HTMLButtonElement>(null)
  const settings = useWorkspaceData(getSettings)
  const inbox = useLiveInbox('owner', live?.account.id)
  useEffect(() => { document.title = `${active} | Haruhay administration` }, [active])
  useEffect(() => {
    const media = matchMedia('(max-width: 980px)')
    const update = () => {
      setNarrow(media.matches)
      if (!media.matches) setNavOpen(false)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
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
      .filter(control => control.getClientRects().length)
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
      <div className="workspace-menu-heading">
        <h2>Owner workspace</h2>
        <button className="ux-quiet" type="button" onClick={() => setNavOpen(false)}>Close</button>
      </div>
      <nav aria-label="Admin workspace">
        <p className="workspace-rail-label">Owner workspace</p>
        <ul className="ux-nav-group">
          {navigation.map(item => <li key={item.label}><a aria-current={item.label === active ? 'page' : undefined} href={item.href} onClick={() => setNavOpen(false)}><WebIcon name={item.icon} />{item.title ?? item.label}</a></li>)}
        </ul>
      </nav>
      <div className="admin-sidebar-footer">
        <button className="admin-link-button" onClick={() => { setPanel('support'); setNavOpen(false) }}><WebIcon name="support" />Property support</button>
        <a href="#/login" onClick={signout}>Sign out</a>
      </div>
    </aside>
    <section className="admin-workspace" inert={narrow && navOpen}>
      <header className="admin-topbar">
        <WorkspaceBrand className="workspace-mobile-brand" href="#/admin/dashboard" />
        <p>Owner workspace</p>
        <div className="admin-topbar-actions">
          <NotificationButton className="admin-bell" label="Admin notifications" count={inbox.unread}
            onOpen={() => { setPanel('notifications'); void inbox.refresh() }} />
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
      <div className="admin-content" id="admin-main" tabIndex={-1}>{liveError && <p role="alert">{liveError}</p>}<NavigationRegion>{children}</NavigationRegion></div>
      {notice && <div className="admin-toast ux-toast" role="status" aria-live="polite"><span className="ux-toast-message" key={notice}>{notice}</span><button aria-label="Dismiss message" onClick={onDismissNotice}>×</button></div>}
      <NotificationPrompt inbox={inbox} role="owner" onOpen={() => setPanel('notifications')} />
      {panel === 'notifications' && <ResidentInbox inbox={inbox} role="owner" onClose={() => setPanel(null)} />}
      {panel === 'support' && <ResidentDialog title="Property support" onClose={() => setPanel(null)}><div className="dialog-body">
        <p>{settings.property.name}</p><p>{settings.property.contact}</p><p>Contact your property team directly for help.</p>
        <a href="#/admin/settings" onClick={() => setPanel(null)}>Manage property contact details</a>
      </div></ResidentDialog>}
    </section>
  </main>
}
