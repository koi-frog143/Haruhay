import PostMonthlyBill from '../billing/PostMonthlyBill'
import { getWorkspaceSession, refreshPaymentRecords } from '../../app/workspaceSession'
import { useState } from 'react'
import AdminLayout from './AdminLayout'
import { AdminEmpty, AdminHeading, AdminIcon, AdminMetrics, AdminStatus, AdminTable } from './AdminUI'
import { ContactResidentDialog, ResidentFilterDialog } from './AdminResidentDialogs'
import type { ResidentFilters } from './AdminResidentDialogs'
import { SettingsDialog } from '../settings/AdminSettings'
import { getResidents } from './residentsData'
import { getSettings } from '../settings/settingsData'
import { getAllMaintenanceTickets } from '../maintenance/maintenanceData'
import { getAllVisits } from '../visitors/visitorData'
import { getPropertyBilling, money, periodLabel } from '../billing/billingData'
import { useHoldingState } from '../holding/holdingData'
import { manilaInputDate, useWorkspaceData } from '../../shared/workspaceStore'
import { profileInitials } from '../resident/profileData'
import { OwnerTenancyActions } from '../resident/ResidentTenancy'

function CollectionChart({ node }: { node: string }) {
  const billing = useWorkspaceData(getPropertyBilling)
  const max = Math.max(1, ...billing.monthly.map(month => Math.abs(month.amount)))
  return <section className="admin-panel admin-chart"><h2>Collection trend</h2><p>{'Net verified payments'} · {billing.period.slice(0, 4)} · amounts in PHP</p><div className="admin-bars" role="img" aria-label={billing.monthly.map(month => `${month.label}: ${money(month.amount)}`).join(', ')}>{billing.monthly.map(month => <div className="admin-bar-column" key={month.label}><span data-negative={month.amount < 0} style={{ height: `${Math.abs(month.amount) / max * 80}%` }} title={`${month.label}: ${money(month.amount)}`} /><small>{month.label}</small></div>)}</div><span className="visually-hidden">Design reference {node}</span></section>
}
export function AdminDashboard() {
  const residents = useWorkspaceData(getResidents)
  const tickets = useWorkspaceData(getAllMaintenanceTickets)
  const visits = useWorkspaceData(getAllVisits)
  const { state: holding, loadError: holdingError } = useHoldingState()
  const billing = useWorkspaceData(getPropertyBilling)
  const [today] = useState(() => manilaInputDate().slice(0, 10))
  const urgent = tickets.find(ticket => ticket.priority === 'High' && ticket.status !== 'Resolved')
  return <AdminLayout active="Dashboard" node="18:1676"><AdminHeading eyebrow="PROPERTY OVERVIEW" title="A healthier home, at a glance" description="Manage the details that make Haruhay comfortable for everyone." />{holdingError && <p className="admin-error" role="alert">{holdingError}</p>}<AdminMetrics node="18:1676" items={[
    { value: residents.length, label: 'Total residents', icon: 'imgIconUsers1', href: '#/admin/residents' },
    { value: tickets.filter(ticket => ticket.status !== 'Resolved').length, label: 'Open maintenance tickets', icon: 'imgIconWrench1', href: '#/admin/maintenance' },
    { value: visits.filter(visit => visit.checkedIn.startsWith(today)).length, label: 'Visitor entries today', icon: 'imgIconBook1', href: '#/admin/logbook' },
    { value: money(billing.outstanding), label: 'Upcoming collections', icon: 'imgIconWallet1', href: '#/admin/billing' },
  ]} /><div className="admin-two-column"><CollectionChart node="18:1676" /><section className="admin-panel admin-attention"><h2>Requires your attention</h2><p>Updates worth reviewing today</p><a className="admin-attention-link" href={urgent ? `#/admin/maintenance/${urgent.id}` : '#/admin/maintenance'}><span style={{ background: '#fcecef' }}><AdminIcon node="18:1676" name="imgIconZap" /></span><div><strong>{urgent?.title ?? 'No urgent maintenance concerns'}</strong><small>{urgent?.location ?? 'Review all maintenance requests'}</small></div></a><a className="admin-attention-link" href="#/admin/payments/approvals"><span style={{ background: '#fff2df' }}><AdminIcon node="18:1676" name="imgIconWallet2" /></span><div><strong>{billing.pending.length} payments to review</strong><small>Pending verification</small></div></a><a className="admin-attention-link" href="#/admin/holding-station"><span><AdminIcon node="18:1676" name="imgIconBox1" /></span><div><strong>{holdingError ? '—' : holding.items.filter(item => item.status === 'Ready').length} held packages</strong><small>{holdingError || 'Awaiting resident pickup'}</small></div></a></section></div></AdminLayout>
}

