import PostMonthlyBill from '../billing/PostMonthlyBill'
import { getWorkspaceSession, isLiveWorkspace, refreshPaymentRecords } from '../../app/workspaceSession'
import { useState } from 'react'
import AdminLayout from './AdminLayout'
import { AdminEmpty, AdminHeading, AdminIcon, AdminMetrics, AdminStatus, AdminTable } from './AdminUI'
import { ContactResidentDialog, ResidentEditor, ResidentFilterDialog } from './AdminResidentDialogs'
import type { ResidentFilters } from './AdminResidentDialogs'
import { AnnouncementEditor, RegisterVisitDialog, ReviewPaymentDialog } from './AdminOperationsDialogs'
import LiveAnnouncements from '../announcements/LiveAnnouncements'
import { SettingsDialog } from '../settings/AdminSettings'
import { getResidents, getResident } from './residentsData'
import { getSettings } from '../settings/settingsData'
import { getAllMaintenanceTickets, getMaintenanceComments, saveTicketComment, updateMaintenanceTicket } from '../maintenance/maintenanceData'
import type { MaintenanceStatus } from '../maintenance/maintenanceData'
import { getAllVisits, getVisitorRequests, changeVisitStatus } from '../visitors/visitorData'
import type { VisitorRequest } from '../visitors/visitorData'
import { getAllAnnouncements } from '../announcements/announcementData'
import type { Announcement } from '../announcements/announcementData'
import { getLedgerPayments, getPropertyBilling, money, periodLabel } from '../billing/billingData'
import type { LedgerPayment } from '../billing/billingData'
import { useHoldingState } from '../holding/holdingData'
import { downloadCsv, manilaInputDate, usePreviewData } from '../../shared/previewStore'
import { profileInitials } from '../resident/profileData'
import ResidentDialog from '../../shared/ResidentDialog'
import { OwnerTenancyActions } from '../resident/ResidentTenancy'

function CollectionChart({ node }: { node: string }) {
  const billing = usePreviewData(getPropertyBilling)
  const max = Math.max(1, ...billing.monthly.map(month => Math.abs(month.amount)))
  return <section className="admin-panel admin-chart"><h2>Collection trend</h2><p>{isLiveWorkspace() ? 'Net verified payments' : 'Approved sample payments'} · {billing.period.slice(0, 4)} · amounts in PHP</p><div className="admin-bars" role="img" aria-label={billing.monthly.map(month => `${month.label}: ${money(month.amount)}`).join(', ')}>{billing.monthly.map(month => <div className="admin-bar-column" key={month.label}><span data-negative={month.amount < 0} style={{ height: `${Math.abs(month.amount) / max * 80}%` }} title={`${month.label}: ${money(month.amount)}`} /><small>{month.label}</small></div>)}</div><span className="visually-hidden">Design reference {node}</span></section>
}
export function AdminDashboard() {
  const residents = usePreviewData(getResidents)
  const tickets = usePreviewData(getAllMaintenanceTickets)
  const visits = usePreviewData(getAllVisits)
  const { state: holding, loadError: holdingError } = useHoldingState()
  const billing = usePreviewData(getPropertyBilling)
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
  const residents = usePreviewData(getResidents)
  const settings = usePreviewData(getSettings)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<ResidentFilters>({ name: '', room: '', status: '' })
  const [dialog, setDialog] = useState<'add' | 'filter' | null>(null)
  const [notice, setNotice] = useState('')
  const active = residents.filter(resident => resident.status === 'Active')
  const inventory = getWorkspaceSession()?.rooms
  const occupancy = inventory
    ? Math.round(inventory.reduce((total, room) => total + room.active, 0) / Math.max(1, inventory.reduce((total, room) => total + room.capacity, 0)) * 100)
    : Math.round(new Set(active.map(resident => resident.room)).size / Math.max(1, settings.property.rooms.length) * 100)
  const visible = residents.filter(resident => `${resident.fullName} ${resident.id} ${resident.room}`.toLowerCase().includes(query.trim().toLowerCase()) && resident.fullName.toLowerCase().includes(filters.name.toLowerCase()) && (!filters.room || resident.room === filters.room) && (!filters.status || resident.status === filters.status))
  return <AdminLayout active="Residents" node="18:1809" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="COMMUNITY DIRECTORY" title="Resident management" description="Keep resident profiles and room assignments organized." action={<button className="admin-primary" onClick={() => { if (isLiveWorkspace()) window.location.hash = '/admin/applications'; else setDialog('add') }}>Add resident</button>} /><AdminMetrics node="18:1809" items={[{ value: residents.length, label: 'Registered residents', icon: 'imgIconUsers1' }, { value: active.length, label: 'Active residents', icon: 'imgIconCheck', tone: 'mint' }, { value: residents.length - active.length, label: isLiveWorkspace() ? 'Ended tenancies' : 'Inactive accounts', icon: 'imgIconClock' }, { value: `${occupancy}%`, label: 'Room occupancy', icon: 'imgIconBuilding' }]} /><div className="admin-toolbar"><label><AdminIcon node="18:1809" name="imgIconSearch1" /><input type="search" aria-label="Search residents" placeholder="Search residents by name, ID, room..." value={query} onChange={event => setQuery(event.target.value)} /></label><button className="admin-secondary" onClick={() => setDialog('filter')}>Filter</button></div>{(filters.name || filters.room || filters.status) && <p className="admin-preview-note">Filters: {[filters.name, filters.room && `Room ${filters.room}`, filters.status].filter(Boolean).join(' · ')} <button className="admin-link-button" onClick={() => setFilters({ name: '', room: '', status: '' })}>Clear filters</button></p>}<p className="admin-preview-note" role="status">{visible.length} of {residents.length} residents</p><AdminTable columns={['Resident', 'Resident ID', 'Room', 'Move-in date', 'Status']} rows={visible.map(resident => ({ key: resident.id, cells: [<a href={`#/admin/residents/${resident.id}`}>{resident.fullName}</a>, resident.id, resident.room, resident.moveIn, <AdminStatus>{isLiveWorkspace() && resident.status === 'Inactive' ? 'Tenancy ended' : resident.status}</AdminStatus>] }))} />{dialog === 'add' && <ResidentEditor onClose={() => setDialog(null)} onSaved={id => { setDialog(null); setNotice('Resident record saved locally.'); window.location.hash = `/admin/residents/${id}` }} />}{dialog === 'filter' && <ResidentFilterDialog initial={filters} onClose={() => setDialog(null)} onApply={next => { setFilters(next); setDialog(null) }} />}</AdminLayout>
}

