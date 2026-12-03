import PostMonthlyBill from '../billing/PostMonthlyBill'
import { getWorkspaceSession, loadWorkspaceSession, refreshPaymentRecords } from '../../app/workspaceSession'
import { useEffect, useState } from 'react'
import AdminLayout from './AdminLayout'
import { AdminEmpty, AdminHeading, AdminIcon, AdminMetrics, AdminStatus, AdminTable } from './AdminUI'
import { ContactResidentDialog, ResidentFilterDialog } from './AdminResidentDialogs'
import type { ResidentFilters } from './AdminResidentDialogs'
import { SettingsDialog } from '../settings/AdminSettings'
import { getResidents } from './residentsData'
import { getSettings } from '../settings/settingsData'
import { getAllMaintenanceTickets } from '../maintenance/maintenanceData'
import { billStatus, paymentDateLabel } from '../billing/paymentApi'
import { getPropertyBilling, money, periodLabel } from '../billing/billingData'
import { useHoldingState } from '../holding/holdingData'
import { manilaInputDate, useWorkspaceData } from '../../shared/workspaceStore'
import { profileInitials } from '../resident/profileData'
import { OwnerTenancyActions } from '../resident/ResidentTenancy'
import { useListReturn } from '../../shared/useListReturn'
import LoadingSkeleton from '../../shared/LoadingSkeleton'