export function AdminResidents() {
  const residents = useWorkspaceData(getResidents)
  const settings = useWorkspaceData(getSettings)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<ResidentFilters>({ name: '', room: '', status: '' })
  const [dialog, setDialog] = useState<'filter' | null>(null)
  const [notice, setNotice] = useState('')
  const active = residents.filter(resident => resident.status === 'Active')
  const inventory = getWorkspaceSession()?.rooms
  const occupancy = inventory
    ? Math.round(inventory.reduce((total, room) => total + room.active, 0) / Math.max(1, inventory.reduce((total, room) => total + room.capacity, 0)) * 100)
    : Math.round(new Set(active.map(resident => resident.room)).size / Math.max(1, settings.property.rooms.length) * 100)
  const visible = residents.filter(resident => `${resident.fullName} ${resident.id} ${resident.room}`.toLowerCase().includes(query.trim().toLowerCase()) && resident.fullName.toLowerCase().includes(filters.name.toLowerCase()) && (!filters.room || resident.room === filters.room) && (!filters.status || resident.status === filters.status))
  return <AdminLayout active="Residents" node="18:1809" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="COMMUNITY DIRECTORY" title="Resident management" description="Keep resident profiles and room assignments organized." action={<button className="admin-primary" onClick={() => { window.location.hash = '/admin/applications'; }}>Add resident</button>} /><AdminMetrics node="18:1809" items={[{ value: residents.length, label: 'Registered residents', icon: 'imgIconUsers1' }, { value: active.length, label: 'Active residents', icon: 'imgIconCheck', tone: 'mint' }, { value: residents.length - active.length, label: 'Ended tenancies', icon: 'imgIconClock' }, { value: `${occupancy}%`, label: 'Room occupancy', icon: 'imgIconBuilding' }]} /><div className="admin-toolbar"><label><AdminIcon node="18:1809" name="imgIconSearch1" /><input type="search" aria-label="Search residents" placeholder="Search residents by name, ID, room..." value={query} onChange={event => setQuery(event.target.value)} /></label><button className="admin-secondary" onClick={() => setDialog('filter')}>Filter</button></div>{(filters.name || filters.room || filters.status) && <p className="admin-preview-note">Filters: {[filters.name, filters.room && `Room ${filters.room}`, filters.status].filter(Boolean).join(' · ')} <button className="admin-link-button" onClick={() => setFilters({ name: '', room: '', status: '' })}>Clear filters</button></p>}<p className="admin-preview-note" role="status">{visible.length} of {residents.length} residents</p><AdminTable columns={['Resident', 'Resident ID', 'Room', 'Move-in date', 'Status']} rows={visible.map(resident => ({ key: resident.id, cells: [<a href={`#/admin/residents/${resident.id}`}>{resident.fullName}</a>, resident.id, resident.room, resident.moveIn, <AdminStatus>{resident.status === 'Inactive' ? 'Tenancy ended' : resident.status}</AdminStatus>] }))} />{dialog === 'filter' && <ResidentFilterDialog initial={filters} onClose={() => setDialog(null)} onApply={next => { setFilters(next); setDialog(null) }} />}</AdminLayout>
}

