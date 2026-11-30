import { useEffect, useState } from 'react'
import { getWorkspaceSession } from '../../app/workspaceSession'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { useHoldingState } from '../holding/holdingData'
import { getMaintenanceTickets } from '../maintenance/maintenanceData'
import { getCurrentResident } from '../owner/residentsData'
import { liveVisitorRecords, visitLabel } from '../visitors/visitorApi'
import ResidentLayout from './ResidentLayout'
import ResidentTools from './ResidentTools'
import { ResidentTransferOffers } from './ResidentTenancy'
import { getBillingSummary, money } from './residentData'

const services = [
  { title: 'Payments', description: 'Bills, payments and receipts', icon: 'icon-wallet-service.svg', href: '#/resident/payments' },
  { title: 'Maintenance', description: 'Report a repair or track a request', icon: 'icon-wrench-service.svg', href: '#/resident/maintenance' },
  { title: 'Logbook', description: 'Guest passes and access history', icon: 'icon-book-service.svg', href: '#/resident/logbook' },
  { title: 'Holding Station', description: 'Packages at the front desk', icon: 'icon-box-service.svg', href: '#/resident/holding-station' },
]

export default function ResidentDashboard() {
  const { state: holding, loadError: holdingError } = useHoldingState()
  const [notice, setNotice] = useState('')
  const [servicesOpen, setServicesOpen] = useState(false)
  const live = useWorkspaceData(getWorkspaceSession)
  const tickets = useWorkspaceData(getMaintenanceTickets).filter(ticket => ticket.status !== 'Resolved')
  const bill = useWorkspaceData(getBillingSummary)
  const visit = useWorkspaceData(liveVisitorRecords)[0]
  const resident = useWorkspaceData(getCurrentResident)
  const terms = live?.applications.find(stay => stay.tenancy_status === 'ACTIVE')?.tenancy_offer?.terms
  const pickupCount = holding.items.filter(item => item.status === 'Ready').length
  const readyItem = holding.items.find(item => item.status === 'Ready')
  const due = bill.posted && bill.balance > 0
  const showPickup = !due && pickupCount > 0
  const roomNumber = resident.room.replace(/^room\s+/i, '') || resident.room
  const firstName = live?.account.nickname || resident.fullName.trim().split(/\s+/u)[0]
  useEffect(() => { document.title = 'Resident dashboard | Haruhay' }, [])

  return <ResidentLayout activeSection="Dashboard" breadcrumb="Dashboard" notice={notice} onNotice={setNotice} onDismissNotice={() => setNotice('')}>
    <div className="resident-content">
      <header className="resident-page-heading editorial-resident-welcome">
        <div>
          {resident.property && <p className="editorial-property-name">{resident.property}</p>}
          <h1>{firstName ? 'Welcome home, ' + firstName + '!' : 'Welcome home'}</h1>
          <p>Manage your stay and keep track of what’s happening at home.</p>
        </div>
        {roomNumber && <div className="editorial-room-plaque"><span>Room</span><strong>{roomNumber}</strong></div>}
      </header>
      <ResidentTransferOffers />
      <div className="editorial-dashboard editorial-resident-dashboard">
        <div className="editorial-resident-main">
          <section className="admin-panel editorial-next-task">
            <h2>{due ? 'Next up: your bill' : showPickup ? 'Ready for pickup' : 'Your next bill'}</h2>
            {live?.paymentError ? <p role="alert">{live.paymentError}</p> : due ? <>
              <span className="editorial-label" data-tone="warning">Due {bill.dueLabel}</span>
              <strong className="editorial-balance">{money(bill.balance)}</strong>
              <p>{bill.outstanding > 0 ? 'Total outstanding' : 'Remaining on your ' + bill.period + ' bill'} · {bill.timing}</p>
            </> : <p>{showPickup ? pickupCount + (pickupCount === 1 ? ' item is' : ' items are') + ' waiting at the Holding Station.' : bill.timing}</p>}
            <a className="admin-primary" href={showPickup ? '#/resident/holding-station' : '#/resident/payments'}>{showPickup ? 'View packages' : 'View payments'}</a>
          </section>
          <section className="admin-panel editorial-attention">
            <h2>Recent activity</h2>
            <ul className="editorial-queue">
              <li><div><h3>Maintenance</h3><p>{tickets[0]?.title || 'No open requests'}</p></div>
                <a className={tickets[0] ? 'editorial-label' : ''} data-tone="blue" href={tickets[0] ? '#/resident/maintenance/' + encodeURIComponent(tickets[0].id) : '#/resident/maintenance'}>{tickets[0]?.workflowStatus || 'View repairs'}</a></li>
              <li><div><h3>Holding Station</h3><p>{holdingError || (readyItem ? readyItem.description + ' · Shelf ' + readyItem.slot : 'No packages ready for pickup')}</p></div>
                <a className={pickupCount ? 'editorial-label' : ''} data-tone="success" href="#/resident/holding-station">{pickupCount ? pickupCount + ' ready for pickup' : 'View packages'}</a></li>
              <li><div><h3>Visitors</h3><p>{visit?.full_name || 'No visitor requests yet'}</p></div>
                <a className={visit ? 'editorial-label' : ''} data-tone={visit?.display_status === 'EXPECTED' ? 'success' : 'blue'} href="#/resident/logbook">{visit ? visitLabel(visit) : 'Open logbook'}</a></li>
            </ul>
          </section>
        </div>
        <section className="admin-panel editorial-stay">
          <h2>Your stay</h2>
          <dl>
            <div><dt>Property</dt><dd>{resident.property || '—'}</dd></div>
            <div><dt>Room</dt><dd>{resident.room || '—'}</dd></div>
          </dl>
          {terms?.house_rules && <details><summary>House rules</summary><p className="room-multiline">{terms.house_rules}</p></details>}
          <a href="#/resident/profile">View profile</a>
        </section>
      </div>
      <section className="resident-explore" aria-labelledby="resident-explore-title">
        <div className="resident-section-heading">
          <h2 id="resident-explore-title">Explore Haruhay</h2>
          <button type="button" onClick={() => setServicesOpen(true)}>All services</button>
        </div>
        <div className="resident-service-grid">{services.map(service => <a className="resident-service-card" href={service.href} key={service.title}>
          <span className="resident-card-icon service"><img src={'./assets/dashboard/' + service.icon} width="24" height="24" alt="" /></span>
          <strong>{service.title}</strong><span>{service.description}</span>
        </a>)}</div>
      </section>
    </div>
    {servicesOpen && <ResidentTools mode="services" onClose={() => setServicesOpen(false)} />}
  </ResidentLayout>
}