export function AdminResidentDetails({ id }: { id: string }) {
  const residents = usePreviewData(getResidents)
  const settings = usePreviewData(getSettings)
  const resident = residents.find(row => row.id === id)
  const [dialog, setDialog] = useState<'edit' | 'contact' | null>(null)
  const [notice, setNotice] = useState('')
  const live = isLiveWorkspace()
  const admission = getWorkspaceSession()?.applications.find(application => application.id === id)
  if (!resident) return <AdminLayout active="Residents" node="18:1947"><AdminEmpty title="Resident not found"><a href="#/admin/residents">Return to the resident directory.</a></AdminEmpty></AdminLayout>
  return <AdminLayout active="Residents" node="18:1947" notice={notice} onDismissNotice={() => setNotice('')}>
    <AdminHeading eyebrow={`RESIDENTS / ${resident.id}`} title="Resident profile" description="View verification, contact details and room assignment."
      action={live ? <a className="admin-secondary" href="#/admin/residents">Back to residents</a> : <button className="admin-primary" onClick={() => setDialog('edit')}>Edit record</button>} />
    <div className="admin-record-grid">
      <section className="admin-panel admin-record-account">
        <h2>Account profile</h2>
        <div className="admin-record-avatar"><AdminIcon node="18:1947" name="imgDecorativeCircle1" /><strong>{profileInitials(resident.fullName)}</strong></div>
        <h3>{resident.fullName}</h3><p>{live ? resident.room : 'Room ' + resident.room}</p>
        <AdminStatus>{resident.status === 'Active' && resident.verified ? 'Active & verified' : live && resident.status === 'Inactive' ? 'Tenancy ended' : resident.status}</AdminStatus>
      </section>
      <section className="admin-panel admin-record-details">
        <h2>Resident record</h2>
        <dl>{[['Resident ID', resident.id], ['Email', resident.email], ['Contact', resident.mobile], ['Property', resident.property ?? settings.property.name], ['Move-in date', resident.moveIn]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
      </section>
    </div>
    {live && admission && <OwnerTenancyActions key={admission.tenancy_id} admission={admission} onSaved={setNotice} />}
    <section className="admin-panel admin-quick"><h2>Quick management</h2><div className="admin-actions">
      <a className="admin-secondary" href={`#/admin/logbook?resident=${resident.id}`}>View visitor history</a>
      <a className="admin-secondary" href={`#/admin/payments/approvals?resident=${resident.id}`}>View payments</a>
      <button className="admin-primary" onClick={() => setDialog('contact')}>Message resident</button>
    </div></section>
    {!live && dialog === 'edit' && <ResidentEditor resident={resident} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setNotice('Resident record updated locally.') }} />}
    {dialog === 'contact' && <ContactResidentDialog resident={resident} onClose={() => setDialog(null)} />}
  </AdminLayout>
}