export function AdminResidentDetails({ id }: { id: string }) {
  const residents = useWorkspaceData(getResidents)
  const settings = useWorkspaceData(getSettings)
  const resident = residents.find(row => row.id === id)
  const [dialog, setDialog] = useState<'contact' | null>(null)
  const [notice, setNotice] = useState('')
  const admission = getWorkspaceSession()?.applications.find(application => application.id === id)
  if (!resident) return <AdminLayout active="Residents" node="18:1947"><AdminEmpty title="Resident not found"><a href="#/admin/residents">Return to the resident directory.</a></AdminEmpty></AdminLayout>
  return <AdminLayout active="Residents" node="18:1947" notice={notice} onDismissNotice={() => setNotice('')}>
    <AdminHeading eyebrow={`RESIDENTS / ${resident.id}`} title="Resident profile" description="View verification, contact details and room assignment."
      action={<a className="admin-secondary" href="#/admin/residents">Back to residents</a>} />
    <div className="admin-record-grid">
      <section className="admin-panel admin-record-account">
        <h2>Account profile</h2>
        <div className="admin-record-avatar"><AdminIcon node="18:1947" name="imgDecorativeCircle1" /><strong>{profileInitials(resident.fullName)}</strong></div>
        <h3>{resident.fullName}</h3><p>{resident.room}</p>
        <AdminStatus>{resident.status === 'Active' && resident.verified ? 'Active & verified' : resident.status === 'Inactive' ? 'Tenancy ended' : resident.status}</AdminStatus>
      </section>
      <section className="admin-panel admin-record-details">
        <h2>Resident record</h2>
        <dl>{[['Resident ID', resident.id], ['Email', resident.email], ['Contact', resident.mobile], ['Property', resident.property ?? settings.property.name], ['Move-in date', resident.moveIn]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
      </section>
    </div>
    {admission && <OwnerTenancyActions key={admission.tenancy_id} admission={admission} onSaved={setNotice} />}
    <section className="admin-panel admin-quick"><h2>Quick management</h2><div className="admin-actions">
      <a className="admin-secondary" href={`#/admin/logbook?resident=${resident.id}`}>View visitor history</a>
      <a className="admin-secondary" href={`#/admin/payments/approvals?resident=${resident.id}`}>View payments</a>
      <button className="admin-primary" onClick={() => setDialog('contact')}>Message resident</button>
    </div></section>

    {dialog === 'contact' && <ContactResidentDialog resident={resident} onClose={() => setDialog(null)} />}
  </AdminLayout>
}

export function AdminBilling() {
  const billing = useWorkspaceData(getPropertyBilling)
  const [settingsDialog, setSettingsDialog] = useState<'billing' | 'reports' | null>(null)
  const [posting,setPosting]=useState(false)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Billing & payments" node="18:2541" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="FINANCIAL OPERATIONS" title="Billing overview" description="Track agreed rates, posted bills and payment records." action={<div className="payment-live-actions"><button className="admin-secondary" onClick={()=>void refreshPaymentRecords().then(()=>setNotice('Billing refreshed.')).catch(()=>setNotice('Could not refresh billing.'))}>Refresh billing</button><button className="admin-primary" onClick={()=>setPosting(true)}>Post monthly bill</button></div>} />{getWorkspaceSession()?.paymentError && <p className="ux-status" data-tone="error" role="alert">{getWorkspaceSession()?.paymentError}</p>}{posting&&<PostMonthlyBill onClose={()=>setPosting(false)} onSaved={message=>{setPosting(false);setNotice(message)}}/>}<div className="admin-billing-top"><section className="admin-billing-balance"><AdminIcon node="18:2541" name="imgDecorativeCircle1" /><span>COLLECTED IN {periodLabel(billing.period).toUpperCase()}</span><strong>{money(billing.collected)}</strong><p>{'Net verified payments this month'}</p></section><AdminMetrics node="18:2541" items={[{ value: money(billing.outstanding), label: 'Outstanding', icon: 'imgIconWallet1' }, { value: billing.balances.filter(bill => bill.balance > 0).length, label: 'Pending rent', icon: 'imgIconClock' }]} /></div><div className="admin-two-column"><CollectionChart node="18:2541" /><section className="admin-panel admin-attention"><h2>Finance shortcuts</h2><a className="admin-attention-link" href="#/admin/payments/approvals"><span><AdminIcon node="18:2541" name="imgIconCard" /></span><div><strong>Review payment proofs</strong><small>{billing.pending.length} to review</small></div></a><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('billing')}><span><AdminIcon node="18:2541" name="imgIconCalendar" /></span><div><strong>Monthly billing settings</strong><small>{'Due dates, automatic posting and run history'}</small></div></button><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('reports')}><span><AdminIcon node="18:2541" name="imgIconFile" /></span><div><strong>Export collections report</strong><small>CSV spreadsheet</small></div></button></section></div><div className="admin-section-heading"><h2>Resident balances · {periodLabel(billing.period)}</h2></div><AdminTable columns={['Resident', 'Room', 'Charges', 'Approved', 'Balance']} rows={billing.balances.map(bill => ({ key: bill.resident.id, cells: [<a href={`#/admin/residents/${bill.resident.id}`}>{bill.resident.fullName}</a>, bill.resident.room, <div>{money(bill.total)}<small>Agreed monthly: {money(bill.agreedMonthly)}{bill.posted?' / Bill posted':' / No bill posted'}</small></div>, money(bill.paid), money(bill.balance)] }))} />{settingsDialog && <SettingsDialog kind={settingsDialog} onClose={() => setSettingsDialog(null)} onSaved={message => { setSettingsDialog(null); setNotice(message) }} />}</AdminLayout>
}