function CollectionChart() {
  const billing = useWorkspaceData(getPropertyBilling)
  const available = useWorkspaceData(() => {
    const workspace = getWorkspaceSession()
    return Boolean(workspace?.collections && !workspace.paymentError)
  })
  const max = Math.max(0, ...billing.monthly.map(month => Math.abs(month.amount)))
  return <section className="admin-panel admin-chart">
    <h2>Collection trend</h2>
    <p>Net verified payments · {billing.period.slice(0, 4)} · amounts in PHP</p>
    {!available ? <p className="admin-chart-empty">Collection totals are unavailable.</p>
      : max === 0 ? <p className="admin-chart-empty">Net collections are {money(0)} every month so far this year.</p>
        : <><div className="admin-bars" role="img" aria-label={billing.monthly.map(month => `${month.label}: ${money(month.amount)}`).join(', ')}>
          {billing.monthly.map(month => <div className="admin-bar-column" key={month.label}>
            <span data-negative={month.amount < 0} style={{ height: `${Math.abs(month.amount) / max * 85}%` }} title={`${month.label}: ${money(month.amount)}`} />
            <small>{month.label}</small>
          </div>)}
        </div>
          <details className="admin-chart-values">
            <summary>View monthly totals</summary>
            <dl>{billing.monthly.map(month => <div key={month.label}><dt>{month.label}</dt><dd>{money(month.amount)}</dd></div>)}</dl>
          </details>
        </>}
  </section>
}
export function AdminDashboard() {
  const live = useWorkspaceData(getWorkspaceSession)
  const residents = useWorkspaceData(getResidents)
  const tickets = useWorkspaceData(getAllMaintenanceTickets)
  const { state: holding, loadError: holdingError } = useHoldingState()
  const [today] = useState(() => manilaInputDate().slice(0, 10))
  const rooms = live?.rooms ?? []
  const capacity = rooms.reduce((sum, room) => sum + room.capacity, 0)
  const active = rooms.reduce((sum, room) => sum + room.active, 0)
  const held = rooms.reduce((sum, room) => sum + room.held, 0)
  const available = rooms.reduce((sum, room) => sum + Math.max(0, room.capacity - room.active - room.held), 0)
  const payments = (live?.payments ?? []).filter(payment => payment.status === 'PENDING')
    .sort((left, right) => (left.submitted_at || '').localeCompare(right.submitted_at || ''))
  const overdue = (live?.bills ?? []).filter(bill => bill.balance > 0 && (bill.billing_grace_through || bill.due_date) < today)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
  const applications = (live?.applications ?? []).filter(application => application.status === 'PENDING_APPROVAL')
    .sort((left, right) => (left.submitted_at || '').localeCompare(right.submitted_at || ''))
  const urgent = tickets.filter(ticket => ticket.priority === 'High' && ticket.status !== 'Resolved')
  const billing = useWorkspaceData(getPropertyBilling)
  const overdueBalance = overdue.reduce((total, bill) => total + Number(bill.balance), 0)
  const property = live?.properties.length === 1 ? live.properties[0].name : 'All properties'
  const reviewRows = [
    ...payments.map(payment => ({
      key: payment.id, label: 'Needs verification', tone: 'blue', title: payment.resident_name,
      detail: [payment.property_name, payment.room_label, periodLabel(payment.period)].join(' · '),
      amount: money(payment.amount), submitted: payment.submitted_at,
      action: 'Review payment', href: '#/admin/payments/approvals?payment=' + encodeURIComponent(payment.id),
    })),
    ...applications.map(application => ({
      key: application.id, label: 'Ready for review', tone: 'warm', title: application.full_name,
      detail: [application.property_name, application.room_label, 'Email verified'].filter(Boolean).join(' · '),
      amount: '', submitted: application.submitted_at,
      action: 'Review application', href: '#/admin/applications?application=' + encodeURIComponent(application.id),
    })),
  ].sort((left, right) => (left.submitted || '').localeCompare(right.submitted || ''))
  const overdueRows = overdue.map(bill => ({
    key: bill.id, label: 'Overdue', tone: 'clay',
    title: residents.find(resident => resident.id === bill.application_id)?.fullName ?? bill.room_label,
    detail: [bill.property_name, bill.room_label, 'Due ' + paymentDateLabel(bill.due_date)].join(' · '),
    amount: money(bill.balance), action: 'View bill', href: '#/admin/billing?bill=' + encodeURIComponent(bill.id),
  }))
  const nextReview = payments.length ? { label: 'Review payments', href: '#/admin/payments/approvals' }
    : applications.length ? { label: 'Review applications', href: '#/admin/applications?status=PENDING_APPROVAL' }
      : overdue.length ? { label: 'View overdue bills', href: '#/admin/billing?bill=' + encodeURIComponent(overdue[0].id) } : null
  return <AdminLayout active="Dashboard" node="187:1088">
    <AdminHeading eyebrow={live?.properties.length ? property : 'Owner workspace'} title="Property overview"
      description="Review the items that need a decision and see how your property is doing."
      action={<time className="editorial-date" dateTime={today}>{paymentDateLabel(today)}</time>} />
    {live?.billingLoading ? <div className="editorial-dashboard-loading"><LoadingSkeleton variant="dashboard" label="Loading property overview" /></div>
    : <div className="editorial-dashboard editorial-owner-dashboard">
      <div className="editorial-owner-column">
        <section className="editorial-attention" aria-labelledby="attention-heading">
          <div className="editorial-attention-header"><h2 id="attention-heading">Needs attention</h2>
            {nextReview && <a className="admin-primary" href={nextReview.href}>{nextReview.label}</a>}
          </div>
          {live?.paymentError && <p className="ux-status" data-tone="error" role="alert">{live.paymentError} <button type="button" className="admin-link-button" onClick={() => void refreshPaymentRecords().catch(() => {})}>Retry billing records</button></p>}
          {[
            { id: 'overdue', label: 'Overdue bills', items: overdueRows,
              hint: 'Oldest due dates first.', empty: live?.paymentError ? 'Billing could not be refreshed.' : 'No bills are past the due date and grace period.',
              links: [{ href: '#/admin/billing', text: 'Billing overview' }] },
            { id: 'review', label: 'Ready for review', items: reviewRows,
              hint: live?.paymentError ? 'Payment reports may be out of date.' : 'Oldest submissions first.',
              empty: live?.paymentError ? 'No applications to review. Payment reports could not be refreshed.' : 'No payment reports or applications need review.',
              links: [{ href: '#/admin/payments/approvals', text: 'Payment queue' }, { href: '#/admin/applications?status=PENDING_APPROVAL', text: 'Application queue' }] },
          ].map(group => <section className="admin-panel editorial-queue-group" aria-labelledby={`owner-${group.id}-heading`} key={group.id}>
            <h3 id={`owner-${group.id}-heading`}>{group.label}<span className="editorial-label">{live?.paymentError && group.id === 'overdue' ? 'Unavailable' : group.items.length}</span></h3>
            <p>{group.items.length ? group.hint : group.empty}</p>
            {group.items.length > 0 && <ul className="editorial-queue">{group.items.slice(0, 5).map(row => <li key={row.key}>
              <div><h4>{row.title}</h4><p>{row.detail}</p></div>
              <div className="editorial-queue-status"><span className="editorial-label" data-tone={row.tone}>{row.label}</span>{row.amount && <strong>{row.amount}</strong>}</div>
              <a className="admin-secondary" href={row.href}>{row.action}</a>
            </li>)}</ul>}
            {group.items.length > 5 && <div className="editorial-links">
              {group.links.map(link => <a href={link.href} key={link.href}>{link.text}</a>)}
            </div>}
          </section>)}
        </section>
        <CollectionChart />
      </div>
      <div className="editorial-owner-column">
      <section className="admin-panel editorial-occupancy" aria-labelledby="occupancy-heading">
        <h2 id="occupancy-heading">Occupancy</h2>
        {capacity > 0 ? <>
          <strong>{active} <small>of {capacity} places occupied</small></strong>
          <progress aria-label="Occupied places" value={active} max={capacity} />
          <dl><div><dt>Available</dt><dd>{available}</dd></div><div><dt>Reserved</dt><dd>{held}</dd></div></dl>
        </> : <p>No rooms have been added yet.</p>}
        <a className="admin-secondary" href="#/admin/property">View rooms</a>
      </section>
      <section className="admin-panel editorial-occupancy" aria-labelledby="collection-heading">
        <h2 id="collection-heading">{periodLabel(billing.period)} collections</h2>
        <strong>{live?.paymentError ? 'Unavailable' : money(billing.collected)}</strong>
        <p>Net verified payments</p>
        <dl><div><dt>Overdue balance</dt><dd>{live?.paymentError ? 'Unavailable' : money(overdueBalance)}</dd></div><div><dt>Reports to verify</dt><dd>{live?.paymentError ? 'Unavailable' : payments.length}</dd></div></dl>
      </section>
      <section className="admin-panel editorial-attention">
        <h2>Property activity</h2>
        <ul className="editorial-queue">
          <li><div><h3>Maintenance</h3><p>{urgent.length} high-priority {urgent.length === 1 ? 'ticket' : 'tickets'}</p></div><a className="admin-secondary" href="#/admin/maintenance">View tickets</a></li>
          <li><div><h3>Holding Station</h3><p>{holdingError || holding.items.filter(item => item.status === 'Ready').length + ' ready for pickup'}</p></div><a className="admin-secondary" href="#/admin/holding-station">View packages</a></li>
          <li><div><h3>Visitor logbook</h3><p>Review requests and record movements.</p></div><a className="admin-secondary" href="#/admin/logbook">Open logbook</a></li>
        </ul>
      </section>
      </div>
    </div>}
  </AdminLayout>
}

