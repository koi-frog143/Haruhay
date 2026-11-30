import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import BillingPayments from '../features/billing/BillingPayments'
import LandingPage from '../features/landing/LandingPage'
import LivePaymentHistory from '../features/billing/LivePaymentHistory'
import PaymentReceipt from '../features/billing/PaymentReceipt'
import ResidentDashboard from '../features/resident/ResidentDashboard'
import ResidentProfile from '../features/resident/ResidentProfile'
import HoldingStation from '../features/holding/HoldingStation'
import AccessHistory from '../features/access/AccessHistory'
import CommunityBoard from '../features/announcements/CommunityBoard'
import AdminApp from '../features/owner/AdminApp'
import RegistrationFlow from '../features/auth/RegistrationFlow'
import PasswordRecovery from '../features/auth/PasswordRecovery'
import PublicRoomPages from '../features/rooms/PublicRoomPages'
import WorkspaceGate from './WorkspaceGate'
import type { WorkspaceKind } from './WorkspaceGate'
import { VerifySignInEmail } from '../features/resident/ResidentTenancy'
import LiveLogbook from '../features/visitors/LiveLogbook'
import LiveMaintenance from '../features/maintenance/LiveMaintenance'

import GuestVisitorPass from '../features/visitors/GuestVisitorPass'
import { ResidentSupportPage } from '../features/support/LiveResidentSupport'

