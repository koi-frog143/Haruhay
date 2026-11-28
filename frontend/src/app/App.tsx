import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AuthField as Field, WelcomePanel } from '../features/auth/AuthShared'
import artwork from '../features/auth/auth-artwork.json'
import '../features/auth/App.css'
import BillingPayments from '../features/billing/BillingPayments'
import LandingPage from '../features/landing/LandingPage'
import CreateMaintenanceTicket from '../features/maintenance/CreateMaintenanceTicket'
import MaintenanceTicketDetails from '../features/maintenance/MaintenanceTicketDetails'
import MaintenanceTickets from '../features/maintenance/MaintenanceTickets'
import PaymentHistory from '../features/billing/PaymentHistory'
import PaymentReceipt from '../features/billing/PaymentReceipt'
import ResidentDashboard from '../features/resident/ResidentDashboard'
import VisitorLogbook from '../features/visitors/VisitorLogbook'
import ResidentProfile from '../features/resident/ResidentProfile'
import HoldingStation from '../features/holding/HoldingStation'
import RegisterVisitor from '../features/visitors/RegisterVisitor'
import AccessHistory from '../features/access/AccessHistory'
import CommunityBoard from '../features/announcements/CommunityBoard'
import AdminApp from '../features/owner/AdminApp'
import RegistrationFlow from '../features/auth/RegistrationFlow'
import PasswordRecovery from '../features/auth/PasswordRecovery'
import WorkspaceGate from './WorkspaceGate'
import type { WorkspaceKind } from './WorkspaceGate'
import { VerifySignInEmail } from '../features/resident/ResidentTenancy'
import LiveLogbook from '../features/visitors/LiveLogbook'
import LiveMaintenance from '../features/maintenance/LiveMaintenance'
import { isLiveWorkspace, setWorkspaceMode } from './workspaceSession'

import GuestVisitorPass from '../features/visitors/GuestVisitorPass'

type Screen = 'login' | 'register' | 'reset'
type Route = Screen | 'guard' | 'account' | 'admin' | 'home' | 'resident-dashboard' | 'resident-logbook' | 'resident-register-visitor' | 'resident-access-history' | 'resident-community' | 'resident-maintenance' | 'resident-maintenance-new' | 'resident-maintenance-detail' | 'resident-payments' | 'resident-payment-history' | 'resident-profile' | 'resident-holding' | 'desk-holding'
function currentScreen(): Route {
  const route = window.location.hash.replace('#', '')
  if (route === '/guard/logbook') return 'guard'
  if (route.split('?')[0] === '/login' || route === '/register') return 'account'
  if (route === '/preview/login') return 'login'
  if (route === '/preview/register') return 'register'
  if (route === '/account' || route.startsWith('/account/')) return 'account'
  if (route === '/admin' || route.startsWith('/admin/')) return 'admin'
  if (route === '/resident/holding-station') return 'resident-holding'
  if (route === '/front-desk/holding-station') return 'desk-holding'
  if (route === '/resident/profile') return 'resident-profile'
  if (route === '/resident/logbook/register') return 'resident-register-visitor'
  if (route === '/resident/logbook/access-history') return 'resident-access-history'
  if (route === '/resident/community' || route.startsWith('/resident/community/')) return 'resident-community'
  return route === '/register' ? 'register'
    : route === '/preview/forgot-password' ? 'reset'
      : route === '/login' ? 'login'
        : route === '/resident/dashboard' ? 'resident-dashboard'
          : route === '/resident/logbook' ? 'resident-logbook'
            : route === '/resident/maintenance' ? 'resident-maintenance'
              : route === '/resident/maintenance/new' ? 'resident-maintenance-new'
                : route.startsWith('/resident/maintenance/') ? 'resident-maintenance-detail'
                  : route === '/resident/payments/history' ? 'resident-payment-history'
                    : route === '/resident/payments' ? 'resident-payments'
          : 'home'
}
const copy = {
  login: { badge: 'WELCOME HOME', title: 'Welcome back', subtitle: 'Sign in to manage your stay and stay in touch.', action: 'Sign in to Haruhay' },
  register: { badge: 'JOIN OUR COMMUNITY', title: 'Create your account', subtitle: 'Just a few details and you will be right at home.', action: 'Create an account' },
  reset: { badge: 'RESET ACCESS', title: 'Forgot your password?', subtitle: "We'll email a secure reset link so you can regain access.", action: 'Send reset link' },
}

