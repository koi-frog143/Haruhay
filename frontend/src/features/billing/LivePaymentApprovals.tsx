import { useEffect, useRef, useState } from 'react'
import AdminLayout from '../owner/AdminLayout'
import { AdminHeading, AdminIcon, AdminStatus, AdminTable } from '../owner/AdminUI'
import ResidentDialog from '../../shared/ResidentDialog'
import { money, periodLabel } from './billingData'
import { getWorkspaceSession, refreshPaymentRecords } from '../../app/workspaceSession'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { api, ApiError } from '../auth/registrationApi'
import { paymentDateLabel, paymentMethod, paymentPath, paymentStatus, proofLink, receiptLink, receiptNumber } from './paymentApi'
import type { Payment } from './paymentApi'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { WebIcon } from '../../shared/WebIcon'

export default function LivePaymentApprovals({ residentId, paymentId }: { residentId: string; paymentId: string }) {
  const workspace = useWorkspaceData(getWorkspaceSession)
  const records = (workspace?.payments ?? []).filter(record => !residentId || record.application_id === residentId)
  const [filter, setFilter] = useState<Payment['status'] | ''>(residentId ? '' : 'PENDING')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(paymentId)
  const [notice, setNotice] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const results = useRef<HTMLParagraphElement>(null)
  const visible = records.filter(record => (!filter || record.status === filter) &&
    [record.resident_name, record.property_name, record.reference, record.room_label, record.period, periodLabel(record.period)]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  async function refresh() {
    setRefreshing(true)
    try { await refreshPaymentRecords() }
    catch { /* The workspace publishes a billing refresh error. */ }
    finally { setRefreshing(false) }
  }
  function closeReview() {
    const params = new URLSearchParams(window.location.hash.split('?')[1])
    if (params.has('payment')) {
      params.delete('payment')
      const search = params.toString()
      history.replaceState(history.state, '', '#/admin/payments/approvals' + (search ? '?' + search : ''))
    }
    setSelected('')
  }

  return <AdminLayout active="Billing & payments" node="18:2667" notice={notice} onDismissNotice={() => setNotice('')}>
    <AdminHeading eyebrow="Incoming collections" title="Payment approvals" description="Verify reported payments against your own records."
      action={<button className="admin-secondary" disabled={refreshing} onClick={() => void refresh()}>Refresh payments</button>} />
    <div className="admin-tabs payment-queue-tabs" aria-label="Filter payments">
      {([['PENDING', 'Needs review (' + records.filter(record => record.status === 'PENDING').length + ')'],
        ['APPROVED', 'Approved'], ['DECLINED', 'Declined'], ['REVERSED', 'Reversed'], ['', 'All']] as [Payment['status'] | '', string][])
        .map(([status, label]) => <button key={status} className={filter === status ? 'active' : ''} aria-pressed={filter === status} onClick={() => setFilter(status)}>{label}</button>)}
    </div>
    {residentId && <p><a href="#/admin/payments/approvals">View all residents</a></p>}
    <div className="admin-toolbar payment-queue-toolbar"><label>Search payments<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Resident, reference, or billing month" /></label>
      {query && <button className="admin-secondary" onClick={() => setQuery('')}>Clear search</button>}</div>
    {workspace?.paymentError && <p className="ux-status" data-tone="error" role="alert">{workspace.paymentError}</p>}
    {workspace?.billingLoading ? <LoadingSkeleton variant="list" label="Loading payment reports" /> : <>
    <p ref={results} className="ux-results-count" role="status" tabIndex={-1}>{visible.length} matching payments</p>
    <div className="editorial-review-queue">
    <AdminTable columns={['Resident', 'Room / property', 'Billing month', 'Amount', 'Status', 'Action']} rows={visible.map(payment => ({
      key: payment.id, cells: [
        payment.resident_name, <div>{payment.room_label}<br /><small>{payment.property_name}</small></div>, periodLabel(payment.period), money(payment.amount),
        <div className="payment-state-stack"><AdminStatus>{paymentStatus[payment.status]}</AdminStatus>
          {payment.status === 'PENDING' && payment.duplicate_reference && <small>Possible duplicate reference</small>}</div>,
        <button className="admin-secondary" onClick={() => setSelected(payment.id)}>{payment.status === 'PENDING' ? 'Review payment' : 'View details'}</button>,
      ],
    }))} empty="No payments match this view." />
    <section className="admin-panel payment-live-section"><h2>Before you approve</h2><div className="admin-reported">
      <AdminIcon node="18:2667" name="imgIconShield1" /><p>Check the amount, reference and payment date against your records before approving.</p></div></section>
    </div>
    </>}
    {selected && <ReviewPayment key={selected} id={selected} onClose={closeReview} onSaved={async message => {
      closeReview()
      setNotice(message)
      await refresh()
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) results.current?.focus({ preventScroll: true })
      })
    }} />}
  </AdminLayout>
}

