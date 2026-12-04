import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import AdminLayout from '../owner/AdminLayout'
import { AdminHeading, AdminMetrics, AdminStatus, AdminTable } from '../owner/AdminUI'
import ResidentLayout from '../resident/ResidentLayout'
import ResidentDialog from '../../shared/ResidentDialog'
import LiveMaintenanceDetail from './LiveMaintenanceDetail'
import MaintenanceReport from './MaintenanceReport'
import MaintenanceNotifications from './MaintenanceNotifications'
import { NotificationButton } from '../notifications/ResidentInbox'
import PropertyStaffRoster from '../settings/PropertyStaffRoster'
import { downloadCsv, useWorkspaceData } from '../../shared/workspaceStore'
import { getWorkspaceSession } from '../../app/workspaceSession'
import { philippineTime } from '../visitors/visitorApi'
import { isArchived, maintenancePriority, maintenanceSnapshot, maintenanceStatus, refreshMaintenance, ticketPath, ticketTitle } from './maintenanceApi'
import type { LiveTicket, MaintenanceRole } from './maintenanceApi'
import StaffWorkspace from '../../shared/StaffWorkspace'
import { useListReturn } from '../../shared/useListReturn'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import NavigationRegion from '../../shared/NavigationRegion'
import './Maintenance.css'
import './LiveMaintenance.css'

const jobStatusOrder: Record<LiveTicket['status'], number> = {
  IN_PROGRESS: 0, ASSIGNED: 1, SUBMITTED: 2, READY: 3, CLOSED: 4, CANCELLED: 5,
}
const jobPriorityOrder: Record<LiveTicket['priority'], number> = { CRITICAL: 0, HIGH: 1, ROUTINE: 2 }