function AuthForm({ screen }: { screen: Screen }) {
  const art = artwork[screen]
  const content = copy[screen]
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = content.title + ' | Haruhay'
    if (window.location.hash) heading.current?.focus()
  }, [content.title])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setNotice('')
    setError('')
    if (screen === 'register' && !String(data.get('fullName')).trim()) {
      setError('Please enter your full name.')
      event.currentTarget.querySelector<HTMLInputElement>('#full-name')?.focus()
      return
    }
    setWorkspaceMode('sample')
    // UI preview only: never send, save, or log credentials.
    setNotice(screen === 'login'
      ? 'Login preview complete. Your form is valid; no sign-in request was sent.'
      : screen === 'register'
        ? 'Registration preview complete. Your form is valid; no account was created.'
        : 'Reset preview complete. Your email is valid; no reset email was sent.')
    const password = event.currentTarget.elements.namedItem('password')
    if (password instanceof HTMLInputElement) password.value = ''
    if (screen === 'login') window.location.hash = '/resident/dashboard'
  }

  return <section className={'form-panel ' + screen} aria-labelledby="auth-title">
    <div className="auth-content">
      <header className="auth-header">
        <span className="badge">{content.badge}</span>
        <h1 id="auth-title" ref={heading} tabIndex={-1}>{content.title}</h1>
        <p>{content.subtitle}</p>
      </header>
      <form onSubmit={submit} className="auth-form">
        {screen === 'register' && <Field id="full-name" name="fullName" label="Full name" icon={artwork.register.IconUser} placeholder="Andrea Santos" autoComplete="name" maxLength={100} />}
        <Field id="email" name="email" label="Email address" icon={art.IconMail} type="email" placeholder="you@example.com" autoComplete="email" maxLength={254} />
        {screen !== 'reset' && <Field id="password" name="password" label="Password" icon={artwork[screen].IconLock} type="password" placeholder={screen === 'register' ? 'Create a secure password' : 'Enter your password'} autoComplete={screen === 'register' ? 'new-password' : 'current-password'} minLength={screen === 'register' ? 8 : undefined} title={screen === 'register' ? 'Use at least 8 characters.' : undefined} />}
        {screen === 'register' && <div className="form-field">
          <label htmlFor="property">Dormitory / property</label>
          <div className="input-wrap">
            <img className="field-icon" src={artwork.register.IconBuilding} alt="" />
            <select id="property" name="property" defaultValue="" required>
              <option value="" disabled>Choose your boarding house</option>
              <option value="demo">Haruhay boarding house (preview)</option>
            </select>
          </div>
        </div>}
        {screen === 'login' && <a className="forgot-link" href="#/preview/forgot-password">Forgot password?</a>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" type="submit">{content.action}</button>
        <div className="form-notice" role="status" aria-live="polite">{notice}</div>
      </form>
      <nav className="auth-nav" aria-label="Account">
        <a href="#/account/login">Registration & owner approval</a>
        {screen === 'login' ? <a href="#/preview/register">New here? <strong>Create an account</strong></a>
          : screen === 'register' ? <a href="#/preview/login">Already registered? <strong>Log in</strong></a>
            : <a href="#/preview/login">Back to log in <span aria-hidden="true"> →</span></a>}
      </nav>
      {screen === 'login' && <footer className="auth-footer">
        <button type="button" className="admin-preview" onClick={() => { setWorkspaceMode('sample'); window.location.hash = '/admin/dashboard' }}>Preview administrator workspace</button>
        <p><img src={artwork.login.IconShield1} alt="" />Safe, private and made for your community.</p>
      </footer>}
    </div>
  </section>
}

