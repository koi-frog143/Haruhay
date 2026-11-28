import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import AuthPreview from '../features/auth/AuthPreview'
import type { AuthScreen } from '../features/auth/AuthShared'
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
import { isLiveWorkspace } from './workspaceSession'

import GuestVisitorPass from '../features/visitors/GuestVisitorPass'

type Route = AuthScreen | 'guard' | 'account' | 'admin' | 'home' | 'resident-dashboard' | 'resident-logbook' | 'resident-register-visitor' | 'resident-access-history' | 'resident-community' | 'resident-maintenance' | 'resident-maintenance-new' | 'resident-maintenance-detail' | 'resident-payments' | 'resident-payment-history' | 'resident-profile' | 'resident-holding' | 'desk-holding'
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
  return <AuthPreview screen={screen} />
}
