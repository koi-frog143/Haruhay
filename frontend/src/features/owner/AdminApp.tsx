import RegistrationFlow from '../auth/RegistrationFlow'
import AdminLayout from './AdminLayout'
import { AdminEmpty } from './AdminUI'
import { AdminAnnouncements, AdminBilling, AdminDashboard, AdminLogbook, AdminMaintenance, AdminMaintenanceDetails, AdminPayments, AdminResidentDetails, AdminResidents } from './AdminPages'
import AdminSettings from '../settings/AdminSettings'
import HoldingStation from '../holding/HoldingStation'
import LiveLogbook from '../visitors/LiveLogbook'
import OwnerResidentAccess from '../access/OwnerResidentAccess'
import OwnerSupportInbox from '../support/OwnerSupportInbox'
import LivePaymentApprovals from '../billing/LivePaymentApprovals'
import PaymentReceipt from '../billing/PaymentReceipt'
import LiveMaintenance from '../maintenance/LiveMaintenance'
import { isLiveWorkspace } from '../../app/workspaceSession'

export default function AdminApp() {
  const hash = window.location.hash.slice(1)
  const [path, query = ''] = hash.split('?')
  const residentId = new URLSearchParams(query).get('resident') ?? ''
  const recordId = (prefix: string) => { try { return decodeURIComponent(path.slice(prefix.length)) } catch { return '' } }
  if (path === '/admin/applications') return <RegistrationFlow />
  if (path === '/admin/property') return <RegistrationFlow />
  if (path === '/admin' || path === '/admin/' || path === '/admin/dashboard') return <AdminDashboard />
  if (path === '/admin/residents') return <AdminResidents />
  if (path.startsWith('/admin/residents/')) return <AdminResidentDetails id={recordId('/admin/residents/')} />
  if (path === '/admin/logbook') return isLiveWorkspace() ? <LiveLogbook staff residentId={residentId} /> : <AdminLogbook residentId={residentId} />
  if (path === '/admin/logbook/resident-access' && isLiveWorkspace()) return <OwnerResidentAccess initialProperty={new URLSearchParams(query).get('property') ?? ''} />
  if (path === '/admin/maintenance') return isLiveWorkspace() ? <LiveMaintenance role="owner" /> : <AdminMaintenance />
  if (path.startsWith('/admin/maintenance/')) return isLiveWorkspace()
    ? <LiveMaintenance role="owner" id={recordId('/admin/maintenance/')} />
    : <AdminMaintenanceDetails id={recordId('/admin/maintenance/')} />
  if (path === '/admin/holding-station') return <HoldingStation admin desk />
  if (path === '/admin/billing') return <AdminBilling />
  if (path === '/admin/payments/approvals') return isLiveWorkspace() ? <LivePaymentApprovals residentId={residentId} /> : <AdminPayments residentId={residentId} />
  if (path.startsWith('/admin/payments/receipt/') && isLiveWorkspace()) return <PaymentReceipt role="owner" id={recordId('/admin/payments/receipt/')} />
  if (path === '/admin/announcements') return <AdminAnnouncements />
  if (path === '/admin/support' && isLiveWorkspace()) return <OwnerSupportInbox />
  if (path === '/admin/settings') return <AdminSettings />
  return <AdminLayout active="Dashboard" node="18:1676"><AdminEmpty title="Admin page not found">Choose an admin section from the navigation.</AdminEmpty></AdminLayout>
}