export default function App() {
  const [routeHash, setRouteHash] = useState(() => window.location.hash)
  const screen = currentScreen()
  useEffect(() => {
    const onHashChange = () => setRouteHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  useEffect(() => {
    if (screen !== 'home' || !['#haruhay-way', '#features', '#community'].includes(window.location.hash)) window.scrollTo(0, 0)
  }, [screen])
  const guard = (page: ReactNode, kind: WorkspaceKind) => <WorkspaceGate key={routeHash} kind={kind}>{page}</WorkspaceGate>
  const idAfter = (prefix: string) => {
    try { return decodeURIComponent(routeHash.slice(prefix.length)) } catch { return '' }
  }
  if (routeHash.startsWith('#/resident/payments/receipt/') && isLiveWorkspace()) {
    return guard(<PaymentReceipt role="resident" id={idAfter('#/resident/payments/receipt/')} />, 'resident-billing')
  }
  if (routeHash === '#/technician/jobs' || routeHash.startsWith('#/technician/jobs/')) {
    return guard(<LiveMaintenance role="technician" id={routeHash === '#/technician/jobs' ? undefined : idAfter('#/technician/jobs/')} />, 'technician')
  }
  if (routeHash === '#/visitor-pass' || routeHash.startsWith('#/visitor-pass/')) {
    return <GuestVisitorPass key={routeHash} shareToken={routeHash.slice('#/visitor-pass/'.length)} />
  }
  if (screen === 'guard') return guard(<LiveLogbook staff />, 'guard')
  if (screen === 'admin') return guard(<AdminApp key={routeHash} />, 'admin')
  if (routeHash === '#/forgot-password') return <PasswordRecovery key={routeHash} />
  if (routeHash.split('?')[0] === '#/reset-password') return <PasswordRecovery key={routeHash}
    token={new URLSearchParams(routeHash.split('?')[1]).get('token') ?? ''} />
  if (routeHash.split('?')[0] === '#/account/verify-email-change') return <VerifySignInEmail key={routeHash} />
  if (screen === 'account') return ['/account/status', '/account/property', '/account/activate'].includes(window.location.hash.split('?')[0].slice(1)) ? guard(<RegistrationFlow key={routeHash} />, 'account') : <RegistrationFlow key={routeHash} />
  if (screen === 'resident-holding') return guard(<HoldingStation key='resident' />, 'resident')
  if (screen === 'desk-holding') return <HoldingStation key='desk' desk />
  if (screen === 'resident-profile') return guard(<ResidentProfile />, 'resident')
  if (screen === 'home') return <LandingPage />
  if (screen === 'resident-dashboard') return guard(<ResidentDashboard />, 'resident')
  if (screen === 'resident-logbook') return guard(<VisitorLogbook />, 'resident')
  if (screen === 'resident-register-visitor') return guard(<RegisterVisitor />, 'resident')
  if (screen === 'resident-access-history') return guard(<AccessHistory />, 'resident')
  if (screen === 'resident-community') return guard(<CommunityBoard announcementId={routeHash.startsWith('#/resident/community/') ? idAfter('#/resident/community/') : undefined} />, 'resident')
  if (screen === 'resident-maintenance') return guard(isLiveWorkspace() ? <LiveMaintenance role="resident" /> : <MaintenanceTickets />, 'resident')
  if (screen === 'resident-maintenance-new') return guard(isLiveWorkspace() ? <LiveMaintenance role="resident" report /> : <CreateMaintenanceTicket />, 'resident')
  if (screen === 'resident-maintenance-detail') return guard(isLiveWorkspace() ? <LiveMaintenance role="resident" id={idAfter('#/resident/maintenance/')} /> : <MaintenanceTicketDetails key={routeHash} />, 'resident')
  if (screen === 'resident-payments') return guard(<BillingPayments />, 'resident-billing')
  if (screen === 'resident-payment-history') return guard(<PaymentHistory />, 'resident-billing')
  return <main className="auth-shell">
    <WelcomePanel screen={screen} />
    <AuthForm key={screen} screen={screen} />
  </main>
}