export function AdminLogbook({ residentId = '' }: { residentId?: string }) {
  const visits = usePreviewData(getAllVisits)
  const residents = usePreviewData(getResidents)
  const requests = usePreviewData(getVisitorRequests)
  const [filter, setFilter] = useState('All entries')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<VisitorRequest | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [today] = useState(() => manilaInputDate().slice(0, 10))
  const visible = visits.filter(visit => (!residentId || visit.residentId === residentId) && (filter === 'All entries' || visit.status === filter) && `${visit.fullName} ${getResident(visit.residentId)?.fullName ?? ''} ${visit.purpose}`.toLowerCase().includes(query.trim().toLowerCase()))
  function update(id: string, status: 'Checked in' | 'Checked out') { try { changeVisitStatus(id, status); setError(''); setNotice(`Visit ${status.toLowerCase()} locally.`) } catch (error) { setError(error instanceof Error ? error.message : 'Could not change this visit.') } }
  return <AdminLayout active="Visitor logbook" node="18:2055" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="SITE ENTRY MONITORING" title="Visitor logbook" description="Protect shared spaces with clear, verified arrival records." action={<button className="admin-primary" onClick={() => setDialog('new')}>Register visit</button>} /><AdminMetrics node="18:2055" items={[{ value: visits.filter(visit => visit.status === 'Checked in').length, label: 'Visitors currently on site', icon: 'imgIconUsers1' }, { value: visits.filter(visit => visit.checkedIn.startsWith(today)).length, label: 'Today’s entries', icon: 'imgIconBook1' }, { value: visits.filter(visit => visit.checkedIn.startsWith(today.slice(0, 7))).length, label: 'Entries this month', icon: 'imgIconShield' }]} /><div className="admin-section-heading"><h2>Visitor entries{residentId && ` · ${residents.find(resident => resident.id === residentId)?.fullName ?? 'Unknown host'}`}</h2><button className="admin-link-button" onClick={() => { downloadCsv('haruhay-admin-visitors.csv', [['Visitor', 'Host', 'Arrival', 'Purpose', 'Status'], ...visible.map(visit => [visit.fullName, getResident(visit.residentId)?.fullName ?? visit.residentId, visit.checkedIn || visit.arrival, visit.purpose, visit.status])]); setNotice('Visitor records exported as CSV.') }}>Download log →</button></div><div className="admin-tabs" aria-label="Filter visits">{['All entries', 'Checked in', 'Checked out', 'Expected'].map(option => <button key={option} className={filter === option ? 'active' : ''} aria-pressed={filter === option} onClick={() => setFilter(option)}>{option}</button>)}</div><div className="admin-toolbar" style={{ marginTop: 0 }}><label><input type="search" aria-label="Search visitor entries" placeholder="Search visitor, host or purpose" value={query} onChange={event => setQuery(event.target.value)} /></label>{residentId && <a className="admin-secondary" href="#/admin/logbook">All hosts</a>}</div>{error && <p className="admin-error" role="alert">{error}</p>}<AdminTable columns={['Visitor', 'Host / room', 'Date and time', 'Purpose', 'Status']} rows={visible.map(visit => ({ key: visit.id, cells: [visit.fullName, `${residents.find(resident => resident.id === visit.residentId)?.fullName ?? 'Unknown'} · ${getResident(visit.residentId)?.room ?? '—'}`, (visit.checkedIn || visit.arrival).replace('T', ' '), visit.purpose, <div><AdminStatus>{visit.status}</AdminStatus>{visit.status !== 'Checked out' && <button className="admin-link-button" onClick={() => update(visit.id, visit.status === 'Expected' ? 'Checked in' : 'Checked out')}>{visit.status === 'Expected' ? 'Check in' : 'Check out'}</button>}</div>] }))} /><section className="admin-panel" style={{ marginTop: 24 }}><h2>Resident visitor requests</h2><p>Pending requests have not checked in. Registration creates an expected visit.</p>{requests.length ? <ul className="dialog-list">{requests.map(request => <li key={request.id}><strong>{request.fullName}</strong><small>{request.expectedArrival.replace('T', ' ')} · {request.purpose} · {request.status}</small>{request.status === 'Pending review' && <button className="admin-secondary" onClick={() => setDialog(request)}>Register requested visit</button>}</li>)}</ul> : <p>No visitor requests yet.</p>}</section>{dialog && <RegisterVisitDialog request={dialog === 'new' ? undefined : dialog} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setNotice('Expected visit registered locally. Record check-in when the guest arrives.') }} />}</AdminLayout>
}

