export type MonthlyBill = {
  id: string; application_id: string; period: string; due_date: string; rent: number; fixed_charges: number
  total: number; paid: number; balance: number; bill_status: keyof typeof billStatus
  property_name: string; room_label: string
  billing_grace_days?: number; billing_grace_through?: string
  application_balance: number; application_total: number; application_paid: number
  account_balance: number; account_total: number; account_paid: number
}
import { api, ApiError } from '../features/auth/registrationApi'
import { clearVisitorRecords, loadVisitorRecords } from '../features/visitors/visitorApi'
import { refreshMaintenance } from '../features/maintenance/maintenanceApi'
import type { Account, Admission, Property, Room } from '../features/auth/registrationApi'
import { paymentPath } from '../features/billing/paymentApi'
import type { billStatus, Collections, Payment } from '../features/billing/paymentApi'

export type WorkspaceSession = {
  account: Account; applications: Admission[]; properties: Property[]; rooms: Room[]; bills: MonthlyBill[]
  payments: Payment[]; collections: Collections | null; paymentError: string
}
let session: WorkspaceSession | null = null
let sessionGeneration = 0
let billingGeneration = 0
let lastWorkspaceLoad = 0
let workspaceRequest: Promise<WorkspaceSession> | null = null
const WORKSPACE_FRESHNESS_MS = 30_000

export function getWorkspaceSession() { return session }
export function subscribeWorkspaceSession(listener: () => void) {
  window.addEventListener('haruhay-workspace-changed', listener)
  window.addEventListener('haruhay-workspace-data-updated', listener)
  return () => {
    window.removeEventListener('haruhay-workspace-changed', listener)
    window.removeEventListener('haruhay-workspace-data-updated', listener)
  }
}
export function hasActiveStay(applications: Admission[]) { return applications.some(a => a.tenancy_status === 'ACTIVE') }
export function hasEndedStay(applications: Admission[]) { return applications.some(a => a.tenancy_status === 'ENDED') }
export function hasPendingApplication(applications: Admission[]) {
  return applications.some(a => ['AWAITING_EMAIL', 'PENDING_APPROVAL', 'CORRECTIONS_REQUESTED'].includes(a.status))
}
export function workspaceStorageKey(key: string) { return 'haruhay-live-ui-v1:' + (session?.account.id || 'guest') + ':' + key }
function notifyWorkspaceChanged() {
  window.dispatchEvent(new CustomEvent('haruhay-workspace-changed', { detail: { accountId: session?.account.id ?? null } }))
}
export function ensureWorkspaceSession() {
  if (workspaceRequest) return workspaceRequest
  if (session && Date.now() - lastWorkspaceLoad < WORKSPACE_FRESHNESS_MS) return Promise.resolve(session)
  return loadWorkspaceSession()
}

export function loadWorkspaceSession(account?: Account) {
  const version = ++sessionGeneration
  const request = fetchWorkspaceSession(version, account).catch(error => {
    if (version === sessionGeneration && error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      clearWorkspaceSession()
    }
    throw error
  }).finally(() => {
    if (workspaceRequest === request) workspaceRequest = null
  })
  workspaceRequest = request
  return request
}

