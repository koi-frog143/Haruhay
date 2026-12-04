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
import { billStatus, paymentDateLabel } from '../billing/paymentApi'
import { getPropertyBilling, money, periodLabel } from '../billing/billingData'
import { manilaInputDate, useWorkspaceData } from '../../shared/workspaceStore'
import { profileInitials } from '../resident/profileData'
import { OwnerTenancyActions } from '../resident/ResidentTenancy'
import { useListReturn } from '../../shared/useListReturn'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { WebIcon } from '../../shared/WebIcon'
import { useRecordHighlights } from '../../shared/useRecordHighlights'

const compactPeso = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1,
})

function CollectionChart({ billing, available, today }: {
  billing: ReturnType<typeof getPropertyBilling>; available: boolean; today: string
}) {
  const months = billing.monthly.slice(-4)
  const max = Math.max(0, ...months.map(month => Math.abs(month.amount)))
  const hasCollections = billing.monthly.some(month => month.amount !== 0)
  const through = paymentDateLabel(today).replace(/, \d{4}$/u, '')
  return <section className="admin-panel admin-chart" aria-labelledby="collection-heading">
    <h2 id="collection-heading" className="web-icon-label"><WebIcon name="wallet" tile />Collection trend</h2>
    <p>Net verified payments · PHP · Through {through}</p>
    {!available ? <p className="admin-chart-empty">Collection totals are unavailable.</p>
      : !hasCollections ? <p className="admin-chart-empty">Net collections this year: {money(0)}.</p>
        : <>
          {max > 0 ? <div className="admin-bars" role="img" aria-label={months.map(month => `${month.label}: ${money(month.amount)}`).join(', ')}>
            {months.map(month => <div className="admin-bar-column" key={month.label}>
              <div className="admin-bar-value">
                <small>{compactPeso.format(month.amount)}</small>
                <span data-negative={month.amount < 0} style={{ height: `${Math.abs(month.amount) / max * 64}px` }} title={money(month.amount)} />
              </div>
              <small>{month.label}</small>
            </div>)}
          </div> : <p className="admin-chart-empty">Net collections are {money(0)} for the months shown.</p>}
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
  const today = manilaInputDate().slice(0, 10)
  const rooms = live?.rooms ?? []
  const capacity = rooms.reduce((sum, room) => sum + room.capacity, 0)
  const active = rooms.reduce((sum, room) => sum + room.active, 0)
  const held = rooms.reduce((sum, room) => sum + room.held, 0)
  const available = rooms.reduce((sum, room) => sum + Math.max(0, room.capacity - room.active - room.held), 0)
  const payments = (live?.payments ?? []).filter(payment => payment.status === 'PENDING')
    .sort((left, right) => left.submitted_at.localeCompare(right.submitted_at))
  const overdue = (live?.bills ?? []).filter(bill => bill.balance > 0 && (bill.billing_grace_through || bill.due_date) < today)
    .sort((left, right) => left.due_date.localeCompare(right.due_date))
  const applications = (live?.applications ?? []).filter(application => application.status === 'PENDING_APPROVAL')
    .sort((left, right) => (left.submitted_at || '').localeCompare(right.submitted_at || ''))
  const billing = useWorkspaceData(getPropertyBilling)
  const property = live?.properties.length === 1 ? live.properties[0].name : live?.properties.length ? 'All properties' : 'Owner workspace'
  const rows = [
    ...payments.map(payment => ({
      key: payment.id, icon: 'wallet' as const, label: 'Payment verification', name: payment.resident_name,
      detail: [payment.room_label, periodLabel(payment.period) + ' bill', money(payment.amount) + ' reported'].join(' · '),
      status: 'Awaiting verification', action: 'Review payment', href: '#/admin/payments/approvals?payment=' + encodeURIComponent(payment.id),
    })),
    ...applications.map(application => ({
      key: application.id, icon: 'receipt' as const, label: 'New application', name: application.full_name,
      detail: [application.property_name, application.room_label].filter(Boolean).join(' · '),
      status: 'Needs review', action: 'Review application', href: '#/admin/applications?application=' + encodeURIComponent(application.id),
    })),
    ...overdue.map(bill => {
      const days = Math.round((Date.parse(today) - Date.parse(bill.due_date)) / 86400000)
      return {
        key: bill.id, icon: 'calendar' as const, label: 'Overdue bill',
        name: residents.find(resident => resident.id === bill.application_id)?.fullName ?? bill.property_name,
        detail: [bill.room_label, money(bill.balance)].join(' · '),
        status: `${days} ${days === 1 ? 'day' : 'days'} overdue`,
        action: 'View bill', href: '#/admin/billing?bill=' + encodeURIComponent(bill.id),
      }
    }),
  ]
  const [featured, ...rest] = rows
  const queue = useRecordHighlights(live?.account.id, live?.billingLoading || live?.paymentError ? null : new Map(
    rows.map(row => [row.key, JSON.stringify([row.status, row.detail])]),
  ))

  return <AdminLayout active="Dashboard" node="281:263">
    <header className="admin-heading editorial-owner-heading">
      <p className="editorial-property-name">{property}</p>
      <h1 tabIndex={-1}>Property overview</h1>
      <p>See what needs a decision and how the property is doing.</p>
    </header>
    {live?.billingLoading ? <div className="editorial-dashboard-loading"><LoadingSkeleton variant="dashboard" label="Loading property overview" /></div>
      : <div className="editorial-dashboard editorial-owner-dashboard" ref={queue}>
        <section className="editorial-owner-column" aria-labelledby="owner-review-heading">
          {featured && <header className="editorial-attention-header">
            <div><h2 id="owner-review-heading">Needs attention</h2><p>Decisions awaiting review and overdue bills.</p></div>
            <span className="editorial-attention-count">{rows.length} {rows.length === 1 ? 'item' : 'items'}</span>
          </header>}
          {live?.paymentError && <p className="ux-status" data-tone="error" role="alert">{live.paymentError} <button type="button" className="admin-link-button" onClick={() => void refreshPaymentRecords().catch(() => {})}>Retry billing records</button></p>}
          {featured ? <>
            <article className="admin-panel editorial-owner-feature" data-live-record={featured.key}>
              <div className="editorial-feature-heading">
                <span className="web-icon-label"><WebIcon name={featured.icon} tile />{featured.label}</span>
                <span className="editorial-label" data-tone={featured.icon === 'calendar' ? 'warning' : 'blue'}>{featured.status}</span>
              </div>
              <h3>{featured.name}</h3>
              <p>{featured.detail}</p>
              <a className="admin-primary" href={featured.href}>{featured.action}</a>
            </article>
            {rest.length > 0 && <ul className="editorial-activity-list">
              {rest.slice(0, 4).map(row => <li key={row.key} data-live-record={row.key}>
                <a className="editorial-activity-row" href={row.href} aria-label={row.action + ' for ' + row.name}>
                  <div className="web-icon-label"><WebIcon name={row.icon} tile />
                    <div><h3>{row.label}</h3><p>{row.name} · {row.detail}</p></div>
                  </div>
                  <strong>{row.status}</strong>
                </a>
              </li>)}
            </ul>}
            {rest.length > 4 && <div className="editorial-links">
              {payments.length > 0 && <a href="#/admin/payments/approvals">Payment queue</a>}
              {applications.length > 0 && <a href="#/admin/applications?status=PENDING_APPROVAL">Application queue</a>}
              {overdue.length > 0 && <a href="#/admin/billing">Billing overview</a>}
            </div>}
          </> : <div className="admin-panel editorial-owner-empty">
            <span className="editorial-label" data-tone={live?.paymentError ? 'warning' : 'success'}>{live?.paymentError ? 'Some records are unavailable' : 'All caught up'}</span>
            <h2 id="owner-review-heading">{live?.paymentError ? 'No applications need review' : 'Nothing needs your attention'}</h2>
            <p>{live?.paymentError ? 'Retry the billing records to check for payment reports and overdue bills.' : 'New payment reports, applications, and overdue bills will appear here.'}</p>
          </div>}
        </section>
        <div className="editorial-owner-column">
          <section className="admin-panel editorial-occupancy" aria-labelledby="occupancy-heading">
            <h2 className="web-icon-label" id="occupancy-heading"><WebIcon name="residents" tile />Occupancy</h2>
            {capacity > 0 ? <>
              <strong>{active} of {capacity} places occupied</strong>
              <dl><div><dt>Available</dt><dd>{available}</dd></div><div><dt>Held</dt><dd>{held}</dd></div></dl>
            </> : <p>No rooms have been added yet. <a href="#/admin/property">View rooms</a></p>}
          </section>
          <CollectionChart billing={billing} available={Boolean(live?.collections && !live.paymentError)} today={today} />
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
  return <AdminLayout active="Billing & payments" node="18:2541" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="FINANCIAL OPERATIONS" title="Billing overview" description="Track agreed rates, posted bills and payment records." action={<div className="payment-live-actions"><button className="admin-secondary" onClick={()=>void refreshPaymentRecords().then(()=>setNotice('Billing refreshed.')).catch(()=>setNotice('Could not refresh billing.'))}>Refresh billing</button><button className="admin-primary" onClick={()=>setPosting(true)}>Post monthly bill</button></div>} />{getWorkspaceSession()?.paymentError && <p className="ux-status" data-tone="error" role="alert">{getWorkspaceSession()?.paymentError}</p>}{posting&&<PostMonthlyBill onClose={()=>setPosting(false)} onSaved={message=>{setPosting(false);setNotice(message)}}/>}{billId && <section className="admin-panel editorial-focused-record"><h2>{focusedBill ? periodLabel(focusedBill.period) + ' bill' : 'Bill unavailable'}</h2>{focusedBill ? <><p>{focusedBill.property_name} · {focusedBill.room_label}</p><p>Due {paymentDateLabel(focusedBill.due_date)} · {billStatus[focusedBill.bill_status]}</p><strong>{money(focusedBill.balance)} outstanding</strong></> : <p>This bill could not be found among your property records.</p>} <a href="#/admin/billing">Back to all balances</a></section>}<div className="admin-billing-top"><section className="admin-billing-balance" aria-labelledby="monthly-collections-title"><span className="billing-statement-icon"><img src="./assets/dashboard/billing-file.svg" width="26" height="26" alt="" /></span><h2 id="monthly-collections-title">{periodLabel(billing.period)} collections</h2><strong>{live?.collections && !live.paymentError ? money(billing.collected) : 'Unavailable'}</strong><p>Net verified payments this month</p></section><AdminMetrics node="18:2541" items={[{ value: money(billing.outstanding), label: 'Outstanding', icon: 'imgIconWallet1' }, { value: billing.balances.filter(bill => bill.balance > 0).length, label: 'Pending rent', icon: 'imgIconClock' }]} /></div><div className="admin-two-column"><CollectionChart billing={billing} available={Boolean(live?.collections && !live.paymentError)} today={manilaInputDate().slice(0, 10)} /><section className="admin-panel admin-attention"><h2>Finance shortcuts</h2><a className="admin-attention-link" href="#/admin/payments/approvals"><span><AdminIcon node="18:2541" name="imgIconCard" /></span><div><strong>Review payment proofs</strong><small>{billing.pending.length} to review</small></div></a><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('billing')}><span><AdminIcon node="18:2541" name="imgIconCalendar" /></span><div><strong>Monthly billing settings</strong><small>{'Due dates, automatic posting and run history'}</small></div></button><button className="admin-attention-link admin-link-button" onClick={() => setSettingsDialog('reports')}><span><AdminIcon node="18:2541" name="imgIconFile" /></span><div><strong>Export collections report</strong><small>CSV spreadsheet</small></div></button></section></div><div className="admin-section-heading"><h2>Resident balances · {periodLabel(billing.period)}</h2></div><AdminTable columns={['Resident', 'Room', 'Charges', 'Approved', 'Balance']} rows={billing.balances.map(bill => ({ key: bill.resident.id, cells: [<a href={`#/admin/residents/${bill.resident.id}`}>{bill.resident.fullName}</a>, bill.resident.room, <div>{money(bill.total)}<small>Agreed monthly: {money(bill.agreedMonthly)}{bill.posted?' / Bill posted':' / No bill posted'}</small></div>, money(bill.paid), money(bill.balance)] }))} />{settingsDialog && <SettingsDialog kind={settingsDialog} onClose={() => setSettingsDialog(null)} onSaved={message => { setSettingsDialog(null); setNotice(message) }} />}</AdminLayout>
}
