import { getWorkspaceSession, refreshPaymentRecords } from '../../app/workspaceSession'
import type { MonthlyBill } from '../../app/workspaceSession'
import { useEffect, useState } from 'react'
import ResidentLayout from '../resident/ResidentLayout'
import './Billing.css'
import './LivePayments.css'
import ResidentDialog from '../../shared/ResidentDialog'
import PostedBills from './PostedBills'
import ReportPaymentDialog from './ReportPaymentDialog'
import { paymentDateLabel } from './paymentApi'
import { getBillingSummary, getPaymentChannel, money, paymentChannels, savePaymentChannel } from '../resident/residentData'
import type { PaymentChannel } from '../resident/residentData'
import { useWorkspaceData } from '../../shared/workspaceStore'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import NavigationRegion from '../../shared/NavigationRegion'

const asset = (name: string) => `./assets/dashboard/${name}`
const historyHref = '#/resident/payments/history'

const billingCenter = [
  {
    title: 'Upcoming payments',
    description: 'See when your next rent is due.',
    icon: 'billing-calendar.svg',
    action: 'upcoming',
  },
  {
    title: 'Payment history',
    description: 'Browse and download receipts.',
    icon: 'billing-file.svg',
    href: historyHref,
  },
  {
    title: 'Payment methods',
    description: 'Manage your preferred channels.',
    icon: 'icon-wallet-service.svg',
    action: 'methods',
  },
] as const

function statementStatus(summary: ReturnType<typeof getBillingSummary>, unavailable: boolean) {
  if (unavailable) return { label: 'Billing unavailable', tone: 'error' }
  if (!summary.featuredBill) return { label: 'No bill posted yet', tone: 'blue' }
  if (summary.balance === 0) return { label: 'All posted bills paid', tone: 'success' }
  if (summary.dueState === 'overdue') return { label: 'Overdue', tone: 'error' }
  if (summary.dueState === 'grace') return { label: 'Grace period', tone: 'warning' }
  if (summary.featuredBill.bill_status === 'PARTIAL') return { label: 'Partially paid', tone: 'blue' }
  return { label: summary.dueState === 'today' ? 'Due today' : 'Payment due', tone: 'warning' }
}