export function AdminMaintenance() {
  const tickets = usePreviewData(getAllMaintenanceTickets)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [notice, setNotice] = useState('')
  const visible = tickets.filter(ticket => {
    const matchesStatus = filter === 'All' || (filter === 'Urgent' ? ticket.priority === 'High' && ticket.status !== 'Resolved' : ticket.status === filter)
    const matchesSearch = [ticket.title, ticket.id, ticket.location, ticket.assignedTo].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    return matchesStatus && matchesSearch
  }).sort((a, b) => Number(b.priority === 'High') - Number(a.priority === 'High'))
  return <AdminLayout active="Maintenance" node="18:2184" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="REPAIR OPERATIONS" title="Maintenance queue" description="Assign, prioritize and resolve concerns across the building." /><AdminMetrics node="18:2184" items={[{ value: tickets.filter(ticket => ticket.status !== 'Resolved').length, label: 'Open requests', icon: 'imgIconTicket' }, { value: tickets.filter(ticket => ticket.priority === 'High' && ticket.status !== 'Resolved').length, label: 'Urgent issues', icon: 'imgIconZap', tone: 'red' }, { value: tickets.filter(ticket => ticket.status === 'Resolved').length, label: 'Resolved requests', icon: 'imgIconCheck', tone: 'mint' }]} /><div className="admin-section-heading"><h2>All maintenance requests</h2><button className="admin-link-button" onClick={() => { downloadCsv('haruhay-admin-maintenance.csv', [['Issue', 'Ticket ID', 'Location', 'Assigned to', 'Priority', 'Status'], ...visible.map(ticket => [ticket.title, ticket.id, ticket.location, ticket.assignedTo, ticket.priority ?? 'Normal', ticket.status])]); setNotice('Maintenance records exported as CSV.') }}>Export →</button></div><div className="admin-tabs" aria-label="Filter maintenance requests">{['All', 'Urgent', 'In progress', 'Resolved'].map(option => <button key={option} className={filter === option ? 'active' : ''} aria-pressed={filter === option} onClick={() => setFilter(option)}>{option}</button>)}</div><div className="admin-toolbar"><label>Search maintenance requests<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Issue, room, ticket ID or technician" /></label>{(query || filter !== 'All') && <button className="admin-secondary" onClick={() => { setQuery(''); setFilter('All') }}>Clear filters</button>}</div><p className="ux-results-count" role="status">{visible.length} of {tickets.length} requests</p><AdminTable columns={['Issue', 'Ticket ID', 'Room / area', 'Assigned to', 'Status']} rows={visible.map(ticket => ({ key: ticket.id, cells: [<a href={`#/admin/maintenance/${ticket.id}`}>{ticket.title}</a>, ticket.id, ticket.location, ticket.assignedTo, <div>{ticket.priority === 'High' && <AdminStatus>High</AdminStatus>}<AdminStatus>{ticket.status}</AdminStatus></div>] }))} /></AdminLayout>
}

