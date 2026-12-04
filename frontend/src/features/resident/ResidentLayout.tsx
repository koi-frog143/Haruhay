import { getWorkspaceSession, hasActiveStay, signOutWorkspace, workspaceHome } from '../../app/workspaceSession'
import { useEffect, useRef, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import NavigationRegion from '../../shared/NavigationRegion'
import './ResidentDashboard.css'
import { getResidentProfile, residentPhotoUrl } from './profileData'
import LiveResidentSupport from '../support/LiveResidentSupport'
import ResidentInbox, { NotificationButton, NotificationPrompt } from '../notifications/ResidentInbox'
import { useLiveInbox } from '../notifications/useLiveInbox'
import ResidentAvatar from './ResidentAvatar'
import { useWorkspaceData } from '../../shared/workspaceStore'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import { WebIcon } from '../../shared/WebIcon'
import type { WebIconName } from '../../shared/WebIcon'

export type ResidentSection = 'Dashboard' | 'Logbook' | 'Maintenance' | 'Holding station' | 'Payments' | 'Community' | 'My profile' | 'Application status'

const navigation: Array<{ label: ResidentSection; title?: string; icon: WebIconName; href: string }> = [
  { label: 'Dashboard', title: 'Home', icon: 'home', href: '#/resident/dashboard' },
  { label: 'Logbook', title: 'Visitors', icon: 'logbook', href: '#/resident/logbook' },
  { label: 'Maintenance', title: 'Repairs', icon: 'repair', href: '#/resident/maintenance' },
  { label: 'Holding station', title: 'Holding Station', icon: 'parcel', href: '#/resident/holding-station' },
  { label: 'Payments', title: 'Billing', icon: 'wallet', href: '#/resident/payments' },
  { label: 'Community', icon: 'community', href: '#/resident/community' },
  { label: 'My profile', icon: 'profile', href: '#/resident/profile' },
]

type OpenPanel = 'account' | null

type ResidentLayoutProps = {
  activeSection: ResidentSection
  breadcrumb: string
  notice: string
  onNotice: (message: string) => void
  onDismissNotice: () => void
  children: ReactNode
}

export default function ResidentLayout({ activeSection, breadcrumb, notice, onNotice, onDismissNotice, children }: ResidentLayoutProps) {
  const live = getWorkspaceSession()
  const limited = Boolean(live && !hasActiveStay(live.applications))
  const home = live ? workspaceHome(live) : '#/resident/dashboard'
  const stay = live?.applications.find(application => application.tenancy_status === 'ACTIVE')
  async function signout(event: MouseEvent<HTMLAnchorElement>) {
    if (!live) return
    event.preventDefault()
    try { await signOutWorkspace() }
    catch (error) { onNotice(error instanceof Error ? error.message : 'Could not sign out. Please try again.') }
  }
  const profile = useWorkspaceData(getResidentProfile)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 980px)').matches)
  const sidebar = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null)
  const [tool, setTool] = useState<'support' | 'notifications' | null>(null)
  const inbox = useLiveInbox('resident', limited ? undefined : live?.account.id)
  const unread = inbox.unread
  const refreshInbox = inbox.refresh
  useEffect(() => {
    const preferencesUpdated = () => void refreshInbox()
    window.addEventListener('haruhay-notification-preferences-updated', preferencesUpdated)
    return () => window.removeEventListener('haruhay-notification-preferences-updated', preferencesUpdated)
  }, [refreshInbox])
  useEffect(() => {
    const media = window.matchMedia('(max-width: 980px)')
    const update = () => {
      setNarrow(media.matches)
      if (!media.matches) setNavigationOpen(false)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (!navigationOpen || !narrow) return
    const previousOverflow = document.body.style.overflow
    const returnFocus = menuButton.current
    document.body.style.overflow = 'hidden'
    const links = () => Array.from(sidebar.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])
      .filter(control => control.getClientRects().length)
    links()[0]?.focus()
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focusable = links()
      const first = focusable[0]
      const last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', trap)
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', trap); returnFocus?.focus() }
  }, [navigationOpen, narrow])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavigationOpen(false)
        setOpenPanel(null)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [])

  return <main className="resident-dashboard">
    <a className="ux-skip" href="#resident-main" onClick={event => { event.preventDefault(); document.getElementById('resident-main')?.focus() }}>Skip to content</a>
    <button
      className={'resident-sidebar-backdrop ' + (navigationOpen ? 'is-open' : '')}
      type="button"
      aria-label="Close navigation"
      tabIndex={-1}
      aria-hidden={!navigationOpen}
      onClick={() => setNavigationOpen(false)}
    />

    <aside ref={sidebar} inert={narrow && !navigationOpen} id="resident-navigation" className={'resident-sidebar ' + (navigationOpen ? 'is-open' : '')} aria-label="Resident portal navigation">
      <WorkspaceBrand className="resident-brand" href={home} />
      <div className="workspace-menu-heading">
        <h2>Resident portal</h2>
        <button className="ux-quiet" type="button" onClick={() => setNavigationOpen(false)}>Close</button>
      </div>

      <nav className="resident-nav" aria-label="Resident portal">
        <p>Resident portal</p>
        {!limited && navigation.map(item => <a href={item.href} key={item.label}
          aria-current={item.label === activeSection ? 'page' : undefined} onClick={() => setNavigationOpen(false)}>
          <WebIcon name={item.icon} /><span>{item.title ?? item.label}</span>
        </a>)}
      </nav>

      <div className="resident-sidebar-footer">
        {!limited && <button className="admin-link-button resident-support-link" type="button" onClick={() => { setTool('support'); setNavigationOpen(false) }}><WebIcon name="support" />Support</button>}
        <a className="resident-signout" href="#/login" onClick={signout}>Sign out</a>
      </div>
    </aside>

    <section className="resident-workspace" inert={narrow && navigationOpen}>
      <header className="resident-topbar">
        <WorkspaceBrand className="workspace-mobile-brand" href={home} />
        <p className="resident-breadcrumb">My home / {breadcrumb}</p>

        <div className="resident-topbar-actions">
          {!limited && <>
            <div className="resident-popover-anchor">
              <NotificationButton className="resident-icon-button resident-inbox-launch" count={unread}
                onOpen={() => { setOpenPanel(null); setTool('notifications'); void inbox.refresh() }} />
            </div>
            <button className="admin-secondary resident-header-support" type="button" onClick={() => setTool('support')}>Support</button>
            {stay && <span className="workspace-property">{stay.property_name}</span>}
          </>}

          <div className="resident-popover-anchor">
            <button
              className="resident-account"
              type="button"
              aria-label="Open account menu"
              aria-expanded={openPanel === 'account'}
              onClick={() => setOpenPanel(openPanel === 'account' ? null : 'account')}
            >
              <ResidentAvatar name={profile.nickname || profile.fullName} source={!limited ? residentPhotoUrl(profile.photoVersion) : ''} />
              <strong>{profile.nickname || profile.fullName.trim().split(/\s+/u)[0]}</strong>
            </button>
            {openPanel === 'account' && <div className="resident-popover resident-account-menu">
              {!limited && <a href="#/resident/profile" onClick={() => setOpenPanel(null)}>My profile</a>}
              <a href="#/login" onClick={signout}>Sign out</a>
            </div>}
          </div>
          <button ref={menuButton} className="resident-menu-button" type="button" aria-label="Open resident navigation"
            aria-controls="resident-navigation" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)}>Menu</button>
        </div>
      </header>

      <div className="ux-workspace-content" id="resident-main" tabIndex={-1}><NavigationRegion className="navigation-resident">{children}</NavigationRegion></div>
      {!limited && <NotificationPrompt inbox={inbox} role="resident" onOpen={() => setTool('notifications')} />}
      {!limited && tool && (tool === 'notifications'
        ? <ResidentInbox inbox={inbox} role="resident" onClose={() => setTool(null)} />
        : <LiveResidentSupport onClose={() => setTool(null)} />)}

      <div className={'resident-status ux-toast ' + (notice ? 'is-visible' : '')} role="status" aria-live="polite">
        {notice && <span className="ux-toast-message" key={notice}>{notice}</span>}
        {notice && <button type="button" aria-label="Dismiss message" onClick={onDismissNotice}>×</button>}
      </div>
    </section>
  </main>
}