export function AdminResidents() {
  const residents = useWorkspaceData(getResidents)
  const settings = useWorkspaceData(getSettings)
  const { view: { query, filters }, setView, remember } = useListReturn('owner-residents', {
    query: '', filters: { name: '', room: '', status: '' } as ResidentFilters,
  })
  const setQuery = (query: string) => setView(previous => ({ ...previous, query }))
  const setFilters = (filters: ResidentFilters) => setView(previous => ({ ...previous, filters }))
  const [dialog, setDialog] = useState<'filter' | null>(null)
  const [notice, setNotice] = useState('')
  const active = residents.filter(resident => resident.status === 'Active')
  const inventory = getWorkspaceSession()?.rooms
  const occupancy = inventory
    ? Math.round(inventory.reduce((total, room) => total + room.active, 0) / Math.max(1, inventory.reduce((total, room) => total + room.capacity, 0)) * 100)
    : Math.round(new Set(active.map(resident => resident.room)).size / Math.max(1, settings.property.rooms.length) * 100)
  const visible = residents.filter(resident => `${resident.fullName} ${resident.id} ${resident.room}`.toLowerCase().includes(query.trim().toLowerCase()) && resident.fullName.toLowerCase().includes(filters.name.toLowerCase()) && (!filters.room || resident.room === filters.room) && (!filters.status || resident.status === filters.status))
  return <AdminLayout active="Residents" node="18:1809" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="COMMUNITY DIRECTORY" title="Resident management" description="Keep resident profiles and room assignments organized." action={<button className="admin-primary" onClick={() => { window.location.hash = '/admin/applications'; }}>Add resident</button>} /><AdminMetrics node="18:1809" items={[{ value: residents.length, label: 'Registered residents', icon: 'imgIconUsers1' }, { value: active.length, label: 'Active residents', icon: 'imgIconCheck', tone: 'mint' }, { value: residents.length - active.length, label: 'Ended tenancies', icon: 'imgIconClock' }, { value: `${occupancy}%`, label: 'Room occupancy', icon: 'imgIconBuilding' }]} /><div className="admin-toolbar"><label><AdminIcon node="18:1809" name="imgIconSearch1" /><input type="search" aria-label="Search residents" placeholder="Search residents by name, ID, room..." value={query} onChange={event => setQuery(event.target.value)} /></label><button className="admin-secondary" onClick={() => setDialog('filter')}>Filter</button></div>{(filters.name || filters.room || filters.status) && <p className="admin-preview-note">Filters: {[filters.name, filters.room && `Room ${filters.room}`, filters.status].filter(Boolean).join(' · ')} <button className="admin-link-button" onClick={() => setFilters({ name: '', room: '', status: '' })}>Clear filters</button></p>}<p className="admin-preview-note" role="status">{visible.length} of {residents.length} residents</p><AdminTable columns={['Resident', 'Resident ID', 'Room', 'Move-in date', 'Status']} rows={visible.map(resident => ({ key: resident.id, cells: [<a href={`#/admin/residents/${resident.id}`} onClick={remember}>{resident.fullName}</a>, resident.id, resident.room, resident.moveIn, <AdminStatus>{resident.status === 'Inactive' ? 'Tenancy ended' : resident.status}</AdminStatus>] }))} />{dialog === 'filter' && <ResidentFilterDialog initial={filters} onClose={() => setDialog(null)} onApply={next => { setFilters(next); setDialog(null) }} />}</AdminLayout>
}

