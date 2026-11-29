import { getHoldingState } from '../holding/holdingData'
import { getMaintenanceTickets } from '../maintenance/maintenanceData'
import { getResidentPayments, getVisitorRequests } from './residentData'

export const residentServices = [
  { title: 'Dashboard', description: 'Home and overview', href: '#/resident/dashboard' },
  { title: 'Logbook', description: 'Visitors, requests and guest activity', href: '#/resident/logbook' },
  { title: 'Access history', description: 'Check-ins and check-outs', href: '#/resident/logbook/access-history' },
  { title: 'Register visitor', description: 'Request a guest visit', href: '#/resident/logbook/register' },
  { title: 'Maintenance', description: 'Repairs and service requests', href: '#/resident/maintenance' },
  { title: 'New maintenance request', description: 'Report an issue', href: '#/resident/maintenance/new' },
  { title: 'Holding station', description: 'Packages and collection history', href: '#/resident/holding-station' },
  { title: 'Payments', description: 'Billing, upcoming rent and payment methods', href: '#/resident/payments' },
  { title: 'Payment history', description: 'Past payments, transactions and CSV exports', href: '#/resident/payments/history' },
  { title: 'Community', description: 'Announcements and house notices', href: '#/resident/community' },
  { title: 'My profile', description: 'Account details and notification preferences', href: '#/resident/profile' },
]
export function getSearchEntries() {
  const payments = getResidentPayments()
  return [...residentServices,
    ...getMaintenanceTickets().map(ticket => ({ title: `${ticket.ticketNumber ?? ticket.id} · ${ticket.title}`, description: `${ticket.category} · ${ticket.workflowStatus ?? ticket.status} · ${ticket.description}`, href: `#/resident/maintenance/${ticket.id}` })),
    ...getHoldingState().items.map(item => ({ title: `${item.code} · ${item.description}`, description: `Package ${item.status} · Shelf ${item.slot}`, href: '#/resident/holding-station' })),
    ...getVisitorRequests().map(item => ({ title: item.fullName, description: `Visitor request · ${item.status} · ${item.purpose}`, href: '#/resident/logbook' })),
    ...payments.map(item => ({ title: item.period, description: `Payment ${item.amount} · ${item.method} · ${item.status}`, href: '#/resident/payments/history' })),
  ]
}