async function fetchWorkspaceSession(version: number, account?: Account) {
  const billingAtStart = billingGeneration
  const identity = account || await api<Account>('/account')
  const owner = identity.role === 'OWNER'
  const staff = identity.role === 'GUARD' || identity.role === 'TECHNICIAN'
  const [applications, properties, rooms] = await Promise.all([
    staff ? Promise.resolve([]) : api<Admission[]>(owner ? '/owner/admissions' : '/account/admissions'),
    owner ? api<Property[]>('/owner/properties') : Promise.resolve([]),
    owner ? api<Room[]>('/owner/rooms') : Promise.resolve([]),
  ])
  const activeStay = hasActiveStay(applications)
  const hasBilling = owner || (!staff && (activeStay || hasEndedStay(applications)))
  const role = owner ? 'owner' : 'resident'
  const [billsResult, paymentsResult, collectionsResult] = await Promise.allSettled([
    hasBilling ? api<MonthlyBill[]>('/' + role + '/bills') : Promise.resolve([]),
    hasBilling ? api<Payment[]>(paymentPath(role)) : Promise.resolve([]),
    owner ? api<Collections>('/owner/payment-collections') : Promise.resolve(null),
  ])
  const billingResults = [billsResult, paymentsResult, collectionsResult]
  for (const result of billingResults) {
    if (result.status === 'rejected' && result.reason instanceof ApiError && result.reason.status === 401) {
      throw result.reason
    }
  }
  const next: WorkspaceSession = {
    account: identity, applications, properties, rooms,
    bills: billsResult.status === 'fulfilled' ? billsResult.value : [],
    payments: paymentsResult.status === 'fulfilled' ? paymentsResult.value : [],
    collections: collectionsResult.status === 'fulfilled' ? collectionsResult.value : null,
    paymentError: billingResults.some(result => result.status === 'rejected')
      ? 'Some billing records could not be loaded. Refresh billing and try again.' : '',
  }
  if (version !== sessionGeneration) return next
  const previous = session
  const accountChanged = previous?.account.id !== identity.id || previous.account.role !== identity.role
  if (!activeStay && !owner && !staff) clearVisitorRecords()
  // A payment action can refresh the ledger while this background request is in flight.
  const updated = previous && !accountChanged && billingGeneration !== billingAtStart
    ? { ...next, bills: previous.bills, payments: previous.payments, collections: previous.collections, paymentError: previous.paymentError }
    : next
  session = updated
  lastWorkspaceLoad = Date.now()
  if (accountChanged) notifyWorkspaceChanged()
  window.dispatchEvent(new Event('haruhay-workspace-data-updated'))
  await Promise.all([
    owner || activeStay ? loadVisitorRecords().catch(() => null) : Promise.resolve(),
    owner || identity.role === 'TECHNICIAN' || activeStay ? refreshMaintenance() : Promise.resolve(),
  ])
  return updated
}
export async function refreshPaymentRecords() {
  const workspace = getWorkspaceSession()
  if (!workspace) return
  const version = sessionGeneration
  const request = ++billingGeneration
  const role = workspace.account.role === 'OWNER' ? 'owner' : 'resident'
  try {
    const [bills, payments, collections] = await Promise.all([
      api<MonthlyBill[]>('/' + role + '/bills'),
      api<Payment[]>(paymentPath(role)),
      role === 'owner' ? api<Collections>('/owner/payment-collections') : Promise.resolve(null),
    ])
    if (version === sessionGeneration && request === billingGeneration && session?.account.id === workspace.account.id) {
      session = { ...session, bills, payments, collections, paymentError: '' }
      window.dispatchEvent(new Event('haruhay-workspace-data-updated'))
    }
  } catch (error) {
    if (version === sessionGeneration && request === billingGeneration && session?.account.id === workspace.account.id) {
      session = { ...session, paymentError: 'Some billing records could not be refreshed. Try again.' }
      window.dispatchEvent(new Event('haruhay-workspace-data-updated'))
    }
    throw error
  }
}
export async function signOutWorkspace() {
  await api('/auth/logout', {})
  clearWorkspaceSession()
  window.location.hash = '/login'
  window.location.reload()
}
export function clearWorkspaceSession() {
  sessionGeneration++
  workspaceRequest = null
  lastWorkspaceLoad = 0
  clearVisitorRecords()
  session = null
  notifyWorkspaceChanged()
}
export function workspaceResident() {
  const account = session?.account
  const stay = session?.applications.find(a => a.tenancy_status === 'ACTIVE') ?? session?.applications.find(a => a.tenancy_status === 'ENDED')
  return { id: account?.id ?? '', fullName: account?.full_name || '', email: account?.email || '', mobile: account?.contact || '',
    property: stay?.property_name || '', room: stay?.room_label || '', moveIn: stay?.tenancy_started_at?.slice(0, 10) || '', status: stay?.tenancy_status === 'ACTIVE' ? 'Active' as const : 'Inactive' as const,
    verified: account?.email_verified || false, paymentReminders: true, maintenanceUpdates: true, communityAnnouncements: true }
}
export function workspaceResidents() {
  if (!session) return []
  if (session.account.role !== 'OWNER') return hasActiveStay(session.applications) || hasEndedStay(session.applications) ? [workspaceResident()] : []
  return session.applications.filter(a => a.tenancy_id).map(a => ({
    ...workspaceResident(), id: a.id, fullName: a.full_name, email: a.email, mobile: a.contact,
    property: a.property_name, room: a.room_label || '', moveIn: a.tenancy_started_at?.slice(0, 10) || '', status: a.tenancy_status === 'ACTIVE' ? 'Active' as const : 'Inactive' as const, verified: a.email_verified,
  }))
}