export function AdminMaintenanceDetails({ id }: { id: string }) {
  const tickets = usePreviewData(getAllMaintenanceTickets)
  const ticket = tickets.find(row => row.id === id)
  const settings = usePreviewData(getSettings)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [commentOpen, setCommentOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [comments, setComments] = useState(() => getMaintenanceComments(id))
  const [values, setValues] = useState(() => ({ assignedTo: ticket?.assignedTo ?? 'Awaiting assignment', status: ticket?.status ?? 'Submitted', priority: ticket?.priority ?? 'Normal' }))
  if (!ticket) return <AdminLayout active="Maintenance" node="18:2308"><AdminEmpty title="Maintenance request not found"><a href="#/admin/maintenance">Return to the maintenance queue.</a></AdminEmpty></AdminLayout>
  const resident = getResident(ticket.residentId ?? '')
  const technicians = [...new Set(['Awaiting assignment', ticket.assignedTo, ...settings.staff.filter(staff => staff.active && (staff.role === 'Technician' || staff.role === 'Administrator')).map(staff => staff.name)])]
  return <AdminLayout active="Maintenance" node="18:2308" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow={`MAINTENANCE / ${ticket.id}`} title={ticket.title} description={`${ticket.priority} priority · ${ticket.categoryLabel} · ${ticket.location}`} /><p style={{ marginTop: 36 }}><AdminStatus>{ticket.priority === 'High' ? 'High' : 'Normal'}</AdminStatus></p><div className="admin-maintenance-grid"><div className="admin-maintenance-main"><section className="admin-panel"><h2>Reported concern</h2><div className="admin-reported"><AdminIcon node="18:2308" name="imgIconZap" /><p>{ticket.description}</p></div><div className="admin-meta"><span>Reported by: {resident?.fullName ?? 'Unknown resident'}</span><span>Resident room: {resident?.room ?? '—'}</span></div></section><section className="admin-panel"><h2>Activity timeline</h2><ul className="admin-timeline"><li><span className="admin-timeline-icon"><AdminIcon node="18:2308" name="imgIconCheck" /></span><div><strong>Ticket reported</strong><small>{ticket.submitted}</small></div></li>{(ticket.activity ?? []).map((item, index) => <li key={index}><span className="admin-timeline-icon"><AdminIcon node="18:2308" name="imgIconClock" /></span><div>{item.text}<small>{item.created.replace('T', ' ')} · Philippine time</small></div></li>)}</ul></section><section className="admin-panel admin-comments"><h2>Updates & comments</h2><p><strong>Front desk</strong><br />{ticket.comment}</p>{comments.map((comment, index) => <p key={index}><strong>{comment.author}</strong><br />{comment.text}<br /><small>{comment.created.replace('T', ' ')}</small></p>)}<button className="admin-secondary" onClick={() => { setError(''); setCommentOpen(true) }}>Add a comment</button></section></div><section className="admin-panel admin-manage-ticket"><h2>Manage ticket</h2><form className="admin-form" onSubmit={event => { event.preventDefault(); try { updateMaintenanceTicket(id, values); setError(''); setNotice('Ticket assignment, priority and status saved locally.') } catch (error) { setError(error instanceof Error ? error.message : 'Could not save ticket changes.') } }}><label>Assigned technician<span className="field-with-icon"><AdminIcon node="18:2308" name="imgIconUsers1" /><select value={values.assignedTo} onChange={event => setValues({ ...values, assignedTo: event.target.value })}>{technicians.map(name => <option key={name}>{name}</option>)}</select></span></label><label>Status<span className="field-with-icon"><AdminIcon node="18:2308" name="imgIconClock" /><select value={values.status} onChange={event => setValues({ ...values, status: event.target.value as MaintenanceStatus })}>{['Submitted', 'Assigned', 'In progress', 'Resolved'].map(status => <option key={status}>{status}</option>)}</select></span></label><label>Priority<select value={values.priority} onChange={event => setValues({ ...values, priority: event.target.value as 'Normal' | 'High' })}><option>Normal</option><option>High</option></select></label>{error && !commentOpen && <p className="admin-error" role="alert">{error}</p>}<button className="admin-primary">Save changes</button><button type="button" className="admin-secondary" disabled={!resident} onClick={() => setContactOpen(true)}>Contact resident</button></form></section></div>{contactOpen && resident && <ContactResidentDialog resident={resident} onClose={() => setContactOpen(false)} />}{commentOpen && <ResidentDialog title="Add a comment" eyebrow="MAINTENANCE TICKET" onClose={() => setCommentOpen(false)}><form className="admin-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { saveTicketComment(id, String(data.get('comment') ?? ''), (isLiveWorkspace() ? getSettings().staff[0]?.name || 'Property team' : 'Front desk \u00b7 Joy D.')); setComments(getMaintenanceComments(id)); setCommentOpen(false); setNotice('Staff comment saved locally.') } catch (error) { setError(error instanceof Error ? error.message : 'Could not save comment.') } }}><div className="dialog-body"><label>Comment<textarea name="comment" required maxLength={300} /></label></div>{error && <p className="admin-error" role="alert">{error}</p>}<button className="dialog-primary">Post comment (preview)</button></form></ResidentDialog>}</AdminLayout>
}

export function AdminBilling() {
  const billing = usePreviewData(getPropertyBilling)
  const [settingsDialog, setSettingsDialog] = useState<'billing' | 'reports' | null>(null)
  const [posting,setPosting]=useState(false)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Billing & payments" node="18:2541" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="FINANCIAL OPERATIONS" title="Billing overview" description="Track agreed rates, posted bills and payment records." action={isLiveWorkspace()?<div className="payment-live-actions"><button className="admin-secondary" onClick={()=>void refreshPaymentRecords().then(()=>setNotice('Billing refreshed.')).catch(()=>setNotice('Could not refresh billing.'))}>Refresh billing</button><button className="admin-primary" onClick={()=>setPosting(true)}>Post monthly bill</button></div>:undefined} />{getWorkspaceSession()?.paymentError && <p className="ux-status" data-tone="error" role="alert">{getWorkspaceSession()?.paymentError}</p>}{posting&&<PostMonthlyBill onClose={()=>setPosting(false)} onSaved={message=>{setPosting(false);setNotice(message)}}/>}<div className="admin-billing-top"><section className="admin-billing-balance"><AdminIcon node="18:2541" name="imgDecorativeCircle1" /><span>COLLECTED IN {periodLabel(billing.period).toUpperCase()}</span><strong>{money(billing.collected)}</strong><p>{isLiveWorkspace()?'Net verified payments this month':'Approved sample payments in this billing period'}</p></section><AdminMetrics node="18:2541" items={[{ value: money(billing.outstanding), label: 'Outstanding', icon: 'imgIconWallet1' }, { value: billing.balances.filter(bill => bill.balance > 0).length, label: 'Pending rent', icon: 'imgIconClock' }]} /></div><div className="admin-two-column"><CollectionChart node="18:2541" /><section className="admin-panel admin-attention"><h2>Finance shortcuts</h2><a className="admin-attention-link" href="#/admin/payments/approvals"><span><AdminIcon node="18:2541" name="imgIconCard" /></span><div><strong>Review payment proofs</strong><small>{billing.pending.length} to review</small></div></a><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('billing')}><span><AdminIcon node="18:2541" name="imgIconCalendar" /></span><div><strong>Monthly billing settings</strong><small>{isLiveWorkspace()?'Due dates, automatic posting and run history':'Manage rates and due dates'}</small></div></button><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('reports')}><span><AdminIcon node="18:2541" name="imgIconFile" /></span><div><strong>Export collections report</strong><small>CSV spreadsheet</small></div></button></section></div><div className="admin-section-heading"><h2>Resident balances · {periodLabel(billing.period)}</h2></div><AdminTable columns={['Resident', 'Room', 'Charges', 'Approved', 'Balance']} rows={billing.balances.map(bill => ({ key: bill.resident.id, cells: [<a href={`#/admin/residents/${bill.resident.id}`}>{bill.resident.fullName}</a>, bill.resident.room, <div>{money(bill.total)}{isLiveWorkspace()&&<small>Agreed monthly: {money(bill.agreedMonthly)}{bill.posted?' / Bill posted':' / No bill posted'}</small>}</div>, money(bill.paid), money(bill.balance)] }))} />{settingsDialog && <SettingsDialog kind={settingsDialog} onClose={() => setSettingsDialog(null)} onSaved={message => { setSettingsDialog(null); setNotice(message) }} />}</AdminLayout>
}

export function AdminPayments({ residentId = '' }: { residentId?: string }) {
  const payments = usePreviewData(getLedgerPayments)
  const residents = usePreviewData(getResidents)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(residentId ? 'All' : 'Needs review')
  const [selected, setSelected] = useState<LedgerPayment | null>(null)
  const [notice, setNotice] = useState('')
  const visible = payments.filter(payment => (!residentId || payment.residentId === residentId) && (filter === 'All' || payment.status === filter) && [getResident(payment.residentId)?.fullName, payment.id, periodLabel(payment.period)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <AdminLayout active="Billing & payments" node="18:2667" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="INCOMING COLLECTIONS" title="Payment approvals" description="Review transaction evidence before marking a payment as collected." /><div className="admin-tabs" aria-label="Filter payments">{['Needs review', 'Approved', 'Rejected', 'All'].map(option => <button className={filter === option ? 'active' : ''} aria-pressed={filter === option} key={option} onClick={() => setFilter(option)}>{option}{option === 'Needs review' ? ` (${payments.filter(payment => payment.status === 'Needs review' && (!residentId || payment.residentId === residentId)).length})` : ''}</button>)}</div>{residentId && <p className="admin-preview-note">Showing {getResident(residentId)?.fullName ?? 'unknown resident'}. <a href="#/admin/payments/approvals">All residents</a></p>}<div className="admin-toolbar"><label>Search payments<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Resident, payment ID or billing period" /></label>{(query || filter !== 'All') && <button className="admin-secondary" onClick={() => { setQuery(''); setFilter('All') }}>Clear filters</button>}</div><p className="ux-results-count" role="status">{visible.length} matching payments</p><AdminTable columns={['Resident', 'Room', 'For', 'Amount', 'Status', 'Actions']} empty="No payments match this view." rows={visible.map(payment => ({ key: payment.id, cells: [residents.find(resident => resident.id === payment.residentId)?.fullName ?? 'Unknown resident', getResident(payment.residentId)?.room ?? '—', periodLabel(payment.period), money(payment.amount), <AdminStatus>{payment.status}</AdminStatus>, <button className="admin-secondary" aria-label={`Review payment ${payment.id}`} onClick={() => setSelected(payment)}>{payment.status === 'Needs review' ? 'Review payment' : 'View details'}</button>] }))} /><section className="admin-panel" style={{ marginTop: 24 }}><h2>A trustworthy process</h2><div className="admin-reported" style={{ marginBottom: 0 }}><AdminIcon node="18:2667" name="imgIconShield1" /><p>Confirm the resident, amount, reference number and payment date before approving a submission. This preview updates local records only.</p></div></section>{selected && <ReviewPaymentDialog payment={selected} onClose={() => setSelected(null)} onSaved={() => { setSelected(null); setNotice('Payment review saved locally. No real payment was processed.') }} />}</AdminLayout>
}

export function AdminAnnouncements() {
  return isLiveWorkspace() ? <LiveAnnouncements /> : <PreviewAnnouncements />
}

function PreviewAnnouncements() {
  const announcements = usePreviewData(getAllAnnouncements)
  const residents = usePreviewData(getResidents)
  const [selected, setSelected] = useState<Announcement | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Announcements" node="18:2776" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="YOUR COMMUNITY" title="Announcements manager" description="Keep residents informed with friendly, clear messages." action={<button className="admin-primary" onClick={() => setSelected('new')}>Create announcement</button>} /><div className="admin-announcement-grid">{announcements.map(item => <article className="admin-panel admin-announcement-card" key={item.id}><h2>{item.title}</h2><AdminStatus>{item.category}</AdminStatus><p>{item.description}</p><small>{item.date} · {item.published ? 'Published in resident preview' : 'Draft · hidden from residents'}</small><button className="admin-secondary" onClick={() => setSelected(item)}>Edit announcement</button></article>)}</div>{!announcements.length && <section className="admin-panel">No announcements yet. Create the first notice for your residents.</section>}<section className="admin-panel" style={{ marginTop: 32 }}><h2>Community communication</h2><div className="admin-metrics"><div><strong>{residents.filter(resident => resident.status === 'Active' && resident.communityAnnouncements).length}</strong><p>Residents with reminders enabled</p></div><div><strong>{announcements.filter(item => item.published).length}</strong><p>Published notices</p></div><div><strong>{announcements.filter(item => !item.published).length}</strong><p>Draft notices · delivery is not connected</p></div></div></section>{selected && <AnnouncementEditor announcement={selected === 'new' ? undefined : selected} onClose={() => setSelected(null)} onSaved={() => { setSelected(null); setNotice('Announcement saved locally. Published notices appear on the resident board.') }} />}</AdminLayout>
}