export default function BillingPayments() {
  const [notice, setNotice] = useState('')
  const workspace = useWorkspaceData(getWorkspaceSession)
  const summary = useWorkspaceData(getBillingSummary)
  const bill = summary.featuredBill
  const unavailable = !!workspace?.paymentError
  const status = statementStatus(summary, unavailable)
  const [reportBill, setReportBill] = useState<MonthlyBill>()
  const [refreshing, setRefreshing] = useState(false)
  const channel = useWorkspaceData(getPaymentChannel)
  const [selectedChannel, setSelectedChannel] = useState<PaymentChannel>(channel)
  const [panel, setPanel] = useState<'upcoming' | 'methods' | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    document.title = 'Payments & billing | Haruhay'
  }, [])

  function openPaymentDetails(action: 'upcoming' | 'methods') {
    setSelectedChannel(channel)
    setError('')
    setPanel(action)
  }

  async function refreshBilling() {
    setRefreshing(true)
    try { await refreshPaymentRecords(); setNotice('Billing records refreshed.') }
    catch (failure) { setNotice(failure instanceof Error ? failure.message : 'Could not refresh billing.') }
    finally { setRefreshing(false) }
  }

  const waiting = bill
    ? workspace?.payments.filter(payment => payment.bill_id === bill.id && payment.status === 'PENDING').length ?? 0
    : 0
  const totalLabel = bill || unavailable ? 'Total outstanding' : 'Agreed monthly charges'
  const agreementAmount = summary.hasConfirmedRent ? money(summary.agreedMonthly) : 'To be confirmed'
  const totalAmount = unavailable ? 'Unavailable' : bill ? money(summary.balance) : agreementAmount
  let detail = 'Your next bill will appear here when your property posts it.'
  if (unavailable) detail = workspace?.paymentError || 'Billing records could not be loaded.'
  else if (bill) {
    if (summary.balance === 0) detail = 'Your posted balance is settled.'
    else if (summary.dueState === 'grace') detail = `${summary.period} bill · ${summary.timing}`
    else detail = `${summary.period} bill ${summary.dueState === 'overdue' ? 'was due' : 'due'} ${paymentDateLabel(bill.due_date)}`
  }

  return <ResidentLayout
    activeSection="Payments"
    breadcrumb="Payments"
    notice={notice}
    onNotice={setNotice}
    onDismissNotice={() => setNotice('')}
  >
    <div className="resident-content billing-content">
      <header className="resident-page-heading">
        <span>MONTHLY DUES</span>
        <div className="billing-heading-actions">
          <h1>Payments &amp; billing</h1>
          {!unavailable && <button className="admin-secondary" type="button" disabled={refreshing || workspace?.billingLoading} onClick={() => void refreshBilling()}>
            {refreshing ? 'Refreshing…' : 'Refresh billing'}
          </button>}
        </div>
        <p>Review your bills and report payments made outside Haruhay.</p>
      </header>

      {workspace?.billingLoading ? <div className="billing-loading"><LoadingSkeleton variant="dashboard" label="Loading billing records" /></div> : <>
      <section className="billing-overview" aria-label="Billing overview" aria-busy={refreshing}>
        <article className="billing-balance" aria-labelledby="billing-statement-title">
          <div className="billing-statement-header">
            <span className="billing-statement-icon"><img src={asset('billing-file.svg')} width="26" height="26" alt="" /></span>
            <span className="editorial-label" data-tone={status.tone}>{status.label}</span>
          </div>
          <div className="billing-statement-amount">
            <h2 id="billing-statement-title">{totalLabel}</h2>
            <strong>{totalAmount}</strong>
            {!unavailable && bill && <small>Across your posted bills</small>}
          </div>
          <p role={unavailable ? 'alert' : undefined}>{detail}</p>
          {!unavailable && waiting > 0 && <p className="billing-review-note">
            <strong>Waiting for verification</strong> · {waiting} {waiting === 1 ? 'report' : 'reports'} for the {summary.period} bill. The balance updates after verification.
          </p>}
          <div className="billing-statement-action">
            {unavailable ? <button type="button" className="admin-primary" disabled={refreshing} onClick={() => void refreshBilling()}>
              {refreshing ? 'Refreshing…' : 'Retry billing'}
            </button> : bill && bill.balance > 0
              ? <button className="admin-primary" type="button" onClick={() => setReportBill(bill)}>Report a payment</button>
              : !bill && summary.hasAgreement
                ? <a className="admin-secondary" href="#/resident/profile">View my profile</a>
                : <a className="admin-secondary" href={historyHref}>View payment history</a>}
          </div>
        </article>

        <article className="billing-breakdown">
          <h2>{bill || unavailable ? 'Bill breakdown' : 'Agreed monthly breakdown'}</h2>
          {unavailable ? <p className="billing-breakdown-context">Refresh billing to see the latest verified amounts.</p> : <>
            {bill && <p className="billing-breakdown-context">{summary.period} · {bill.property_name} · {bill.room_label}</p>}
            <dl>
              <div><dt>Monthly rent</dt><dd>{bill || summary.hasConfirmedRent ? money(summary.rent) : 'To be confirmed'}</dd></div>
              <div><dt>Fixed monthly charges</dt><dd>{bill || summary.hasAgreement ? money(summary.utilities) : 'Unavailable'}</dd></div>
              {bill && <>
                <div><dt>Bill amount</dt><dd>{money(bill.total)}</dd></div>
                <div><dt>Verified payments applied</dt><dd>{money(bill.paid)}</dd></div>
                <div className="billing-breakdown-total"><dt>Remaining on this bill</dt><dd>{money(bill.balance)}</dd></div>
              </>}
            </dl>
            {!bill && summary.variableCharges && <p className="billing-breakdown-context">Metered charges are confirmed separately.</p>}
          </>}
        </article>
      </section>

      <PostedBills onReport={setReportBill} />
      </>}
      <section className="billing-center" aria-labelledby="billing-center-title">
        <div className="billing-section-heading">
          <h2 id="billing-center-title">Your billing center</h2>
        </div>

        <div className="billing-center-grid">
          {billingCenter.map(item => {
            const content = <>
              <span className="billing-center-icon"><img src={asset(item.icon)} width="26" height="26" alt="" /></span>
              <strong>{item.title}</strong>
              <span>{item.description}</span>
            </>

            return 'href' in item
              ? <a className="billing-center-card" href={item.href} key={item.title}>{content}</a>
              : <button className="billing-center-card" type="button" onClick={() => openPaymentDetails(item.action)} key={item.title}>{content}</button>
          })}
        </div>
      </section>
    </div>
    {reportBill && <ReportPaymentDialog bill={reportBill} onClose={() => setReportBill(undefined)} onSaved={async () => {
      try { await refreshPaymentRecords(); setNotice('Payment report saved.') }
      catch { setNotice('Payment report saved. Refresh billing to see the latest records.') }
    }} />}
    {panel && <ResidentDialog footerNote={'Posted bills are saved property records. This app does not process payments.'} title={panel === 'upcoming' ? 'Upcoming payments' : 'Payment methods'} eyebrow="MONTHLY DUES" onClose={() => setPanel(null)}>
      <NavigationRegion step={0} variant="detail" label="Loading billing information">
      {panel === 'upcoming' ? <><div className="dialog-body">
        <p><strong>{totalLabel} · {totalAmount}</strong></p><p>{detail}</p>
        {!unavailable && bill && <p>Remaining on the {summary.period} bill: {money(bill.balance)}.</p>}
        <p>Preferred channel: {channel}. Confirm payment instructions with your property owner.</p>
        <a href={historyHref} onClick={() => setPanel(null)}>View payment history</a>
      </div><button className="dialog-primary" onClick={() => setPanel(null)}>Done</button></> : <form onSubmit={event => { event.preventDefault(); try { savePaymentChannel(selectedChannel); setPanel(null); setNotice('Preferred payment channel saved locally.') } catch (error) { setError(error instanceof Error ? error.message : 'Could not save your preference.') } }}>
        <div className="dialog-body"><p>Choose your preferred channel. Only the channel name is stored; no account or financial details are collected.</p><fieldset><legend>Preferred payment channel</legend>{paymentChannels.map(value => <label className="dialog-choice" key={value}><input type="radio" name="channel" value={value} checked={selectedChannel === value} onChange={() => setSelectedChannel(value)} />{value}</label>)}</fieldset><p>Confirm actual payment instructions with the front desk.</p></div>
        {error && <p className="dialog-error" role="alert">{error}</p>}<button className="dialog-primary">Save preference</button>
      </form>}
      </NavigationRegion>
    </ResidentDialog>}
  </ResidentLayout>
}