function ReviewPayment({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: (notice: string) => Promise<void> }) {
  const [payment, setPayment] = useState<Payment>()
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const confirmation = useRef<HTMLParagraphElement>(null)
  const continueButton = useRef<HTMLButtonElement>(null)
  const returnToReview = useRef(false)
  useEffect(() => {
    let active = true
    api<Payment>(paymentPath('owner', id)).then(record => { if (active) setPayment(record) })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : 'Could not load this payment.') })
    return () => { active = false }
  }, [attempt, id])
  useEffect(() => {
    if (confirming) confirmation.current?.focus({ preventScroll: true })
    else if (returnToReview.current) {
      returnToReview.current = false
      continueButton.current?.focus({ preventScroll: true })
    }
  }, [confirming])

  async function review(action: 'approve' | 'decline' | 'reverse') {
    if (!payment || busy || stale) return
    if (action === 'approve' && !verified) { setError('Confirm you checked the payment against your own records.'); return }
    if (action !== 'approve' && !reason.trim()) { setError('Enter a reason for this decision.'); return }
    setError('')
    setBusy(true)
    try {
      await api(paymentPath('owner', id) + '/' + action, { expectedBalance: payment.balance, verified, reason })
      await onSaved(action === 'approve' ? 'Payment verified. The balance and receipt are updated.' : action === 'decline' ? 'Payment declined. The resident can see your reason.' : 'Payment reversed. The bill balance was restored.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the decision.')
      if (error instanceof ApiError && error.status === 409) {
        setStale(true)
        setConfirming(false)
      }
    } finally {
      setBusy(false)
    }
  }
  function continueToVerification() {
    if (!verified) { setError('Confirm you checked the payment against your own records.'); return }
    setError('')
    setConfirming(true)
  }
  function cancelVerification() {
    setError('')
    returnToReview.current = true
    setConfirming(false)
  }
  function reload() { setPayment(undefined); setStale(false); setVerified(false); setError(''); setAttempt(value => value + 1) }
  const pending = payment?.status === 'PENDING'
  const remainingCents = payment ? Math.round(payment.balance * 100) - Math.round(payment.amount * 100) : 0
  const exceedsBalance = remainingCents < 0
  if (confirming && payment) return <ResidentDialog className="payment-review-dialog payment-confirm-dialog" title="Confirm payment verification" footerNote="" busy={busy} onClose={cancelVerification}>
    <div className="payment-confirmation-step">
      <p ref={confirmation} tabIndex={-1} className="web-icon-label"><WebIcon name="receipt" tile />
        <span>You’ve checked the {money(payment.amount)} payment against your records. Haruhay will issue a receipt and show {money(remainingCents / 100)} remaining on the bill.</span>
      </p>
      {error && <p className="ux-status" data-tone="error" role="alert">{error}</p>}
      <div className="payment-confirmation-actions">
        <button type="button" className="admin-primary" disabled={busy} aria-busy={busy} onClick={() => void review('approve')}>{busy ? 'Verifying payment…' : 'Verify and issue receipt'}</button>
        <button type="button" className="admin-secondary" disabled={busy} onClick={cancelVerification}>Cancel</button>
      </div>
    </div>
  </ResidentDialog>
  return <ResidentDialog className="payment-review-dialog" title={pending || !payment ? 'Review payment' : 'Payment details'} footerNote="" busy={busy} onClose={onClose}>
    {!payment && !error && <LoadingSkeleton variant="detail" label="Loading payment" />}
    {payment && <>
      <div className="editorial-payment-review">
      <div>
      <dl className="payment-facts payment-context">
        <div><dt>Resident</dt><dd>{payment.resident_name}</dd></div>
        <div><dt>Property / room</dt><dd>{payment.property_name} · {payment.room_label}</dd></div>
        <div><dt>Bill</dt><dd>{periodLabel(payment.period)} · {money(payment.total)}<br />Due {paymentDateLabel(payment.due_date)}</dd></div>
        <div><dt>Remaining</dt><dd>{money(payment.balance)}</dd></div>
        <div><dt>Reported payment</dt><dd>{money(payment.amount)} · {paymentMethod[payment.method]}</dd></div>
        <div><dt>Date paid</dt><dd>{paymentDateLabel(payment.payment_date)}</dd></div>
        <div><dt>Reference</dt><dd>{payment.reference}</dd></div>
        <div><dt>Status</dt><dd>{paymentStatus[payment.status]}</dd></div>
      </dl>
      {payment.has_proof ? <p><a href={proofLink('owner', id)} target="_blank" rel="noreferrer">Open private proof</a></p> : <p>No payment proof attached.</p>}
      {pending && payment.duplicate_reference && <p className="ux-status" data-tone="warning">Another submission at this property uses this method and reference. Check your records for a duplicate.</p>}
      {payment.decline_reason && <p>Decline reason · {payment.decline_reason}</p>}
      {payment.reversal_reason && <p>Reversal reason · {payment.reversal_reason}</p>}
      {payment.receipt_number != null && <p><a href={receiptLink(id).replace('/resident/', '/admin/')}>Receipt {receiptNumber(payment.receipt_number)}</a></p>}
      </div>
      {pending && <section className="editorial-payment-impact" aria-labelledby="payment-impact-title">
        <h3 id="payment-impact-title" className="web-icon-label"><WebIcon name="wallet" tile />If approved</h3>
        <dl>
          <div><dt>Current bill balance</dt><dd>{money(payment.balance)}</dd></div>
          <div><dt>Reported payment</dt><dd>{money(payment.amount)}</dd></div>
          {!exceedsBalance && <div><dt>Balance after approval</dt><dd>{money(remainingCents / 100)}</dd></div>}
        </dl>
        {exceedsBalance
          ? <p className="ux-status" data-tone="warning">This payment exceeds the current balance. Reload the payment if the bill has changed, or decline this report.</p>
          : <p>The resident receives a receipt and the bill becomes {remainingCents === 0 ? 'paid' : 'partially paid'}.</p>}
      </section>}
      </div>
      {(pending || payment.status === 'APPROVED') && <div className="admin-form payment-live-form">
        {pending && <label className="payment-verification"><input type="checkbox" checked={verified} onChange={event => { setVerified(event.target.checked); if (!stale) setError('') }} disabled={busy} />I checked this payment against my own records.</label>}
        <label>{pending ? 'Reason for declining' : 'Reason for reversing'}<textarea maxLength={1000} value={reason} onChange={event => { setReason(event.target.value); if (!stale) setError('') }} disabled={busy} /></label>
      </div>}
    </>}
    {error && <p className="ux-status" data-tone="error" role="alert">{error}</p>}
    <div className="payment-live-actions">
      {(stale || pending && exceedsBalance || !payment && error) && <button className="admin-secondary" disabled={busy} onClick={reload}>Reload payment</button>}
      {pending && <><button ref={continueButton} className="admin-primary" disabled={busy || stale || exceedsBalance} onClick={continueToVerification}>Continue to verification</button>
        <button className="admin-secondary" disabled={busy || stale} onClick={() => void review('decline')}>Decline payment</button></>}
      {payment?.status === 'APPROVED' && <button className="ux-danger" disabled={busy || stale} aria-busy={busy} onClick={() => void review('reverse')}>Reverse approval</button>}
    </div>
  </ResidentDialog>
}