export function AdminResidentDetails({ id }: { id: string }) {
  useEffect(() => { window.scrollTo(0, 0) }, [id])
  const residents = useWorkspaceData(getResidents)
  const settings = useWorkspaceData(getSettings)
  const resident = residents.find(row => row.id === id)
  const found = Boolean(resident)
  const [dialog, setDialog] = useState<'contact' | null>(null)
  const [notice, setNotice] = useState('')
  const [lookup, setLookup] = useState<{ error?: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!id || found) return
    let active = true
    // A stay approved in another tab may be missing from the cached directory.
    loadWorkspaceSession().then(() => {
      if (active) setLookup({})
    }).catch(() => {
      if (active) setLookup({ error: 'Could not refresh the resident record.' })
    })
    return () => { active = false }
  }, [id, found, attempt])
  const admission = getWorkspaceSession()?.applications.find(application => application.id === id)
  if (!resident) return <AdminLayout active="Residents" node="18:1947">
    {id && !lookup ? <LoadingSkeleton variant="detail" label="Loading resident record" /> : lookup?.error
      ? <p className="ux-status" data-tone="error" role="alert">{lookup.error} <button type="button" className="admin-secondary" onClick={() => { setLookup(null); setAttempt(value => value + 1) }}>Retry</button></p>
      : <AdminEmpty title="Resident not found"><a href="#/admin/residents">Return to the resident directory.</a></AdminEmpty>}
  </AdminLayout>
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

