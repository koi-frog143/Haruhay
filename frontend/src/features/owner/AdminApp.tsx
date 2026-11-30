import RegistrationFlow from '../auth/RegistrationFlow'
import AdminLayout from './AdminLayout'
import { AdminEmpty } from './AdminUI'
import { AdminBilling, AdminDashboard, AdminResidentDetails, AdminResidents } from './AdminPages'
import LiveAnnouncements from '../announcements/LiveAnnouncements'
import AdminSettings from '../settings/AdminSettings'
import HoldingStation from '../holding/HoldingStation'
import LiveLogbook from '../visitors/LiveLogbook'
import OwnerResidentAccess from '../access/OwnerResidentAccess'
import OwnerSupportInbox from '../support/OwnerSupportInbox'
import LivePaymentApprovals from '../billing/LivePaymentApprovals'
import PaymentReceipt from '../billing/PaymentReceipt'
import LiveMaintenance from '../maintenance/LiveMaintenance'

export default function AdminApp() {
  const hash = window.location.hash.slice(1)
  const [path, query = ''] = hash.split('?')
  const residentId = new URLSearchParams(query).get('resident') ?? ''
  const recordId = (prefix: string) => { try { return decodeURIComponent(path.slice(prefix.length)) } catch { return '' } }
  if (path === '/admin/applications') return <RegistrationFlow workspace />
  if (path === '/admin/property') return <RegistrationFlow workspace />
  if (path === '/admin' || path === '/admin/' || path === '/admin/dashboard') return <AdminDashboard />
  if (path === '/admin/residents') return <AdminResidents />
  if (path.startsWith('/admin/residents/')) return <AdminResidentDetails id={recordId('/admin/residents/')} />
  if (path === '/admin/logbook') return <LiveLogbook staff residentId={residentId} requestId={new URLSearchParams(query).get('visit') ?? ''} />
  if (path === '/admin/logbook/resident-access') return <OwnerResidentAccess initialProperty={new URLSearchParams(query).get('property') ?? ''} />
  if (path === '/admin/maintenance') return <LiveMaintenance role="owner" />
  if (path.startsWith('/admin/maintenance/')) return <LiveMaintenance role="owner" id={recordId('/admin/maintenance/')} />
  if (path === '/admin/holding-station') return <HoldingStation admin />
  if (path === '/admin/billing') return <AdminBilling billId={new URLSearchParams(query).get('bill') ?? ''} />
  if (path === '/admin/payments/approvals') return <LivePaymentApprovals residentId={residentId} paymentId={new URLSearchParams(query).get('payment') ?? ''} />
  if (path.startsWith('/admin/payments/receipt/')) return <PaymentReceipt role="owner" id={recordId('/admin/payments/receipt/')} />
  if (path === '/admin/announcements') return <LiveAnnouncements />
  if (path === '/admin/support') return <OwnerSupportInbox threadId={new URLSearchParams(query).get('thread') ?? ''} />
  if (path === '/admin/settings') return <AdminSettings />
  return <AdminLayout active="Dashboard" node="18:1676"><AdminEmpty title="Admin page not found">Choose an admin section from the navigation.</AdminEmpty></AdminLayout>
}
