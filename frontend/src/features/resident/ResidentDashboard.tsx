import { useEffect, useState } from 'react'
import { getWorkspaceSession } from '../../app/workspaceSession'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { useHoldingState } from '../holding/holdingData'
import { getMaintenanceTickets } from '../maintenance/maintenanceData'
import { maintenanceSnapshot, ticketPath, ticketTitle } from '../maintenance/maintenanceApi'
import { getCurrentResident } from '../owner/residentsData'
import { liveVisitorRecords, visitLabel } from '../visitors/visitorApi'
import ResidentLayout from './ResidentLayout'
import ResidentTools from './ResidentTools'
import { ResidentTransferOffers } from './ResidentTenancy'
import { getBillingSummary, money } from './residentData'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { WebIcon } from '../../shared/WebIcon'
import { useRecordHighlights } from '../../shared/useRecordHighlights'

export default function ResidentDashboard() {
  const { state: holding, loadError: holdingError, loading: holdingLoading } = useHoldingState()
  const [notice, setNotice] = useState('')
  const [servicesOpen, setServicesOpen] = useState(false)
  const live = useWorkspaceData(getWorkspaceSession)
  const tickets = useWorkspaceData(getMaintenanceTickets).filter(ticket => ticket.status !== 'Resolved')
  const bill = useWorkspaceData(getBillingSummary)
  const visits = useWorkspaceData(liveVisitorRecords)
  const maintenance = useWorkspaceData(maintenanceSnapshot)
  const repair = maintenance.tickets.find(ticket => ticket.status === 'READY' && ticket.resident_can_update)
  const loading = live?.billingLoading || holdingLoading || (!maintenance.loaded && !maintenance.error)
  const readyVisit = visits.find(visit => visit.display_status === 'EXPECTED')
  const visit = readyVisit ?? visits[0]
  const resident = useWorkspaceData(getCurrentResident)
  const terms = live?.applications.find(stay => stay.tenancy_status === 'ACTIVE')?.tenancy_offer?.terms
  const pickupCount = holding.items.filter(item => item.status === 'Ready').length
  const readyItem = holding.items.find(item => item.status === 'Ready')
  const ticket = tickets[0]
  const activity = useRecordHighlights(live?.account.id, loading ? null : new Map([
    ['repairs', JSON.stringify([ticket?.id, ticket?.workflowStatus])],
    ['holding', JSON.stringify([readyItem?.id, pickupCount])],
    ['visitors', JSON.stringify([visit?.id, visit?.display_status])],
  ]))
  const nextBill = bill.featuredBill
  const due = !live?.paymentError && nextBill && nextBill.balance > 0
  const nextAction = due ? {
    title: 'Your next bill', text: `Remaining on your bill after ${money(Math.max(0, Number(nextBill.total) - Number(nextBill.balance)))} in verified payments.`,
    label: 'View bill', href: '#/resident/payments',
  } : repair ? {
    title: 'Confirm your repair', text: ticketTitle(repair) + ' is ready for your confirmation.', label: 'Review repair', href: ticketPath('resident', repair.id),
  } : readyItem ? {
    title: 'Ready for pickup', text: pickupCount === 1 ? readyItem.description + ' · Shelf ' + readyItem.slot : pickupCount + ' packages waiting at the front desk.',
    label: 'View packages', href: '#/resident/holding-station',
  } : readyVisit ? {
    title: 'Your guest pass is ready', text: readyVisit.full_name, label: 'View visit', href: '#/resident/logbook?visit=' + encodeURIComponent(readyVisit.id),
  } : null
  const roomNumber = resident.room.replace(/^room\s+/i, '') || resident.room
  const firstName = live?.account.nickname || resident.fullName.trim().split(/\s+/u)[0]
  useEffect(() => { document.title = 'Resident dashboard | Haruhay' }, [])

  return <ResidentLayout activeSection="Dashboard" breadcrumb="Home" notice={notice} onNotice={setNotice} onDismissNotice={() => setNotice('')}>
    <div className="resident-content editorial-home-content" ref={activity}>
      <header className="resident-page-heading editorial-resident-welcome editorial-overview-header">
        <div>
          {resident.property && <p className="editorial-property-name">{resident.property}</p>}
          <h1>{firstName ? 'Welcome home, ' + firstName + '.' : 'Welcome home'}</h1>
          <p>Here’s what needs your attention today.</p>
        </div>
        {roomNumber && <div className="editorial-room-plaque" data-long-label={roomNumber.length > 6 || undefined}>
          <span>Room</span><strong>{roomNumber}</strong>
        </div>}
      </header>
      <ResidentTransferOffers />
      {loading ? <div className="editorial-dashboard-loading"><LoadingSkeleton variant="dashboard" label="Loading your dashboard" /></div>
      : <div className="editorial-dashboard editorial-resident-dashboard">
        <div className="editorial-resident-main">
          <section className="admin-panel editorial-next-task" data-actionable={Boolean(nextAction)}>
            {!nextAction && !live?.paymentError && !holdingError && <span className="editorial-label" data-tone="success">Up to date</span>}
            <div className="editorial-feature-heading">
              <h2 className="web-icon-label">
                {nextAction && <WebIcon name={due ? 'wallet' : repair ? 'repair' : readyItem ? 'parcel' : 'logbook'} tile />}
                {nextAction?.title ?? (live?.paymentError || holdingError ? 'Latest updates' : 'You’re all caught up')}
              </h2>
              {due && <span className="editorial-label" data-tone="warning">{bill.dueState === 'due' ? 'Due ' + bill.dueLabel : bill.timing}</span>}
            </div>
            {due && <>
              <p className="editorial-bill-period">{bill.period}</p>
              <strong className="editorial-balance">{money(nextBill.balance)}</strong>
            </>}
            {nextAction && <><p>{nextAction.text}</p>
              <a className="admin-primary" href={nextAction.href}>{nextAction.label}</a></>}
            {live?.paymentError ? <p role="alert">{live.paymentError} <a href="#/resident/payments">Open billing</a></p>
              : !nextAction && <p>{bill.posted ? 'All posted bills are paid.' : 'There are no posted bills yet.'} New bills and due dates will appear here. <a href="#/resident/payments">View billing history</a></p>}
          </section>
          <section className={readyItem || ticket || visit || maintenance.error || holdingError ? 'editorial-dashboard-activity' : 'admin-panel editorial-dashboard-activity'}>
            <h2>Recent activity</h2>
            {readyItem || ticket || visit || maintenance.error || holdingError ? <ul className="editorial-activity-list">
              {(readyItem || holdingError) && <li data-live-record="holding"><a className="editorial-activity-row" href="#/resident/holding-station">
                <div className="web-icon-label"><WebIcon name="parcel" tile /><div><h3>Holding Station</h3><p>{holdingError || (readyItem ? readyItem.description + ' · Shelf ' + readyItem.slot : '')}</p></div></div>
                <strong>{pickupCount > 1 ? pickupCount + ' ready' : readyItem ? 'Ready' : 'View packages'}</strong>
              </a></li>}
              {(ticket || maintenance.error) && <li data-live-record="repairs"><a className="editorial-activity-row" href={ticket ? ticketPath('resident', ticket.id) : '#/resident/maintenance'}>
                <div className="web-icon-label"><WebIcon name="repair" tile /><div><h3>Repairs</h3><p>{maintenance.error || ticket?.title}</p></div></div>
                <strong>{ticket?.workflowStatus || 'View repairs'}</strong>
              </a></li>}
              {visit && <li data-live-record="visitors"><a className="editorial-activity-row" href={'#/resident/logbook?visit=' + encodeURIComponent(visit.id)}>
                <div className="web-icon-label"><WebIcon name="logbook" tile /><div><h3>Visitors</h3><p>{visit.full_name}</p></div></div><strong>{visitLabel(visit)}</strong>
              </a></li>}
            </ul> : <p>No new parcel, repair, or visitor updates.</p>}
          </section>
        </div>
        <section className="admin-panel editorial-stay">
          <h2 className="web-icon-label"><WebIcon name="property" tile />Your stay</h2>
          <dl>
            <div><dt>Property</dt><dd>{resident.property || '—'}</dd></div>
            <div><dt>Room</dt><dd>{resident.room || '—'}</dd></div>
            <div><dt>Stay</dt><dd>Active</dd></div>
          </dl>
          {terms?.house_rules && <section className="editorial-stay-rules"><h3>House rules</h3><p className="room-multiline">{terms.house_rules}</p></section>}
        </section>
      </div>}
      <button className="ux-quiet" type="button" onClick={() => setServicesOpen(true)}>All services</button>
    </div>
    {servicesOpen && <ResidentTools onClose={() => setServicesOpen(false)} />}
  </ResidentLayout>
}