type Route = 'guard' | 'account' | 'admin' | 'home' | 'resident-dashboard' | 'resident-logbook' | 'resident-register-visitor' | 'resident-access-history' | 'resident-community' | 'resident-maintenance' | 'resident-maintenance-new' | 'resident-maintenance-detail' | 'resident-payments' | 'resident-payment-history' | 'resident-profile' | 'resident-holding' | 'desk-holding' | 'resident-support'
const retiredAuthRoutes = new Map([
  ['#/preview/login', '#/login'],
  ['#/preview/register', '#/register'],
  ['#/preview/forgot-password', '#/forgot-password'],
])
function currentScreen(): Route {
  const route = window.location.hash.replace('#', '')
  const path = route.split('?')[0]
  if (path === '/guard/logbook') return 'guard'
  if (['/login', '/register'].includes(route.split('?')[0])) return 'account'
  if (route === '/account' || route.startsWith('/account/')) return 'account'
  if (route === '/admin' || route.startsWith('/admin/')) return 'admin'
  if (route === '/resident/holding-station') return 'resident-holding'
  if (route === '/front-desk/holding-station') return 'desk-holding'
  if (route === '/resident/profile') return 'resident-profile'
  if (route === '/resident/logbook/register') return 'resident-register-visitor'
  if (route === '/resident/logbook/access-history') return 'resident-access-history'
  if (route === '/resident/community' || route.startsWith('/resident/community/')) return 'resident-community'
  if (route === '/resident/dashboard') return 'resident-dashboard'
  if (path === '/resident/logbook') return 'resident-logbook'
  if (route.startsWith('/resident/support/')) return 'resident-support'
  if (route === '/resident/maintenance') return 'resident-maintenance'
  if (route === '/resident/maintenance/new') return 'resident-maintenance-new'
  if (route.startsWith('/resident/maintenance/')) return 'resident-maintenance-detail'
  if (path === '/resident/payments/history') return 'resident-payment-history'
  if (route === '/resident/payments') return 'resident-payments'
  return 'home'
}
export default function App() {
  const [routeHash, setRouteHash] = useState(() => window.location.hash)
  const screen = currentScreen()
  const query = new URLSearchParams(routeHash.split('?')[1])
  const redirect = retiredAuthRoutes.get(routeHash)
  useEffect(() => {
    const onHashChange = () => setRouteHash(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  useEffect(() => {
    if (redirect) window.location.replace(redirect)
  }, [redirect])
  useEffect(() => {
    if (screen !== 'home' || !['#haruhay-way', '#features', '#community'].includes(window.location.hash)) window.scrollTo(0, 0)
  }, [screen])
  const guard = (page: ReactNode, kind: WorkspaceKind) => <WorkspaceGate key={routeHash} kind={kind} route={routeHash}>{page}</WorkspaceGate>
  const idAfter = (prefix: string) => {
    try { return decodeURIComponent(routeHash.slice(prefix.length)) } catch { return '' }
  }
  if (redirect) return null
  if (routeHash.startsWith('#/resident/payments/receipt/')) {
    return guard(<PaymentReceipt role="resident" id={idAfter('#/resident/payments/receipt/')} />, 'resident-billing')
  }
  if (routeHash === '#/technician/jobs' || routeHash.startsWith('#/technician/jobs/')) {
    return guard(<LiveMaintenance role="technician" id={routeHash === '#/technician/jobs' ? undefined : idAfter('#/technician/jobs/')} />, 'technician')
  }
  if (routeHash === '#/visitor-pass' || routeHash.startsWith('#/visitor-pass/')) {
    return <GuestVisitorPass key={routeHash} shareToken={routeHash.slice('#/visitor-pass/'.length)} />
  }
  if (screen === 'guard') return guard(<LiveLogbook staff requestId={query.get('visit') ?? ''} />, 'guard')
  if (screen === 'admin') return guard(<AdminApp key={routeHash} />, 'admin')
  if (routeHash === '#/forgot-password') return <PasswordRecovery key={routeHash} />
  if (routeHash.split('?')[0] === '#/reset-password') return <PasswordRecovery key={routeHash}
    token={new URLSearchParams(routeHash.split('?')[1]).get('token') ?? ''} />
  if (routeHash.split('?')[0] === '#/account/verify-email-change') return <VerifySignInEmail key={routeHash} />
  if (['#/register', '#/account/register'].includes(routeHash.split('?')[0]) && query.get('browse') === '1'
    && (query.get('apply') !== '1' || !query.get('room'))) return <PublicRoomPages key={routeHash} query={query} />
  if (screen === 'account') return ['#/account/status', '#/account/property', '#/account/activate'].includes(routeHash.split('?')[0])
    ? guard(<RegistrationFlow workspace key={routeHash} />, 'account')
    : <RegistrationFlow key={routeHash} />
  if (screen === 'resident-holding') return guard(<HoldingStation key='resident' />, 'resident')
  if (screen === 'desk-holding') return guard(<HoldingStation key='desk' admin />, 'admin')
  if (screen === 'resident-profile') return guard(<ResidentProfile />, 'resident')
  if (screen === 'resident-dashboard') return guard(<ResidentDashboard />, 'resident')
  if (screen === 'resident-logbook') return guard(<LiveLogbook requestId={query.get('visit') ?? ''} />, 'resident')
  if (screen === 'resident-support') return guard(<ResidentSupportPage id={idAfter('#/resident/support/')} />, 'resident')
  if (screen === 'resident-register-visitor') return guard(<LiveLogbook register />, 'resident')
  if (screen === 'resident-access-history') return guard(<AccessHistory />, 'resident')
  if (screen === 'resident-community') return guard(<CommunityBoard announcementId={routeHash.startsWith('#/resident/community/') ? idAfter('#/resident/community/') : undefined} />, 'resident')
  if (screen === 'resident-maintenance') return guard(<LiveMaintenance role="resident" />, 'resident')
  if (screen === 'resident-maintenance-new') return guard(<LiveMaintenance role="resident" report />, 'resident')
  if (screen === 'resident-maintenance-detail') return guard(<LiveMaintenance role="resident" id={idAfter('#/resident/maintenance/')} />, 'resident')
  if (screen === 'resident-payments') return guard(<BillingPayments />, 'resident-billing')
  if (screen === 'resident-payment-history') return guard(<LivePaymentHistory paymentId={query.get('payment') ?? ''} />, 'resident-billing')
  return <LandingPage />
}