export function AdminBilling({ billId }: { billId: string }) {
  const live = useWorkspaceData(getWorkspaceSession)
  const focusedBill = live?.bills.find(bill => bill.id === billId)
  const billing = useWorkspaceData(getPropertyBilling)
  const [settingsDialog, setSettingsDialog] = useState<'billing' | 'reports' | null>(null)
  const [posting,setPosting]=useState(false)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Billing & payments" node="18:2541" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="FINANCIAL OPERATIONS" title="Billing overview" description="Track agreed rates, posted bills and payment records." action={<div className="payment-live-actions"><button className="admin-secondary" onClick={()=>void refreshPaymentRecords().then(()=>setNotice('Billing refreshed.')).catch(()=>setNotice('Could not refresh billing.'))}>Refresh billing</button><button className="admin-primary" onClick={()=>setPosting(true)}>Post monthly bill</button></div>} />{getWorkspaceSession()?.paymentError && <p className="ux-status" data-tone="error" role="alert">{getWorkspaceSession()?.paymentError}</p>}{posting&&<PostMonthlyBill onClose={()=>setPosting(false)} onSaved={message=>{setPosting(false);setNotice(message)}}/>}{billId && <section className="admin-panel editorial-focused-record"><h2>{focusedBill ? periodLabel(focusedBill.period) + ' bill' : 'Bill unavailable'}</h2>{focusedBill ? <><p>{focusedBill.property_name} · {focusedBill.room_label}</p><p>Due {paymentDateLabel(focusedBill.due_date)} · {billStatus[focusedBill.bill_status]}</p><strong>{money(focusedBill.balance)} outstanding</strong></> : <p>This bill could not be found among your property records.</p>} <a href="#/admin/billing">Back to all balances</a></section>}<div className="admin-billing-top"><section className="admin-billing-balance" aria-labelledby="monthly-collections-title"><span className="billing-statement-icon"><img src="./assets/dashboard/billing-file.svg" width="26" height="26" alt="" /></span><h2 id="monthly-collections-title">{periodLabel(billing.period)} collections</h2><strong>{live?.collections && !live.paymentError ? money(billing.collected) : 'Unavailable'}</strong><p>Net verified payments this month</p></section><AdminMetrics node="18:2541" items={[{ value: money(billing.outstanding), label: 'Outstanding', icon: 'imgIconWallet1' }, { value: billing.balances.filter(bill => bill.balance > 0).length, label: 'Pending rent', icon: 'imgIconClock' }]} /></div><div className="admin-two-column"><CollectionChart /><section className="admin-panel admin-attention"><h2>Finance shortcuts</h2><a className="admin-attention-link" href="#/admin/payments/approvals"><span><AdminIcon node="18:2541" name="imgIconCard" /></span><div><strong>Review payment proofs</strong><small>{billing.pending.length} to review</small></div></a><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('billing')}><span><AdminIcon node="18:2541" name="imgIconCalendar" /></span><div><strong>Monthly billing settings</strong><small>{'Due dates, automatic posting and run history'}</small></div></button><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('reports')}><span><AdminIcon node="18:2541" name="imgIconFile" /></span><div><strong>Export collections report</strong><small>CSV spreadsheet</small></div></button></section></div><div className="admin-section-heading"><h2>Resident balances · {periodLabel(billing.period)}</h2></div><AdminTable columns={['Resident', 'Room', 'Charges', 'Approved', 'Balance']} rows={billing.balances.map(bill => ({ key: bill.resident.id, cells: [<a href={`#/admin/residents/${bill.resident.id}`}>{bill.resident.fullName}</a>, bill.resident.room, <div>{money(bill.total)}<small>Agreed monthly: {money(bill.agreedMonthly)}{bill.posted?' / Bill posted':' / No bill posted'}</small></div>, money(bill.paid), money(bill.balance)] }))} />{settingsDialog && <SettingsDialog kind={settingsDialog} onClose={() => setSettingsDialog(null)} onSaved={message => { setSettingsDialog(null); setNotice(message) }} />}</AdminLayout>
}