function reportedAge(value: string) {
  const elapsed = Math.max(0, Date.now() - Date.parse(value))
  const minutes = Math.floor(elapsed / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' hr ago'
  const days = Math.floor(minutes / 1440)
  return days + (days === 1 ? ' day ago' : ' days ago')
}

export default function LiveMaintenance({ role, id, report }: { role: MaintenanceRole; id?: string; report?: boolean }) {
  const [notice, setNotice] = useState('')
  let content: ReactNode
  if (report) content = <MaintenanceReport />
  else if (id !== undefined) content = <LiveMaintenanceDetail id={id} role={role} setNotice={setNotice} />
  else content = <TicketList role={role} />
  if (role === 'owner') return <AdminLayout active="Maintenance" node={id !== undefined ? '18:2308' : '18:2184'} notice={notice} onDismissNotice={() => setNotice('')}>
    <div className="maintenance-live">{content}</div>
  </AdminLayout>
  if (role === 'technician') return <TechnicianFrame notice={notice} setNotice={setNotice}>{content}</TechnicianFrame>
  return <ResidentLayout activeSection="Maintenance" breadcrumb="Maintenance" notice={notice} onNotice={setNotice} onDismissNotice={() => setNotice('')}>
    <div className="resident-content maintenance-content maintenance-live">{content}</div>
  </ResidentLayout>
}

function TechnicianFrame({ children, notice, setNotice }: { children: ReactNode; notice: string; setNotice: (message: string) => void }) {
  const [notifications, setNotifications] = useState(false)
  const { notices } = useWorkspaceData(maintenanceSnapshot)
  const unread = notices.filter(notice => !notice.read_at).length
  useEffect(() => { document.title = 'Maintenance jobs | Haruhay' }, [])
  return <StaffWorkspace title="Technician workspace" home={ticketPath('technician')} section="Assigned jobs" notice={notice} onNotice={setNotice}
    actions={<NotificationButton count={unread} onOpen={() => setNotifications(true)} />}>
    <div className="maintenance-live">{children}</div>
    {notifications && <ResidentDialog title="Notifications" footerNote="" onClose={() => setNotifications(false)}>
      <MaintenanceNotifications role="technician" onNavigate={() => setNotifications(false)} />
    </ResidentDialog>}
  </StaffWorkspace>
}

function TicketList({ role }: { role: MaintenanceRole }) {
  const { tickets, error, loaded } = useWorkspaceData(maintenanceSnapshot)
  const owner = role === 'owner'
  const technician = role === 'technician'
  const { view: { filter, query, property }, setView, remember } = useListReturn('repairs-' + role, {
    filter: owner ? 'Needs assignment' : technician ? 'All' : 'Active', query: '', property: '',
  })
  const [queueStep, setQueueStep] = useState<number | null>(null)
  function selectQueue(option: string) {
    if (filter === option) return
    setView(previous => ({ ...previous, filter: option }))
    setQueueStep(step => (step ?? 0) + 1)
  }
  const setQuery = (query: string) => setView(previous => ({ ...previous, query }))
  const setProperty = (property: string) => setView(previous => ({ ...previous, property }))
  const [staffOpen, setStaffOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const initialLoading = !loaded && !error
  const properties = getWorkspaceSession()?.properties ?? []
  const scoped = tickets.filter(ticket => !property || ticket.property_id === property)
  const open = scoped.filter(ticket => !isArchived(ticket))
  const awaiting = open.filter(ticket => ticket.status === 'READY')
  const unassigned = open.filter(ticket => ticket.needs_assignment)
  const urgent = open.filter(ticket => ticket.priority !== 'ROUTINE')
  const filters = owner ? ['Needs assignment', 'All', 'Urgent', 'In progress', 'Awaiting confirmation', 'History']
    : technician ? ['All', 'Assigned', 'In progress', 'Awaiting confirmation'] : ['Active', 'Awaiting confirmation', 'History']
  const visible = scoped.filter(ticket => {
    const matches = filter === 'Needs assignment' ? ticket.needs_assignment
      : filter === 'Urgent' ? ticket.priority !== 'ROUTINE' && !isArchived(ticket)
        : filter === 'History' ? isArchived(ticket)
          : filter === 'In progress' ? ticket.status === 'IN_PROGRESS'
            : filter === 'Assigned' ? ticket.status === 'ASSIGNED'
              : filter === 'Awaiting confirmation' ? ticket.status === 'READY'
                : filter === 'Active' ? !isArchived(ticket) : true
    return matches && [ticket.ticket_number, ticket.description, ticket.category_label, ticket.location, ticket.property_name, ticket.technician_name, ticket.resident_name]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  if (technician) visible.sort((a, b) =>
    jobStatusOrder[a.status] - jobStatusOrder[b.status] ||
    jobPriorityOrder[a.priority] - jobPriorityOrder[b.priority] ||
    a.submitted_at.localeCompare(b.submitted_at),
  )
  const nextJob = technician && filter === 'All' && !query.trim()
    ? visible.find(ticket => ticket.status === 'ASSIGNED' || ticket.status === 'IN_PROGRESS')
    : undefined
  async function refresh() {
    setRefreshing(true)
    await refreshMaintenance()
    setRefreshing(false)
  }
  return <>
    <AdminHeading eyebrow={owner ? 'Repair operations' : technician ? 'Technician workspace' : 'Repair and care'} title={owner ? 'Maintenance queue' : technician ? 'Assigned jobs' : 'Maintenance tickets'}
      description={owner ? 'Assign, prioritize and track repairs for your properties.' : technician ? 'Find your next repair and post progress from its job record.' : 'Report an issue and follow your repairs.'}
      action={owner ? <button className="admin-secondary" onClick={() => setStaffOpen(true)}>Manage technicians</button>
        : !technician && <a className="admin-primary" href={ticketPath(role) + '/new'}>Report an issue</a>} />
    {initialLoading ? <LoadingSkeleton variant="list" label="Loading maintenance tickets" /> : <>
    {owner ? <AdminMetrics node="18:2184" items={[
      { value: unassigned.length, label: 'Needs assignment', icon: 'imgIconTicket' },
      { value: urgent.length, label: 'Urgent issues', icon: 'imgIconZap', tone: 'red' },
      { value: awaiting.length, label: 'Awaiting confirmation', icon: 'imgIconCheck', tone: 'mint' },
    ]} /> : !technician && <section className="maintenance-summary" aria-label="Maintenance summary">
      {[
        { label: 'Active requests', value: open.length, icon: 'icon-ticket-metric.svg' },
        { label: 'In progress', value: open.filter(ticket => ticket.status === 'IN_PROGRESS').length, icon: 'maintenance-clock-metric.svg' },
        { label: 'Awaiting confirmation', value: awaiting.length, icon: 'maintenance-check-metric.svg', attention: awaiting.length > 0 },
      ].map(metric => <article className="maintenance-metric-card" key={metric.label} data-attention={metric.attention || undefined}><span className="resident-card-icon"><img width="24" height="24" src={'./assets/dashboard/' + metric.icon} alt="" /></span><strong>{metric.value}</strong><span>{metric.label}</span></article>)}
    </section>}
    <section className={`maintenance-list${technician ? ' maintenance-jobs-list' : ''}`} aria-labelledby="maintenance-queue-heading" aria-busy={refreshing}>
      {technician ? <h2 id="maintenance-queue-heading" className="visually-hidden">Job queue</h2> : <div className="admin-section-heading">
        <h2 id="maintenance-queue-heading">{filter === 'History' ? 'Maintenance history' : owner ? 'Maintenance requests' : 'My requests'}</h2>
        {owner && visible.length > 0 && <button className="admin-link-button" onClick={() => downloadCsv('maintenance-requests.csv', [
          ['Ticket', 'Property', 'Location', 'Category', 'Issue', 'Priority', 'Status'],
          ...visible.map(ticket => [ticket.ticket_number, ticket.property_name, ticket.location, ticket.category_label, ticket.description, maintenancePriority[ticket.priority], maintenanceStatus[ticket.status]]),
        ])}>Export CSV</button>}
      </div>}
      <div className="admin-tabs" aria-label="Ticket queues">{filters.map(option => <button type="button" key={option} aria-pressed={filter === option} className={filter === option ? 'active' : ''} onClick={() => selectQueue(option)}>{option}</button>)}</div>
      <div className="admin-toolbar maintenance-live-toolbar">
        <label>{technician ? 'Search jobs' : 'Search tickets'}<input type="search" placeholder="Issue, ticket number or location" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {owner && properties.length > 1 && <label>Property<select value={property} onChange={event => setProperty(event.target.value)}>
          <option value="">All properties</option>{properties.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>}
        <div className="maintenance-inline-actions">
          {(query || property) && <button className="admin-secondary" onClick={() => { setQuery(''); setProperty('') }}>Clear filters</button>}
          <button className="admin-secondary" disabled={refreshing} onClick={() => void refresh()}>Refresh tickets</button>
        </div>
      </div>
      <NavigationRegion step={queueStep} variant="list" label="Loading maintenance queue">
      {error && <p className="ux-status" data-tone="error" role="alert">{error}</p>}
      <p className="ux-results-count" role="status">{technician && error && !visible.length ? 'Job count unavailable' : `${visible.length} ${technician ? (visible.length === 1 ? 'job' : 'jobs') : (visible.length === 1 ? 'ticket' : 'tickets')}`}</p>
      {technician && visible.length > 0 ? <ul className="admin-panel maintenance-staff-jobs">
        {visible.map(ticket => <li key={ticket.id} data-next={ticket.id === nextJob?.id || undefined}>
          <div>
            {ticket.id === nextJob?.id && <span className="maintenance-next-label">Up next</span>}
            <strong>{ticketTitle(ticket)}</strong>
            <small>{[ticket.property_name, ticket.location, ticket.category_label, ticket.ticket_number].filter(Boolean).join(' · ')}</small>
          </div>
          <div className="maintenance-ticket-status">
            <AdminStatus>{maintenanceStatus[ticket.status]}</AdminStatus>
            {ticket.priority !== 'ROUTINE' && <AdminStatus>{maintenancePriority[ticket.priority]}</AdminStatus>}
          </div>
          <a className={ticket.id === nextJob?.id ? 'admin-primary' : 'admin-secondary'} href={ticketPath(role, ticket.id)} onClick={remember}
            aria-label={`${ticket.status === 'IN_PROGRESS' ? 'Open progress' : 'Open job'} ${ticket.ticket_number}`}>{ticket.status === 'IN_PROGRESS' ? 'Open progress' : 'Open job'}</a>
        </li>)}
      </ul> : technician ? <div className="admin-panel maintenance-jobs-empty">
        <h3>{error ? 'Assigned jobs unavailable' : tickets.length ? 'No jobs match these filters' : 'No jobs assigned yet'}</h3>
        <p>{error ? 'Refresh tickets to try loading your jobs again.' : tickets.length ? 'Change the status filter or try a different search.' : 'New repairs will appear here when an owner assigns them to you.'}</p>
        {(filter !== 'All' || query) && <button type="button" className="admin-secondary" onClick={() => setView(previous => ({ ...previous, filter: 'All', query: '' }))}>Show all jobs</button>}
      </div> : <AdminTable columns={['Issue', 'Ticket', 'Location', 'Status']} rows={visible.map(ticket => ({
        key: ticket.id,
        cells: [
          <div className="maintenance-issue-cell"><a href={ticketPath(role, ticket.id)} onClick={remember}>{ticketTitle(ticket)}</a><small>{ticket.category_label}</small></div>,
          <div className="maintenance-issue-cell">{ticket.ticket_number}<small><time dateTime={ticket.submitted_at} title={philippineTime(ticket.submitted_at) + ' PHT'}>{reportedAge(ticket.submitted_at)}</time></small></div>,
          <div className="maintenance-issue-cell">{ticket.location}<small>{ticket.property_name}{owner && ticket.technician_name ? ' · ' + ticket.technician_name : ''}</small></div>,
          <div className="maintenance-ticket-status"><AdminStatus>{maintenanceStatus[ticket.status]}</AdminStatus>{(owner || ticket.priority !== 'ROUTINE') && <AdminStatus>{maintenancePriority[ticket.priority]}</AdminStatus>}</div>,
        ],
      }))} empty={error ? 'Ticket records could not be refreshed.' : filter === 'Needs assignment' ? 'No requests need assignment.' : filter === 'History' ? 'No closed or cancelled tickets match your filters.' : 'No maintenance tickets match your filters.'} />}
      </NavigationRegion>
    </section>
    </>}
    {staffOpen && <StaffManager onClose={() => setStaffOpen(false)} />}
  </>
}

function StaffManager({ onClose }: { onClose: () => void }) {
  const properties = getWorkspaceSession()?.properties ?? []
  const [property, setProperty] = useState(properties[0]?.id || '')
  const [busy, setBusy] = useState(false)
  return <ResidentDialog title="Manage technicians" busy={busy} onClose={onClose} footerNote="">
    {properties.length === 0 ? <p>Create a property before adding technicians.</p> : <>
      <label className="maintenance-staff-property">Property<select value={property} disabled={busy} onChange={event => setProperty(event.target.value)}>
        {properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <PropertyStaffRoster key={property} property={property} kind="technician" busy={busy} setBusy={setBusy} onUpdated={() => void refreshMaintenance()} />
    </>}
  </ResidentDialog>
}
